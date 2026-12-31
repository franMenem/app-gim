"""Plan each account's sends, queue their time and, when it comes, send.

`reminder_sends` has one row per reminder, device, day and time; its key is what prevents repeats. The stock notice
goes separately (`stock_notices`), through the same queue. All the functions expect a connection in `autocommit`: each
`transaction()` commits on exit and nothing stays locked while sending.
"""

import logging
import time
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from math import ceil

import psycopg

from server.accounts import store
from server.reminders import occurrences, push, queue, stock_notices

MAX_REMINDERS = 50
REQUEST_BUDGET = 3.0  # seconds for all of one request's sends to the queue
RUN_BUDGET = 15.0  # the same, for all accounts together in the run every 6 hours
BATCH = 10
CLAIM_FOR = 40.0  # past this nothing more is claimed or sent: the function lives 60 seconds
STALE_CLAIM = timedelta(minutes=5)
EXPIRES = timedelta(hours=2)
KEEP_SENDS = timedelta(days=7)
KEEP_GONE = timedelta(days=30)

log = logging.getLogger(__name__)

SEND_KEY = "device_id = %s and reminder_id = %s and day = %s and time_of_day = %s"


def utcnow() -> datetime:
    return datetime.now(UTC)


# --- plan ----------------------------------------------------------------------------------------


def plan_rows(conn: psycopg.Connection, owner_id: str, now: datetime) -> None:
    """Makes the pending rows for the next 14 hours match what was computed.

    Runs inside the caller's transaction, which already holds the account lock.
    """
    if not push.enabled():
        return
    devices = conn.execute(
        "select id, timezone from push_devices where owner_id = %s and gone_at is null order by id", [owner_id]
    ).fetchall()
    if not devices:
        return
    _plan_stock(conn, owner_id, now)
    # a reminder with several times goes in once per time
    reminders = [
        occurrences.Reminder(reminder_id, time_of_day, days)
        for reminder_id, days, times in _active(conn, owner_id)
        for time_of_day in dict.fromkeys(time_of_day for _, time_of_day in times)
    ]
    for device_id, zone in devices:
        try:
            _plan_device(conn, device_id, zone, reminders, now)
        except (ValueError, KeyError):  # a timezone that does not exist
            log.warning("No se pudo planear el dispositivo %s: revisar su zona horaria", device_id)


def _active(conn: psycopg.Connection, owner_id: str) -> list[tuple[str, list[int], list[tuple[str, str]]]]:
    """The active reminders as (id, days, times)."""
    rows = conn.execute(
        "select r.id, r.days, r.time_of_day, r.updated_at, p.main_slot, p.main_time, p.more_times, p.updated_at, "
        "p.removed_times from reminders r left join reminder_plans p "
        "on p.owner_id = r.owner_id and p.id = r.id and p.deleted_at is null "
        "where r.owner_id = %s and r.is_active and r.deleted_at is null order by r.id limit %s",
        [owner_id, MAX_REMINDERS],
    )
    return [
        (reminder_id, days, occurrences.reminder_times(time_of_day, updated_at, _plan_of(plan)))
        for reminder_id, days, time_of_day, updated_at, *plan in rows
    ]


def _plan_of(columns: list) -> occurrences.Plan | None:
    return None if columns[0] is None else occurrences.Plan(*columns)


def _plan_stock(conn: psycopg.Connection, owner_id: str, now: datetime) -> None:
    """In its own block: if it fails, reminders and sync carry on."""
    try:
        with conn.transaction():
            stock_notices.plan(conn, owner_id, now)
    except Exception as error:
        log.error("No se pudo planear el aviso de compra: %s", type(error).__name__)


def _plan_device(
    conn: psycopg.Connection, device_id: int, zone: str, reminders: list[occurrences.Reminder], now: datetime
) -> None:
    wanted = {(o.reminder_id, o.day, o.time_of_day): o.due_at for o in occurrences.upcoming(reminders, zone, now)}
    existing = conn.execute(
        "select reminder_id, day, time_of_day, due_at, state from reminder_sends where device_id = %s", [device_id]
    ).fetchall()
    for reminder_id, day, time_of_day, stored, state in existing:
        key = (reminder_id, day, time_of_day)
        due = wanted.pop(key, None)
        if state != "pending":
            continue
        if due is None:
            due = occurrences.due_at(day, time_of_day, zone)
            if stored > now and due > now:  # a future one that no longer applies
                conn.execute(f"delete from reminder_sends where {SEND_KEY}", [device_id, *key])
                continue
            # sending takes care of what is already due
        if due != stored:  # the timezone changed
            conn.execute(
                f"update reminder_sends set due_at = %s, queued_at = null where {SEND_KEY}", [due, device_id, *key]
            )
    for (reminder_id, day, time_of_day), due in wanted.items():
        conn.execute(
            "insert into reminder_sends (device_id, reminder_id, day, time_of_day, due_at, state) "
            "values (%s, %s, %s, %s, %s, 'pending') on conflict do nothing",
            [device_id, reminder_id, day, time_of_day, due],
        )


