"""La puerta al envío: el mensaje cifrado al servicio de notificaciones del teléfono.

Nada de acá escribe en el registro la dirección, las claves ni el nombre del aviso.
"""

import base64
import json
import logging
import os
from enum import Enum
from urllib.parse import quote

TIMEOUT = 10.0  # segundos por envío
BODY = "Tocá para marcarlo como tomado."
TEST_TTL = 300  # la prueba se mira en el momento

log = logging.getLogger(__name__)


class Result(Enum):
    SENT = "sent"
    GONE = "gone"  # la suscripción ya no existe
    RETRY = "retry"  # seguro que no llegó
    NO_RESPONSE = "no_response"  # salió, pero no se sabe qué pasó
    REJECTED = "rejected"


def enabled() -> bool:
    return bool(os.environ.get("VAPID_PRIVATE_KEY", "").strip())


def public_key() -> str | None:
    """La clave pública con la que el teléfono se suscribe, o `None` si no hay una privada que sirva."""
    private = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if not private:
        return None
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid

    try:
        point = Vapid.from_string(private).public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
    except Exception:  # el detalle del error podría repetir la clave
        log.error("VAPID_PRIVATE_KEY está mal formada")
        return None
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode()


SINGULAR = {"cápsulas": "cápsula", "comprimidos": "comprimido", "scoops": "scoop", "gotas": "gota", "sobres": "sobre"}


def format_dose(amount: float, unit: str) -> str:
    """Como en la app: coma decimal, punto de miles y singular para 1."""
    number = f"{amount:,.2f}".rstrip("0").rstrip(".")
    number = number.translate(str.maketrans(",.", ".,"))
    return f"{number} {SINGULAR.get(unit, unit) if amount == 1 else unit}"


def send(
    endpoint: str,
    p256dh: str,
    auth: str,
    origin: str,
    *,
    name: str,
    reminder_id: str,
    day: str,
    time_of_day: str,
    ttl: int,
    dose: str | None = None,
) -> Result:
    """Manda un aviso. No lanza: todo lo que puede pasar es un `Result`."""
    navigate = f"{origin}/avisos?aviso={quote(reminder_id, safe='')}&dia={day}&hora={time_of_day}"
    body = f"{dose}. {BODY}" if dose else BODY
    return _push(endpoint, p256dh, auth, origin, title=name, body=body, navigate=navigate, ttl=ttl)


def send_stock(
    endpoint: str,
    p256dh: str,
    auth: str,
    origin: str,
    *,
    name: str,
    reminder_id: str,
    days: int,
    empty: bool,
    ttl: int,
) -> Result:
    """El aviso de compra. No lanza."""
    if empty:
        body = "No queda nada, según la cuenta."
    else:
        left = "menos de un día" if days == 0 else "1 día" if days == 1 else f"{days} días"
        body = f"Te queda para {left}. Comprá más."
    navigate = f"{origin}/avisos/{quote(reminder_id, safe='')}/stock"
    return _push(endpoint, p256dh, auth, origin, title=name, body=body, navigate=navigate, ttl=ttl)


def send_test(endpoint: str, p256dh: str, auth: str, origin: str) -> Result:
    return _push(
        endpoint,
        p256dh,
        auth,
        origin,
        title="Aviso de prueba",
        body="Así te van a llegar los avisos.",
        navigate=f"{origin}/avisos",
        ttl=TEST_TTL,
    )


def _push(
    endpoint: str, p256dh: str, auth: str, origin: str, *, title: str, body: str, navigate: str, ttl: int
) -> Result:
    # se importan recién acá: la sincronización no paga su arranque
    from pywebpush import WebPushException, webpush
    from py_vapid import Vapid
    from urllib3 import Timeout

    # Formato declarativo: el sistema muestra la notificación sin pasar por el service worker.
    message = {"web_push": 8030, "notification": {"title": title, "body": body, "navigate": navigate}}
    session = None
    try:
        session = _session()
        webpush(
            {"endpoint": endpoint, "keys": {"p256dh": p256dh, "auth": auth}},
            data=json.dumps(message, ensure_ascii=False),
            vapid_private_key=Vapid.from_string(os.environ["VAPID_PRIVATE_KEY"].strip()),
            vapid_claims={"sub": origin},
            headers={"Urgency": "high"},
            ttl=ttl,
            timeout=Timeout(total=TIMEOUT),
            requests_session=session,
        )
    except WebPushException as error:
        result = _by_status(error.status_code)
        if result is Result.REJECTED:  # solo el código: el texto de la respuesta podría repetir la dirección
            log.error("El servicio de notificaciones rechazó el envío: %s", error.status_code)
        return result
    except Exception as error:
        # `requests` llama `ConnectionError` también a un corte posterior al envío: decide si se llegó a conectar.
        if session is not None and session.connected:
            return Result.NO_RESPONSE
        from requests import RequestException

        if isinstance(error, RequestException):
            return Result.RETRY
        log.error("No se pudo armar el envío: %s", type(error).__name__)
        return Result.REJECTED
    finally:
        if session is not None:
            session.close()
    return Result.SENT


def _by_status(status: int | None) -> Result:
    if status is None:
        return Result.REJECTED
    if 200 <= status < 300:
        return Result.SENT
    if status in (404, 410):
        return Result.GONE
    if status == 429 or status >= 500:
        return Result.RETRY
    return Result.REJECTED


def _session():
    """Una sesión de `requests` que no sigue redirecciones y anota si llegó a conectarse."""
    import requests
    from requests.adapters import HTTPAdapter

    class Session(requests.Session):
        connected = False

        def post(self, url, **kwargs):
            return super().post(url, allow_redirects=False, **kwargs)

    session = Session()
    session.trust_env = False  # sin proxies ni `.netrc` de la máquina

    def watched(pool):
        class Connection(pool.ConnectionCls):
            def connect(self):
                super().connect()  # con `https`, incluye el saludo TLS
                session.connected = True

        return type(pool.__name__, (pool,), {"ConnectionCls": Connection})

    adapter = HTTPAdapter(max_retries=0)
    manager = adapter.poolmanager
    manager.pool_classes_by_scheme = {scheme: watched(pool) for scheme, pool in manager.pool_classes_by_scheme.items()}
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session
