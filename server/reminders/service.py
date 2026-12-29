"""Planear los envíos de cada cuenta, encolar su hora y, cuando llega, mandar.

`reminder_sends` tiene un renglón por aviso, dispositivo y día; su clave es lo que impide repetir. Todas las funciones
esperan una conexión en `autocommit`: cada `transaction()` confirma al salir y nada queda trabado mientras se manda.
"""

import logging
import time
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from math import ceil

import psycopg

from server.accounts import store
from server.reminders import occurrences, push, queue

MAX_REMINDERS = 50
REQUEST_BUDGET = 3.0  # segundos para todos los envíos a la cola de un pedido
RUN_BUDGET = 15.0  # los de todas las cuentas juntas en la corrida de cada 6 horas
BATCH = 10
CLAIM_FOR = 40.0  # pasado esto no se toma ni se manda más: la función vive 60
STALE_CLAIM = timedelta(minutes=5)
EXPIRES = timedelta(hours=2)
KEEP_SENDS = timedelta(days=7)
KEEP_GONE = timedelta(days=30)

log = logging.getLogger(__name__)

SEND_KEY = "device_id = %s and reminder_id = %s and day = %s and time_of_day = %s"


def utcnow() -> datetime:
    return datetime.now(UTC)


# --- planear -------------------------------------------------------------------------------------


def plan_rows(conn: psycopg.Connection, owner_id: str, now: datetime) -> None:
    """Deja los pendientes de las próximas 14 horas iguales a lo calculado.

    Va dentro de la transacción de quien llama, que ya tiene el candado de la cuenta.
    """
    if not push.enabled():
        return
    devices = conn.execute(
        "select id, timezone from push_devices where owner_id = %s and gone_at is null order by id", [owner_id]
    ).fetchall()
    if not devices:
        return
    reminders = [
        occurrences.Reminder(*row)
        for row in conn.execute(
            "select id, time_of_day, days from reminders "
            "where owner_id = %s and is_active and deleted_at is null order by id limit %s",
            [owner_id, MAX_REMINDERS],
        )
    ]
    for device_id, zone in devices:
        try:
            _plan_device(conn, device_id, zone, reminders, now)
        except (ValueError, KeyError):  # una zona que no existe
            log.warning("No se pudo planear el dispositivo %s: revisar su zona horaria", device_id)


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
            if stored > now and due > now:  # futuro que ya no va
                conn.execute(f"delete from reminder_sends where {SEND_KEY}", [device_id, *key])
                continue
            # lo vencido lo resuelve el envío
        if due != stored:  # cambió la zona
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
    """El plan, en la transacción que guardó los avisos. Si falla, los avisos se guardan igual."""
    try:
        with conn.transaction():  # deshace solo lo del plan
            plan_rows(conn, owner_id, utcnow())
    except Exception as error:
        log.error("No se pudieron planear los avisos tras sincronizar: %s", type(error).__name__)


# --- encolar -------------------------------------------------------------------------------------


def _unqueued(conn: psycopg.Connection, owner_id: str) -> list[datetime]:
    rows = conn.execute(
        "select distinct s.due_at from reminder_sends s join push_devices d on d.id = s.device_id "
        "where d.owner_id = %s and d.gone_at is null and s.state = 'pending' and s.queued_at is null order by 1",
        [owner_id],
    )
    return [due for (due,) in rows]