def plan_after_sync(conn: psycopg.Connection, owner_id: str) -> None:
    """The plan, in the transaction that saved the reminders. If it fails, the reminders are saved anyway."""
    try:
        with conn.transaction():  # rolls back only the plan's part
            plan_rows(conn, owner_id, utcnow())
    except Exception as error:
        log.error("No se pudieron planear los avisos tras sincronizar: %s", type(error).__name__)


# --- queue ---------------------------------------------------------------------------------------


def _unqueued(conn: psycopg.Connection, owner_id: str) -> list[datetime]:
    rows = conn.execute(
        "select s.due_at from reminder_sends s join push_devices d on d.id = s.device_id "
        "where d.owner_id = %s and d.gone_at is null and s.state = 'pending' and s.queued_at is null "
        "union select due_at from stock_notices where owner_id = %s and state = 'pending' and queued_at is null "
        "order by 1",
        [owner_id, owner_id],
    )
    return [due for (due,) in rows]


def enqueue(conn: psycopg.Connection, owner_id: str, now: datetime, budget: float | None = None) -> None:
    """One message for each time with unqueued pending rows. Outside the plan's transaction, and never raises.

    Whatever is left unqueued is picked up by the next call.
    """
    if not push.enabled():
        return
    budget = REQUEST_BUDGET if budget is None else budget
    started = time.monotonic()
    try:
        for at in _unqueued(conn, owner_id):
            remaining = budget - (time.monotonic() - started)
            if remaining <= 0:
                log.warning("La cola tarda: quedan avisos sin encolar")
                return
            queue.publish(owner_id, at, now, timeout=remaining)
            conn.execute(
                "update reminder_sends s set queued_at = %s from push_devices d where d.id = s.device_id "
                "and d.owner_id = %s and s.due_at = %s and s.state = 'pending' and s.queued_at is null",
                [now, owner_id, at],
            )
            conn.execute(
                "update stock_notices set queued_at = %s where owner_id = %s and due_at = %s "
                "and state = 'pending' and queued_at is null",
                [now, owner_id, at],
            )
    except Exception as error:
        log.error("Falló el envío a la cola: %s", type(error).__name__)


# --- send ----------------------------------------------------------------------------------------


def deliver(
    conn: psycopg.Connection,
    owner_id: str,
    at: datetime,
    now: datetime | None = None,
    *,
    clock: Callable[[], float] = time.monotonic,
    budget: float = CLAIM_FOR,
) -> int | None:
    """Sends what is due for the account, when the message for time `at` arrives.

    Returns `None` if the message is handled, or the number of seconds after which it has to be delivered again.
    """
    if not push.enabled():
        return None
    start, began = now or utcnow(), clock()

    def current() -> datetime:
        return start + timedelta(seconds=clock() - began)

    if start < at:
        return ceil((at - start).total_seconds())

    # Rows are walked in order and each one is looked at once: what goes back to pending waits for the next delivery.
    after = ("-infinity", 0, "", "", "")
    while clock() - began < budget:
        claimed, after = _claim(conn, owner_id, current(), after)
        if after is None:
            break
        gone: set[int] = set()
        for send in claimed:
            if clock() - began >= budget:
                _record(conn, send, "pending")  # not sent: left for the next one
            elif send["device_id"] not in gone:  # those of a deactivated device are already skipped
                if _send(conn, send, current()) is push.Result.GONE:
                    gone.add(send["device_id"])

    _deliver_stock(conn, owner_id, current, lambda: clock() - began < budget)

    unfinished = conn.execute(
        "select exists (select 1 from reminder_sends s join push_devices d on d.id = s.device_id "
        "where d.owner_id = %s and s.due_at <= %s and s.state in ('pending', 'sending')) "
        "or exists (select 1 from stock_notices where owner_id = %s and due_at <= %s "
        "and state in ('pending', 'sending'))",
        [owner_id, at, owner_id, at],
    ).fetchone()[0]
    if not unfinished:
        return None
    return 60 if current() - at < timedelta(minutes=10) else 600


