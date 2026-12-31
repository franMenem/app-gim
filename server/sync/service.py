"""Aplicar los cambios de un dispositivo y listar lo que le falta.

Se lee y se escribe por lotes: un pedido usa unas pocas consultas, no una por fila.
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
# un cambio en cualquiera de estas puede mover una hora o lo que queda de un suplemento
PLANNING = {"reminders", "reminderPlans", "reminderLogs", "stockEvents"}

Key = tuple[str, str]  # (tabla en el cable, id)


@dataclass
class Incoming:
    key: Key
    updated_at: datetime
    record: dict | None  # la fila completa en un `put`; nada en un `delete`


class Rejected(Exception):
    pass


def _echo(value: Any) -> str:
    """Lo recibido, en condiciones de volver en la respuesta."""
    return value.encode("utf-8", "replace").decode("utf-8") if isinstance(value, str) else ""


def _validate(model: type[models.Wire], data: dict) -> models.Wire:
    try:
        return model.model_validate(data)
    except ValidationError as error:
        location = error.errors()[0]["loc"]
        raise Rejected(f"campo inválido: {location[0]}" if location else "cambio mal formado") from None


def _record(row: models.Row) -> dict:
    """La fila como se guarda: las columnas con su nombre y lo de adentro de una columna JSON, como viaja (camelCase).

    Se renombra solo el primer nivel: las claves de un diccionario son datos y no se tocan.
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
    """Lo que puede mandar una cuenta que no es la dueña, y el rechazo del resto, fila por fila."""
    allowed, denied = [], []
    for change in incoming:
        name, id = change.key
        if TABLES[name].owner_only:
            denied.append({"table": name, "id": _echo(id), "reason": "solo la cuenta dueña"})
        else:
            allowed.append(change)
    return allowed, denied


def _load(conn: psycopg.Connection, owner_id: str, incoming: list[Incoming]) -> dict[Key, dict]:
    """Las filas que ya existen entre las que llegaron, en una sola consulta."""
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
    """Gana el más nuevo. Devuelve qué filas hay que guardar y cuáles llegaron viejas."""
    changed: dict[Key, None] = {}  # conserva el orden del último cambio
    stale: dict[Key, None] = {}
    for change in incoming:
        current = state.get(change.key)
        if current is None:
            if change.record is None:
                continue  # borrar algo desconocido no deja marca
        else:
            stored = models.parse_stamp(current["updated_at"])
            if change.updated_at < stored:
                stale[change.key] = None
                continue
            # con la misma fecha gana el primero que llegó, salvo un alta sobre un borrado: que sobre, no que falte
            revives = change.record is not None and current.get("deleted_at") is not None
            if change.updated_at == stored and not revives:
                continue
        if change.record is None:
            stamp = models.format_stamp(change.updated_at)
            state[change.key] = {**current, **TABLES[change.key[0]].emptied_on_delete, "updated_at": stamp, "deleted_at": stamp}
        else:
            state[change.key] = change.record  # sin `deleted_at`: un put más nuevo revive
        changed.pop(change.key, None)
        changed[change.key] = None
    return list(changed), list(stale)


def _save(conn: psycopg.Connection, owner_id: str, state: dict[Key, dict], changed: list[Key]) -> None:
    """Cada fila guardada toma un `rev` nuevo. Una consulta por tabla."""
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
    """Ninguna serie viva queda sin sesión: la que está borrada vuelve con sus datos (el borrado solo la marca).

    Se mira con el pedido ya mezclado entero, así borrar juntas la sesión y sus series no la revive. Su fecha es la
    del borrado + 1 ms: le gana a ese borrado y pierde contra cualquier cambio real posterior.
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
    """Ninguna rutina viva queda sin sus días: los borrados vuelven, con los ejercicios que se borraron junto a ellos.

    Pasa si un dispositivo la borra y otro, sin saberlo, la edita después. Los días solo se borran con su rutina; un
    ejercicio también se quita suelto, así que vuelve solo si su día quedó exactamente a 1 ms de ese borrado (vale
    también para el que llega en un pedido posterior al de su día). La fecha es la de `_keep_sessions_with_sets`.
    Es una sola sentencia para no sumar consultas al pedido.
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
    """Filas de todas las tablas con `rev` mayor al cursor, en orden. Una de más avisa que sigue."""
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
    """El identificador de esta base y si el dispositivo tiene que empezar de cero.

    Pasa si conoce otra base o si trae un cursor que esta nunca entregó. Lo segundo quiere decir que la base volvió a
    un punto anterior: se cambia el identificador, así se enteran también los dispositivos cuyo cursor no lo delata.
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
    session_version: int | None = None,  # la de la sesión que pide; sin sesión no hay nada que comparar
) -> dict:
    incoming, rejected = [], []
    for change in changes:
        try:
            incoming.append(_parse(change))
        except Rejected as reason:
            rejected.append(_rejection(change, str(reason)))

    with conn.transaction():
        # Un pedido por dueño a la vez: así el orden de `rev` es el de confirmación y nadie saltea un cambio.
        store.lock(conn, owner_id)
        # mientras se esperaba el candado la cuenta pudo borrarse, suspenderse o cambiar de contraseña
        account = current_account(conn, owner_id, session_version)
        own, reset = _identity(conn, cursor, server_id)
        if reset:  # sin aplicar nada: el dispositivo vuelve a mandar todo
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
        # también sin cambios: repara lo que ya estaba roto o volvió a estarlo al restaurar la base
        state.update(_keep_routines_whole(conn, owner_id))
        found = _news(conn, owner_id, cursor)

    page = found[:PAGE_SIZE]
    listed = {(name, record["id"]) for name, _, record in page}
    news = [_change(name, record) for name, _, record in page]
    # Quien mandó algo viejo recibe la versión del servidor, aunque su cursor ya la haya pasado.
    news += [_change(key[0], state[key]) for key in stale if key not in listed]
    return {
        "serverId": own,
        "cursor": page[-1][1] if page else cursor,
        "changes": news,
        "hasMore": len(found) > PAGE_SIZE,
        "rejected": rejected,
    }
