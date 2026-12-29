"""Lo que pide la app para que este teléfono reciba avisos."""

import base64
import binascii
import re
import zoneinfo
from datetime import datetime, timedelta
from typing import Annotated
from urllib.parse import urlsplit

import psycopg
from fastapi import APIRouter, Depends, Request, Response
from pydantic import AfterValidator, BaseModel

from server import auth
from server.accounts import store
from server.accounts.routes import ShortText
from server.accounts.store import Account
from server.db import request_db
from server.errors import ApiError
from server.reminders import push, queue, service

router = APIRouter()

MAX_DEVICES = 10
TEST_EVERY = timedelta(seconds=10)
# El servidor le escribe a la dirección que manda el navegador: solo a los servicios de notificaciones conocidos.
PUSH_HOSTS = {"fcm.googleapis.com"}
PUSH_DOMAINS = (".push.apple.com", ".push.services.mozilla.com", ".notify.windows.com")


def _printable(text: str) -> str:
    # ASCII sin espacios: `urlsplit` descarta tabulaciones y saltos, y Postgres no acepta el carácter nulo
    if len(text) > 2048 or not re.fullmatch(r"[!-~]+", text):
        raise ValueError("no es una dirección")
    return text


Endpoint = Annotated[str, AfterValidator(_printable)]


class SubscriptionRequest(BaseModel):
    endpoint: Endpoint
    p256dh: ShortText
    auth: ShortText
    timezone: ShortText


class EndpointRequest(BaseModel):
    endpoint: Endpoint


def _invalid(message: str) -> ApiError:
    return ApiError(422, "invalid_request", message)


def _reminders_off() -> ApiError:
    return ApiError(503, "reminders_off", "Los avisos todavía no están disponibles.")


def _gone() -> ApiError:
    return ApiError(410, "subscription_gone", "Este teléfono dejó de recibir avisos.")


def _require_key() -> str:
    key = push.public_key()
    if key is None:
        raise _reminders_off()
    return key


def _known_service(endpoint: str) -> bool:
    if not endpoint.startswith("https://"):
        return False
    try:
        host = urlsplit(endpoint).netloc.lower()
    except ValueError:
        return False
    # sin usuario, puerto ni `\`: `urllib3`, que es quien manda, los lee distinto que `urlsplit`
    if not re.fullmatch(r"[a-z0-9.-]+", host):
        return False
    return host in PUSH_HOSTS or host.endswith(PUSH_DOMAINS)


def _decoded(text: str) -> bytes:
    if not re.fullmatch(r"[A-Za-z0-9_-]+={0,2}", text):
        return b""
    try:
        return base64.urlsafe_b64decode(text.rstrip("=") + "=" * (-len(text.rstrip("=")) % 4))
    except binascii.Error:
        return b""


def _check(subscription: SubscriptionRequest) -> None:
    if not _known_service(subscription.endpoint):
        raise _invalid("Este navegador usa un servicio de avisos que no está admitido.")
    point = _decoded(subscription.p256dh)
    if len(point) != 65 or point[0] != 0x04 or len(_decoded(subscription.auth)) != 16:
        raise _invalid("Las claves de la suscripción no sirven.")
    if subscription.timezone not in zoneinfo.available_timezones():
        raise _invalid("No reconozco la zona horaria de este teléfono.")


def _site(request: Request) -> str:
    """El `origin` de la página, que tiene que ser el sitio al que llegó el pedido.

    En Vercel `Host` es el dominio al que entró el navegador, y con otro el pedido no llega a este proyecto.
    """
    origin = request.headers.get("origin")
    if origin != f"https://{request.headers.get('host')}":
        raise ApiError(403, "bad_origin", "Los avisos no se pueden prender desde esta dirección.")
    return origin


@router.get("/api/avisos/clave", dependencies=[Depends(auth.require_account)])
def key():
    return {"publicKey": _require_key()}