def _claim(conn: psycopg.Connection, owner_id: str, now: datetime, after: tuple) -> tuple[list[dict], tuple | None]:
    """The next batch: skips what no longer applies and marks the rest `sending`, with the account locked.

    Returns what was claimed and how far it looked, or `None` if nothing was left.
    """
    with conn.transaction():
        store.lock(conn, owner_id)
        account = store.by_id(conn, owner_id)
        with conn.cursor(row_factory=psycopg.rows.dict_row) as cursor:
            rows = cursor.execute(
                "select s.device_id, s.reminder_id, s.day, s.time_of_day, s.due_at, "
                "d.endpoint, d.p256dh, d.auth, d.origin, d.session_version, d.gone_at, "
                "r.name, r.days, r.time_of_day as current_time, r.updated_at, r.is_active, r.deleted_at, "
                "p.main_slot, p.main_time, p.more_times, p.updated_at as plan_updated_at, p.removed_times, p.unit, p.dose, "
                "array(select l.id from reminder_logs l where l.owner_id = d.owner_id "
                "  and l.reminder_id = s.reminder_id and l.day = s.day and l.deleted_at is null) as taken "
                "from reminder_sends s join push_devices d on d.id = s.device_id "
                "left join reminders r on r.owner_id = d.owner_id and r.id = s.reminder_id "
                "left join reminder_plans p on p.owner_id = d.owner_id and p.id = s.reminder_id "
                "and p.deleted_at is null "
                "where d.owner_id = %s and s.due_at <= %s "
                "and (s.state = 'pending' or (s.state = 'sending' and s.claimed_at < %s)) "
                "and (s.due_at, s.device_id, s.reminder_id, s.day, s.time_of_day) > (%s, %s, %s, %s, %s) "
                "order by s.due_at, s.device_id, s.reminder_id, s.day, s.time_of_day limit %s",
                [owner_id, now, now - STALE_CLAIM, *after, BATCH],
            ).fetchall()
        claimed = []
        for row in rows:
            row["claimed_at"] = now
            pending = _pending_slots(row)
            valid = (
                account is not None
                and not account.disabled
                and row["session_version"] == account.session_version
                and row["gone_at"] is None
                and row["is_active"]  # empty when there is no reminder
                and row["deleted_at"] is None
                and pending  # the time is still among the reminder's and is not marked as taken
                and date.fromisoformat(row["day"]).isoweekday() in row["days"]
                and now - row["due_at"] <= EXPIRES
            )
            conn.execute(
                f"update reminder_sends set state = %s, claimed_at = %s where {SEND_KEY}",
                ["sending" if valid else "skipped", now, *_key(row)],
            )
            if valid:
                claimed.append(row)
    if not rows:
        return [], None
    last = rows[-1]
    return claimed, (last["due_at"], *_key(last))


def _pending_slots(row: dict) -> list[str]:
    """The identifiers that still have that time and were not marked as taken that day."""
    if row["current_time"] is None:  # the reminder is no longer there
        return []
    plan = None
    if row["main_slot"] is not None:
        plan = occurrences.Plan(
            row["main_slot"], row["main_time"], row["more_times"], row["plan_updated_at"], row["removed_times"]
        )
    taken = {parts[2] if len(parts) > 2 else "" for parts in (log_id.split(":") for log_id in row["taken"])}
    return [
        slot
        for slot, time_of_day in occurrences.reminder_times(row["current_time"], row["updated_at"], plan)
        if time_of_day == row["time_of_day"] and slot not in taken
    ]


def _key(send: dict) -> tuple:
    return send["device_id"], send["reminder_id"], send["day"], send["time_of_day"]


def _record(conn: psycopg.Connection, send: dict, state: str) -> None:
    # only if it is still claimed by this run
    conn.execute(
        f"update reminder_sends set state = %s, claimed_at = %s where {SEND_KEY} "
        "and state = 'sending' and claimed_at = %s",
        [state, None if state == "pending" else send["claimed_at"], *_key(send), send["claimed_at"]],
    )


def _send(conn: psycopg.Connection, send: dict, now: datetime) -> push.Result | None:
    ttl = int((send["due_at"] + EXPIRES - now).total_seconds())
    if ttl < 0:
        _record(conn, send, "skipped")
        return None
    result = push.send(
        send["endpoint"],
        send["p256dh"],
        send["auth"],
        send["origin"],
        name=send["name"],
        reminder_id=send["reminder_id"],
        day=send["day"],
        time_of_day=send["time_of_day"],
        ttl=ttl,
        dose=None if send["unit"] is None or send["dose"] is None else push.format_dose(send["dose"], send["unit"]),
    )
    match result:
        case push.Result.SENT:
            _record(conn, send, "sent")
        case push.Result.NO_RESPONSE:  # it most likely arrived; retrying would make it go off once too often
            log.warning("Sin respuesta al mandar al dispositivo %s: se da por mandado", send["device_id"])
            _record(conn, send, "sent")
        case push.Result.RETRY:
            _record(conn, send, "pending")
        case push.Result.REJECTED:
            log.error("Rechazaron el envío al dispositivo %s", send["device_id"])
            _record(conn, send, "skipped")
        case push.Result.GONE:
            if not mark_gone(conn, send["device_id"], send["endpoint"], now):
                _record(conn, send, "pending")
                return None
    return result


