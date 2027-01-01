"""Apply a device's changes and list what it is missing.

Reads and writes are batched: a request uses a few queries, not one per row.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any

import psycopg
from psycopg.types.json import Jsonb
from pydantic import ValidationError

from server.accounts import store
from server.auth import current_account
from server.reminders import service as reminders
from server.sync import models
from server.sync.tables import TABLES, Table

PAGE_SIZE = 500
# a change in any of these can move a time or what is left of a supplement
PLANNING = {"reminders", "reminderPlans", "reminderLogs", "stockEvents"}

Key = tuple[str, str]  # (table on the wire, id)


@dataclass
class Incoming:
    key: Key
    updated_at: datetime
    record: dict | None  # the full row in a `put`; nothing in a `delete`


class Rejected(Exception):
    pass


def _echo(value: Any) -> str:
    """What was received, made safe to send back in the response."""
    return value.encode("utf-8", "replace").decode("utf-8") if isinstance(value, str) else ""


def _validate(model: type[models.Wire], data: dict) -> models.Wire:
    try:
        return model.model_validate(data)
    except ValidationError as error:
        location = error.errors()[0]["loc"]
        raise Rejected(f"campo inválido: {location[0]}" if location else "cambio mal formado") from None


def _record(row: models.Row) -> dict:
    """The row as stored: the columns under their names and the inside of a JSON column as it travels (camelCase).

    Only the first level is renamed: a dictionary's keys are data and are not touched.
    """
    names = {field.alias: name for name, field in type(row).model_fields.items()}
    return {names[key]: value for key, value in row.model_dump(mode="json", exclude_none=True, by_alias=True).items()}


def _parse(change: Any) -> Incoming:
    if not isinstance(change, dict):
        raise Rejected("cambio mal formado")
    name = change.get("table")
    table = TABLES.get(name) if isinstance(name, str) else None
    if table is None:
        raise Rejected("tabla desconocida")
    if change.get("op") == "put":
        if not isinstance(change.get("row"), dict):
            raise Rejected("falta la fila")
        row = _validate(table.model, change["row"])
        return Incoming((name, row.id), row.updated_at, _record(row))
    if change.get("op") == "delete":
        gone = _validate(models.Delete, change)
        return Incoming((name, gone.id), gone.updated_at, None)
    raise Rejected("operación desconocida")


def _rejection(change: Any, reason: str) -> dict:
    data = change if isinstance(change, dict) else {}
    row = data.get("row") if data.get("op") == "put" else data
    return {
        "table": _echo(data.get("table")),
        "id": _echo(row.get("id")) if isinstance(row, dict) else "",
        "reason": reason,
    }


def _without_owner_only(incoming: list[Incoming]) -> tuple[list[Incoming], list[dict]]:
    """What a non-owner account can send, and the rejection of the rest, row by row."""
    allowed, denied = [], []
    for change in incoming:
        name, id = change.key
        if TABLES[name].owner_only:
            denied.append({"table": name, "id": _echo(id), "reason": "solo la cuenta dueña"})
        else:
            allowed.append(change)
    return allowed, denied


def _load(conn: psycopg.Connection, owner_id: str, incoming: list[Incoming]) -> dict[Key, dict]:
    """Which of the rows that arrived already exist, in a single query."""
    ids: dict[str, list[str]] = {}
    for change in incoming:
        ids.setdefault(change.key[0], []).append(change.key[1])
    if not ids:
        return {}
    queries, params = [], []
    for name, wanted in ids.items():
        queries.append(f"select %s::text, to_jsonb(t) from {TABLES[name].sql_name} t where owner_id = %s and id = any(%s)")
        params += [name, owner_id, wanted]
    rows = conn.execute(" union all ".join(queries), params)
    return {(name, record["id"]): record for name, record in rows}


def _merge(state: dict[Key, dict], incoming: list[Incoming]) -> tuple[list[Key], list[Key]]:
    """The newest wins. Returns which rows have to be saved and which arrived stale."""
    changed: dict[Key, None] = {}  # keeps the order of the last change
    stale: dict[Key, None] = {}
    for change in incoming:
        current = state.get(change.key)
        if current is None:
            if change.record is None:
                continue  # deleting something unknown leaves no tombstone
        else:
            stored = models.parse_stamp(current["updated_at"])
            if change.updated_at < stored:
                stale[change.key] = None
                continue
            # with the same date the first to arrive wins, except a put over a deletion: better one too many than
            # one missing
            revives = change.record is not None and current.get("deleted_at") is not None
            if change.updated_at == stored and not revives:
                continue
        if change.record is None:
            stamp = models.format_stamp(change.updated_at)
            state[change.key] = {**current, **TABLES[change.key[0]].emptied_on_delete, "updated_at": stamp, "deleted_at": stamp}
        else:
            state[change.key] = change.record  # without `deleted_at`: a newer put revives
        changed.pop(change.key, None)
        changed[change.key] = None
    return list(changed), list(stale)


def _save(conn: psycopg.Connection, owner_id: str, state: dict[Key, dict], changed: list[Key]) -> None:
    """Each saved row takes a new `rev`. One query per table."""
    if not changed:
        return
    numbers = conn.execute("select nextval('sync_rev') from generate_series(1, %s)", [len(changed)])
    batches: dict[str, list[dict]] = {}
    for key, rev in zip(changed, sorted(number for (number,) in numbers), strict=True):
        state[key] = {**state[key], "owner_id": owner_id, "rev": rev}
        batches.setdefault(key[0], []).append(state[key])
    for name, records in batches.items():
        _upsert(conn, TABLES[name], records)


def _upsert(conn: psycopg.Connection, table: Table, records: list[dict]) -> None:
    columns = ("owner_id", *table.columns, "rev", "deleted_at")
    names = ", ".join(columns)
    updates = ", ".join(f"{c} = excluded.{c}" for c in columns if c not in ("owner_id", "id"))
    conn.execute(
        f"insert into {table.sql_name} ({names}) "
        f"select {names} from jsonb_populate_recordset(null::{table.sql_name}, %s) "
        f"on conflict (owner_id, id) do update set {updates}",
        [Jsonb(records)],
    )


def _keep_sessions_with_sets(conn: psycopg.Connection, owner_id: str) -> dict[Key, dict]:
    """No live set is left without a session: a deleted session comes back with its data (deletion only marks it).

    It is checked with the whole request already merged, so deleting the session and its sets together does not revive
    it. Its date is the deletion's + 1 ms: it beats that deletion and loses against any later real change.
    """
    rows = conn.execute(
        "update sessions s set updated_at = s.deleted_at + interval '1 millisecond', deleted_at = null, "
        "rev = nextval('sync_rev') where s.owner_id = %s and s.deleted_at is not null and exists "
        "(select 1 from set_logs l where l.owner_id = s.owner_id and l.session_id = s.id and l.deleted_at is null) "
        "returning to_jsonb(s)",
        [owner_id],
    )
    return {("sessions", record["id"]): record for (record,) in rows}


_ROUTINE_ALIVE = (
    "exists (select 1 from routines r where r.owner_id = d.owner_id and r.id = d.routine_id and r.deleted_at is null)"
)
_REVIVE = "updated_at = {t}.deleted_at + interval '1 millisecond', deleted_at = null, rev = nextval('sync_rev')"


def _keep_routines_whole(conn: psycopg.Connection, owner_id: str) -> dict[Key, dict]:
    """No live routine is left without its days: deleted ones come back, with the exercises deleted along with them.

    This happens if one device deletes it and another, not knowing, edits it afterwards. Days are only deleted with
    their routine; an exercise is also removed on its own, so it comes back only if its day ended up exactly 1 ms after
    that deletion (this also holds for an exercise arriving in a request later than its day's). The date is that of
    `_keep_sessions_with_sets`. It is a single statement so as not to add queries to the request.
    """
    rows = conn.execute(
        f"with days as (update routine_days d set {_REVIVE.format(t='d')} where d.owner_id = %(owner)s "
        f"and d.deleted_at is not null and {_ROUTINE_ALIVE} returning d.*), "
        "live as (select owner_id, id, routine_id, updated_at from days union all "
        "select owner_id, id, routine_id, updated_at from routine_days where owner_id = %(owner)s and deleted_at is null), "
        f"items as (update routine_items i set {_REVIVE.format(t='i')} from live d where i.owner_id = %(owner)s "
        "and i.deleted_at is not null and d.owner_id = i.owner_id and d.id = i.day_id "
        f"and d.updated_at = i.deleted_at + interval '1 millisecond' and {_ROUTINE_ALIVE} returning i.*) "
        "select 'routineDays', to_jsonb(days) from days union all select 'routineItems', to_jsonb(items) from items",
        {"owner": owner_id},
    )
    return {(name, record["id"]): record for name, record in rows}


def _news(conn: psycopg.Connection, owner_id: str, cursor: int) -> list[tuple[str, int, dict]]:
    """Rows from all tables with `rev` greater than the cursor, in order. One extra row signals that there is more."""
    queries, params = [], []
    for name, table in TABLES.items():
        queries.append(
            f"(select %s::text as name, rev, to_jsonb(t) from {table.sql_name} t "
            "where owner_id = %s and rev > %s order by rev limit %s)"
        )
        params += [name, owner_id, cursor, PAGE_SIZE + 1]
    query = " union all ".join(queries) + " order by rev limit %s"
    return conn.execute(query, [*params, PAGE_SIZE + 1]).fetchall()


def _change(name: str, record: dict) -> dict:
    table = TABLES[name]
    if record.get("deleted_at") is None:
        return {"table": name, "op": "put", "row": table.to_wire(record)}
    updated_at = models.format_stamp(models.parse_stamp(record["updated_at"]))
    return {"table": name, "op": "delete", "id": record["id"], "updatedAt": updated_at}


def _identity(conn: psycopg.Connection, cursor: int, known: str | None) -> tuple[str, bool]:
    """This database's identifier and whether the device has to start from scratch.

    That happens if it knows another database or brings a cursor this one never handed out. The latter means the
    database went back to an earlier point: the identifier is changed, so devices whose cursor does not reveal it find
    out too.
    """
    (own,) = conn.execute("select id from server_identity").fetchone()
    if known is not None and known != own:
        return own, True
    (last,) = conn.execute("select case when is_called then last_value else 0 end from sync_rev").fetchone()
    if cursor <= last:
        return own, False
    (own,) = conn.execute("update server_identity set id = gen_random_uuid()::text returning id").fetchone()
    return own, True


def sync(
    conn: psycopg.Connection,
    owner_id: str,
    cursor: int,
    changes: list,
    server_id: str | None = None,
    session_version: int | None = None,  # the requesting session's; without a session there is nothing to compare
) -> dict:
    incoming, rejected = [], []
    for change in changes:
        try:
            incoming.append(_parse(change))
        except Rejected as reason:
            rejected.append(_rejection(change, str(reason)))

    with conn.transaction():
        # One request per owner at a time: that way `rev` order is commit order and nobody skips a change.
        store.lock(conn, owner_id)
        # while waiting for the lock the account may have been deleted, suspended or had its password changed
        account = current_account(conn, owner_id, session_version)
        own, reset = _identity(conn, cursor, server_id)
        if reset:  # nothing applied: the device sends everything again
            return {"serverId": own, "reset": True, "cursor": 0, "changes": [], "hasMore": False, "rejected": []}
        if not account.is_owner:
            incoming, denied = _without_owner_only(incoming)
            rejected += denied
        state = _load(conn, owner_id, incoming)
        changed, stale = _merge(state, incoming)
        _save(conn, owner_id, state, changed)
        if any(table in PLANNING for table, _ in changed):
            reminders.plan_after_sync(conn, owner_id)
        if changed:
            state.update(_keep_sessions_with_sets(conn, owner_id))
        # even with no changes: repairs what was already broken or became so again when the database was restored
        state.update(_keep_routines_whole(conn, owner_id))
        found = _news(conn, owner_id, cursor)

    page = found[:PAGE_SIZE]
    listed = {(name, record["id"]) for name, _, record in page}
    news = [_change(name, record) for name, _, record in page]
    # Whoever sent something stale gets the server's version, even if their cursor is already past it.
    news += [_change(key[0], state[key]) for key in stale if key not in listed]
    return {
        "serverId": own,
        "cursor": page[-1][1] if page else cursor,
        "changes": news,
        "hasMore": len(found) > PAGE_SIZE,
        "rejected": rejected,
    }