@router.put("/api/avisos/dispositivo", status_code=204)
def register(
    body: SubscriptionRequest,
    request: Request,
    account: Account = Depends(auth.require_account),
    conn: psycopg.Connection = Depends(request_db),
):
    _check(body)
    origin = _site(request)
    _require_key()
    now = service.utcnow()
    with conn.transaction():
        store.lock(conn, account.id)
        # mientras se esperaba el candado otro pedido pudo cerrar esta sesión
        auth.current_account(conn, account.id, account.session_version)
        _save(conn, account, body, origin, now)
        service.plan_rows(conn, account.id, now)
    with queue.request_headers(request.headers):
        service.enqueue(conn, account.id, now)
    return Response(status_code=204)


def _save(
    conn: psycopg.Connection, account: Account, body: SubscriptionRequest, origin: str, now: datetime
) -> None:
    values = [account.id, body.p256dh, body.auth, body.timezone, origin, account.session_version, now, body.endpoint]
    created = conn.execute(
        "insert into push_devices (owner_id, p256dh, auth, timezone, origin, session_version, seen_at, endpoint) "
        "values (%s, %s, %s, %s, %s, %s, %s, %s) on conflict (endpoint) do nothing returning id",
        values,
    ).fetchone()
    if created:
        device_id = created[0]
    else:
        device_id, owner_id, gone_at = conn.execute(
            "select id, owner_id, gone_at from push_devices where endpoint = %s for update", [body.endpoint]
        ).fetchone()
        if gone_at is not None:
            raise _gone()
        if owner_id != account.id:  # el teléfono cambió de cuenta: lo planeado era de la otra
            conn.execute("delete from reminder_sends where device_id = %s", [device_id])
        conn.execute(
            "update push_devices set owner_id = %s, p256dh = %s, auth = %s, timezone = %s, origin = %s, "
            "session_version = %s, seen_at = %s where endpoint = %s",
            values,
        )
    conn.execute(
        "delete from push_devices where id in (select id from push_devices where owner_id = %s and id <> %s "
        "order by seen_at desc, id desc offset %s)",
        [account.id, device_id, MAX_DEVICES - 1],
    )


@router.delete("/api/avisos/dispositivo", status_code=204)
def forget(
    body: EndpointRequest,  # en el cuerpo: la dirección de la suscripción no puede quedar en los registros
    account: Account = Depends(auth.require_account),
    conn: psycopg.Connection = Depends(request_db),
):
    with conn.transaction():
        store.lock(conn, account.id)
        conn.execute("delete from push_devices where owner_id = %s and endpoint = %s", [account.id, body.endpoint])
    return Response(status_code=204)


@router.post("/api/avisos/prueba", status_code=204)
def probe(
    body: EndpointRequest,
    account: Account = Depends(auth.require_account),
    conn: psycopg.Connection = Depends(request_db),
):
    _require_key()
    device = conn.execute(
        "select id, p256dh, auth, origin, gone_at from push_devices where owner_id = %s and endpoint = %s",
        [account.id, body.endpoint],
    ).fetchone()
    if device is None:
        raise ApiError(404, "not_found", "Ese teléfono no tiene los avisos prendidos.")
    device_id, p256dh, secret, origin, gone_at = device
    if gone_at is not None:
        raise _gone()
    now = service.utcnow()
    # en una sola sentencia: de dos pedidos a la vez pasa uno
    turn = conn.execute(
        "update push_devices set tested_at = %s where id = %s and (tested_at is null or tested_at <= %s) returning id",
        [now, device_id, now - TEST_EVERY],
    ).fetchone()
    if turn is None:
        raise ApiError(429, "too_many", "Esperá unos segundos para mandar otro.")
    match push.send_test(body.endpoint, p256dh, secret, origin):
        case push.Result.SENT | push.Result.NO_RESPONSE:
            return Response(status_code=204)
        case push.Result.GONE:
            if service.mark_gone(conn, device_id, body.endpoint, now):
                raise _gone()
    raise ApiError(502, "push_failed", "No pude mandar el aviso. Probá de nuevo.")
