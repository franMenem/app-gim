"""The stock notice: one notification per container.

It is recorded in `stock_notices` when little is left and a dose was taken after the last count or purchase, and the
same is checked again before sending. The row's key (account, reminder, container) is what prevents repeats. The
functions here expect the account already locked by the caller.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

import psycopg

from server.accounts import store
from server.reminders import occurrences
from server.reminders.stock import Event, Stock, Taken, stock_of

EXPIRES = timedelta(hours=24)


@dataclass(frozen=True)
class Current:
    name: str
    stock: Stock


def current(conn: psycopg.Connection, owner_id: str, reminder_id: str) -> Current | None:
    """What is left for an active reminder that keeps a count; without that, nothing."""
    row = conn.execute(
        "select r.name, r.time_of_day, r.updated_at, p.main_slot, p.main_time, p.more_times, p.updated_at, "
        "p.unit, p.dose, p.warn_days, p.removed_times from reminders r join reminder_plans p "
        "on p.owner_id = r.owner_id and p.id = r.id "
        "where r.owner_id = %s and r.id = %s and r.is_active and r.deleted_at is null and p.deleted_at is null "
        "and p.unit is not null and p.dose is not null",
        [owner_id, reminder_id],
    ).fetchone()
    if row is None:
        return None
    name, time_of_day, updated_at, main_slot, main_time, more_times, plan_updated_at, unit, dose, warn_days, removed = row
    times = occurrences.reminder_times(
        time_of_day, updated_at, occurrences.Plan(main_slot, main_time, more_times, plan_updated_at, removed)
    )
    events = [
        Event(*event)
        for event in conn.execute(
            "select id, kind, amount, unit, day, happened_at from stock_events "
            "where owner_id = %s and reminder_id = %s and deleted_at is null",
            [owner_id, reminder_id],
        )
    ]
    logs = [
        Taken(*log)
        for log in conn.execute(
            "select id, day, taken_at, amount from reminder_logs "
            "where owner_id = %s and reminder_id = %s and deleted_at is null",
            [owner_id, reminder_id],
        )
    ]
    stock = stock_of(unit, dose, warn_days, len(times), events, logs)
    return None if stock is None else Current(name, stock)


def devices(conn: psycopg.Connection, owner_id: str) -> list[tuple]:
    """The phones that can be sent to: (id, endpoint, p256dh, auth, origin).

    Includes the check that the account is active.
    """
    account = store.by_id(conn, owner_id)
    if account is None or account.disabled:
        return []
    return conn.execute(
        "select id, endpoint, p256dh, auth, origin from push_devices "
        "where owner_id = %s and gone_at is null and session_version = %s order by id",
        [owner_id, account.session_version],
    ).fetchall()


def due(found: Current | None) -> bool:
    return found is not None and found.stock.low and found.stock.taken


def plan(conn: psycopg.Connection, owner_id: str, now: datetime) -> None:
    """Records what needs a notice. `due_at` is cut to the second: the queue message has fewer decimals than the DB."""
    if not devices(conn, owner_id):
        return
    ids = conn.execute(
        "select id from reminder_plans where owner_id = %s and deleted_at is null and unit is not null order by id",
        [owner_id],
    ).fetchall()
    for (reminder_id,) in ids:
        found = current(conn, owner_id, reminder_id)
        if due(found):
            conn.execute(
                "insert into stock_notices (owner_id, reminder_id, container, due_at, state) "
                "values (%s, %s, %s, %s, 'pending') on conflict do nothing",
                [owner_id, reminder_id, found.stock.container, now.replace(microsecond=0)],
            )