def mark_gone(conn: psycopg.Connection, device_id: int, endpoint: str, now: datetime) -> bool:
    """The subscription no longer exists: the device is deactivated and left with nothing to send."""
    with conn.transaction():
        # matched by address too: if a new one was registered in the meantime, that one stays alive
        marked = conn.execute(
            "update push_devices set gone_at = %s where id = %s and endpoint = %s returning id",
            [now, device_id, endpoint],
        ).fetchone()
        if marked:
            conn.execute(
                "update reminder_sends set state = 'skipped' where device_id = %s and state in ('pending', 'sending')",
                [device_id],
            )
    return marked is not None


# --- the stock notice ------------------------------------------------------------------------------


def _deliver_stock(
    conn: psycopg.Connection, owner_id: str, current: Callable[[], datetime], in_time: Callable[[], bool]
) -> None:
    rows = conn.execute(
        "select reminder_id, container from stock_notices where owner_id = %s and due_at <= %s "
        "and (state = 'pending' or (state = 'sending' and claimed_at < %s)) order by due_at, reminder_id, container",
        [owner_id, current(), current() - STALE_CLAIM],
    ).fetchall()
    for reminder_id, container in rows:
        if not in_time():
            return
        _send_stock(conn, owner_id, reminder_id, container, current())


def _send_stock(conn: psycopg.Connection, owner_id: str, reminder_id: str, container: str, now: datetime) -> None:
    key = [owner_id, reminder_id, container]
    where = "owner_id = %s and reminder_id = %s and container = %s"
    with conn.transaction():
        store.lock(conn, owner_id)
        # another delivery may have claimed it while waiting for the lock
        row = conn.execute(
            f"select due_at from stock_notices where {where} "
            "and (state = 'pending' or (state = 'sending' and claimed_at < %s))",
            [*key, now - STALE_CLAIM],
        ).fetchone()
        if row is None:
            return
        expires = row[0] + stock_notices.EXPIRES
        if now > expires:
            conn.execute(f"update stock_notices set state = 'skipped' where {where}", key)
            return
        found = stock_notices.current(conn, owner_id, reminder_id)
        phones = stock_notices.devices(conn, owner_id)
        if not phones or not stock_notices.due(found) or found.stock.container != container:
            # if the condition holds again, it is recorded again
            conn.execute(f"delete from stock_notices where {where}", key)
            return
        conn.execute(f"update stock_notices set state = 'sending', claimed_at = %s where {where}", [now, *key])

    results = []
    for device_id, endpoint, p256dh, auth, origin in phones:
        result = push.send_stock(
            endpoint,
            p256dh,
            auth,
            origin,
            name=found.name,
            reminder_id=reminder_id,
            days=found.stock.days,
            empty=found.stock.remaining == 0,
            ttl=int((expires - now).total_seconds()),
        )
        if result is push.Result.GONE:
            mark_gone(conn, device_id, endpoint, now)
        results.append(result)

    if any(result in (push.Result.SENT, push.Result.NO_RESPONSE) for result in results):
        state = "sent"
    elif all(result is push.Result.REJECTED for result in results):
        state = "skipped"
    else:
        state = "pending"
    conn.execute(
        f"update stock_notices set state = %s where {where} and state = 'sending' and claimed_at = %s",
        [state, *key, now],
    )


# --- every 6 hours -------------------------------------------------------------------------------


def run_all(conn: psycopg.Connection, now: datetime) -> None:
    """The safety net: plans and queues all accounts, sends what is overdue and cleans up."""
    if not push.enabled():
        return
    # from the start: the time planning and queuing take is deducted from sending, so that it all fits within
    # the function's time
    started = time.monotonic()
    queue_left = RUN_BUDGET
    owners = [owner for (owner,) in conn.execute("select distinct owner_id from push_devices order by 1")]
    # first everything is planned and queued: sending is what can use up the function's time
    for owner_id in owners:
        try:
            with conn.transaction():
                store.lock(conn, owner_id)
                plan_rows(conn, owner_id, now)
        except Exception as error:
            log.error("Falló el plan de una cuenta: %s", type(error).__name__)
        before = time.monotonic()
        enqueue(conn, owner_id, now, queue_left)
        queue_left -= time.monotonic() - before
    for owner_id in owners:
        try:
            elapsed = time.monotonic() - started
            deliver(conn, owner_id, now, now + timedelta(seconds=elapsed), budget=CLAIM_FOR - elapsed)
        except Exception as error:
            log.error("Falló el envío atrasado de una cuenta: %s", type(error).__name__)
    conn.execute("delete from reminder_sends where due_at < %s", [now - KEEP_SENDS])
    conn.execute("delete from push_devices where gone_at < %s", [now - KEEP_GONE])
