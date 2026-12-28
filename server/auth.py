"""La sesión: se entra con usuario y contraseña y queda una cookie firmada."""

import os

import psycopg
from fastapi import Depends, Request, Response
from itsdangerous import BadData, TimestampSigner

from server.accounts import store
from server.accounts.store import Account
from server.db import request_db
from server.errors import ApiError

COOKIE_NAME = "gym"
COOKIE_PATH = "/api"
MAX_AGE = 400 * 24 * 60 * 60  # el máximo que aceptan los navegadores


def _signer() -> TimestampSigner:
    return TimestampSigner(os.environ["COOKIE_SECRET"])


def _cookie_flags() -> dict:
    # Safari no acepta cookies Secure en http://localhost: COOKIE_SECURE=0 solo en local.
    return {"path": COOKIE_PATH, "httponly": True, "samesite": "strict", "secure": os.environ.get("COOKIE_SECURE") != "0"}


def set_session_cookie(response: Response, account: Account) -> None:
    value = _signer().sign(f"{account.id}:{account.session_version}".encode()).decode()
    response.set_cookie(COOKIE_NAME, value, max_age=MAX_AGE, **_cookie_flags())


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, **_cookie_flags())


def no_access() -> ApiError:
    return ApiError(401, "no_access", "Poné tu contraseña para seguir sincronizando.")


def _read_cookie(cookie: str | None) -> tuple[str, str]:
    """La cuenta y la versión de sesión que firmó el servidor, o vacías."""
    if not cookie:
        return "", ""
    try:
        value = _signer().unsign(cookie, max_age=MAX_AGE).decode()
    except (BadData, UnicodeError):
        return "", ""
    account_id, _, version = value.partition(":")
    return account_id, version


def _claim(request: Request) -> tuple[str, str]:
    """Lo que se puede rechazar sin mirar la base: la cookie y para qué cuenta dice la página que es el pedido."""
    account_id, version = _read_cookie(request.cookies.get(COOKIE_NAME))
    if not account_id or request.headers.get("x-account") != account_id:
        raise no_access()
    return account_id, version


def current_account(conn: psycopg.Connection, account_id: str, version: int | str | None) -> Account:
    """La cuenta, si su sesión sigue vigente: existe, no está suspendida y la versión es la misma. Si no, 401.

    Con `version` en `None` no hay sesión con la que comparar.
    """
    account = store.by_id(conn, account_id)
    if account and not account.disabled and (version is None or str(version) == str(account.session_version)):
        return account
    raise no_access()


def require_account(
    claim: tuple[str, str] = Depends(_claim),  # antes que la conexión: así un pedido sin sesión no abre ninguna
    conn: psycopg.Connection = Depends(request_db),
) -> Account:
    """Dependencia de las rutas privadas. No toca la cookie: la renueva la sincronización y el cambio de contraseña.

    La página dice en `X-Account` para qué cuenta es el pedido; si no es la de la cookie, no se lee ni se escribe.
    """
    return current_account(conn, *claim)


def require_owner(account: Account = Depends(require_account)) -> Account:
    if not account.is_owner:
        raise ApiError(403, "not_owner", "Solo la cuenta dueña puede hacer esto.")
    return account