def enqueue(conn: psycopg.Connection, owner_id: str, now: datetime, budget: float | None = None) -> None:
    """Un mensaje por cada hora con pendientes sin encolar. Fuera de la transacción del plan, y nunca lanza.

    Lo que quede sin encolar lo repone la próxima llamada.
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
    except Exception as error:
        log.error("Falló el envío a la cola: %s", type(error).__name__)


# --- mandar --------------------------------------------------------------------------------------


def deliver(
    conn: psycopg.Connection,
    owner_id: str,
    at: datetime,
    now: datetime | None = None,
    *,
    clock: Callable[[], float] = time.monotonic,
    budget: float = CLAIM_FOR,
) -> int | None:
    """Manda lo vencido de la cuenta, al llegar el mensaje de la hora `at`.

    Devuelve `None` si el mensaje queda atendido, o en cuántos segundos hay que entregarlo de nuevo.
    """
    if not push.enabled():
        return None
    start, began = now or utcnow(), clock()

    def current() -> datetime:
        return start + timedelta(seconds=clock() - began)

    if start < at:
        return ceil((at - start).total_seconds())

    # Se recorre en orden y cada renglón se mira una vez: lo que vuelve a pendiente espera a la próxima entrega.
    after = ("-infinity", 0, "", "", "")
    while clock() - began < budget:
        claimed, after = _claim(conn, owner_id, current(), after)
        if after is None:
            break
        gone: set[int] = set()
        for send in claimed:
            if clock() - began >= budget:
                _record(conn, send, "pending")  # sin mandar: queda para la próxima
            elif send["device_id"] not in gone:  # los de un dispositivo dado de baja ya quedaron salteados
                if _send(conn, send, current()) is push.Result.GONE:
                    gone.add(send["device_id"])

    unfinished = conn.execute(
        "select exists (select 1 from reminder_sends s join push_devices d on d.id = s.device_id "
        "where d.owner_id = %s and s.due_at <= %s and s.state in ('pending', 'sending'))",
        [owner_id, at],
    ).fetchone()[0]
    if not unfinished:
        return None
    return 60 if current() - at < timedelta(minutes=10) else 600


def _claim(conn: psycopg.Connection, owner_id: str, now: datetime, after: tuple) -> tuple[list[dict], tuple | None]:
    """La tanda que sigue: saltea lo que ya no vale y marca `sending` el resto, con la cuenta trabada.

    Devuelve lo tomado y hasta dónde se miró, o `None` si no quedaba nada.
    """
    with conn.transaction():
        store.lock(conn, owner_id)
        account = store.by_id(conn, owner_id)
        with conn.cursor(row_factory=psycopg.rows.dict_row) as cursor:
            rows = cursor.execute(
                "select s.device_id, s.reminder_id, s.day, s.time_of_day, s.due_at, "
                "d.endpoint, d.p256dh, d.auth, d.origin, d.session_version, d.gone_at, "
                "r.name, r.days, r.time_of_day as current_time, r.is_active, r.deleted_at, "
                "exists (select 1 from reminder_logs l where l.owner_id = d.owner_id "
                "  and l.reminder_id = s.reminder_id and l.day = s.day and l.deleted_at is null) as taken "
                "from reminder_sends s join push_devices d on d.id = s.device_id "
                "left join reminders r on r.owner_id = d.owner_id and r.id = s.reminder_id "
                "where d.owner_id = %s and s.due_at <= %s "
                "and (s.state = 'pending' or (s.state = 'sending' and s.claimed_at < %s)) "
                "and (s.due_at, s.device_id, s.reminder_id, s.day, s.time_of_day) > (%s, %s, %s, %s, %s) "
                "order by s.due_at, s.device_id, s.reminder_id, s.day, s.time_of_day limit %s",
                [owner_id, now, now - STALE_CLAIM, *after, BATCH],
            ).fetchall()
        claimed = []
        for row in rows:
            row["claimed_at"] = now
            valid = (
                account is not None
                and not account.disabled
                and row["session_version"] == account.session_version
                and row["gone_at"] is None
                and row["is_active"]  # sin aviso, viene vacío
                and row["deleted_at"] is None
                and row["current_time"] == row["time_of_day"]
                and date.fromisoformat(row["day"]).isoweekday() in row["days"]
                and not row["taken"]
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


def _key(send: dict) -> tuple:
    return send["device_id"], send["reminder_id"], send["day"], send["time_of_day"]


def _record(conn: psycopg.Connection, send: dict, state: str) -> None:
    # solo si sigue tomado por esta corrida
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
        ttl=ttl,
    )
    match result:
        case push.Result.SENT:
            _record(conn, send, "sent")
        case push.Result.NO_RESPONSE:  # lo más probable es que haya llegado; reintentar lo haría sonar de más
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
    """La suscripción ya no existe: el dispositivo queda dado de baja y sin nada por mandar."""
    with conn.transaction():
        # por dirección: si mientras tanto se registró una nueva, esa sigue viva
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


# --- cada 6 horas --------------------------------------------------------------------------------


def run_all(conn: psycopg.Connection, now: datetime) -> None:
    """La red de seguridad: planea y encola todas las cuentas, manda lo atrasado y limpia."""
    if not push.enabled():
        return
    # desde el arranque: lo que tarde en planear y encolar se le descuenta a mandar, y todo entra en la función
    started = time.monotonic()
    queue_left = RUN_BUDGET
    owners = [owner for (owner,) in conn.execute("select distinct owner_id from push_devices order by 1")]
    # primero queda todo planeado y encolado: mandar es lo que puede agotar el tiempo de la función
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
