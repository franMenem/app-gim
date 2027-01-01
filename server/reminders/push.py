"""The gateway to sending: the encrypted message to the phone's notification service.

Nothing here writes the address, the keys or the reminder's name to the logs.
"""

import base64
import json
import logging
import os
from enum import Enum
from urllib.parse import quote

TIMEOUT = 10.0  # seconds per send
BODY = "Tocá para marcarlo como tomado."
TEST_TTL = 300  # the test is looked at right away

log = logging.getLogger(__name__)


class Result(Enum):
    SENT = "sent"
    GONE = "gone"  # the subscription no longer exists
    RETRY = "retry"  # it certainly did not arrive
    NO_RESPONSE = "no_response"  # it went out, but what happened is unknown
    REJECTED = "rejected"


def enabled() -> bool:
    return bool(os.environ.get("VAPID_PRIVATE_KEY", "").strip())


def public_key() -> str | None:
    """The public key the phone subscribes with, or `None` if there is no usable private one."""
    private = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    if not private:
        return None
    from cryptography.hazmat.primitives import serialization
    from py_vapid import Vapid

    try:
        point = Vapid.from_string(private).public_key.public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
    except Exception:  # the error detail could repeat the key
        log.error("VAPID_PRIVATE_KEY está mal formada")
        return None
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode()


SINGULAR = {"cápsulas": "cápsula", "comprimidos": "comprimido", "scoops": "scoop", "gotas": "gota", "sobres": "sobre"}


def format_dose(amount: float, unit: str) -> str:
    """As in the app: decimal comma, thousands dot and singular for 1."""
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
    """Sends a reminder. Does not raise: everything that can happen is a `Result`."""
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
    """The stock notice. Does not raise."""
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
    # imported only here: sync does not pay their startup cost
    from pywebpush import WebPushException, webpush
    from py_vapid import Vapid
    from urllib3 import Timeout

    # Declarative format: the system shows the notification without going through the service worker.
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
        if result is Result.REJECTED:  # only the code: the response text could repeat the address
            log.error("El servicio de notificaciones rechazó el envío: %s", error.status_code)
        return result
    except Exception as error:
        # `requests` also raises `ConnectionError` for a drop after sending: what decides is whether it got to connect.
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
    """A `requests` session that does not follow redirects and records whether it got to connect."""
    import requests
    from requests.adapters import HTTPAdapter

    class Session(requests.Session):
        connected = False

        def post(self, url, **kwargs):
            return super().post(url, allow_redirects=False, **kwargs)

    session = Session()
    session.trust_env = False  # ignores the machine's proxies and `.netrc`

    def watched(pool):
        class Connection(pool.ConnectionCls):
            def connect(self):
                super().connect()  # with `https`, it includes the TLS handshake
                session.connected = True

        return type(pool.__name__, (pool,), {"ConnectionCls": Connection})

    adapter = HTTPAdapter(max_retries=0)
    manager = adapter.poolmanager
    manager.pool_classes_by_scheme = {scheme: watched(pool) for scheme, pool in manager.pool_classes_by_scheme.items()}
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    return session
