"""The session: you sign in with username and password and get a signed cookie."""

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
MAX_AGE = 400 * 24 * 60 * 60  # the maximum browsers accept


def _signer() -> TimestampSigner:
    return TimestampSigner(os.environ["COOKIE_SECRET"])


def _cookie_flags() -> dict:
    # Safari does not accept Secure cookies on http://localhost: COOKIE_SECURE=0 only locally.
    return {"path": COOKIE_PATH, "httponly": True, "samesite": "strict", "secure": os.environ.get("COOKIE_SECURE") != "0"}


def set_session_cookie(response: Response, account: Account) -> None:
    value = _signer().sign(f"{account.id}:{account.session_version}".encode()).decode()
    response.set_cookie(COOKIE_NAME, value, max_age=MAX_AGE, **_cookie_flags())


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, **_cookie_flags())


def no_access() -> ApiError:
    return ApiError(401, "no_access", "Poné tu contraseña para seguir sincronizando.")


def _read_cookie(cookie: str | None) -> tuple[str, str]:
    """The account and session version the server signed, or empty strings."""
    if not cookie:
        return "", ""
    try:
        value = _signer().unsign(cookie, max_age=MAX_AGE).decode()
    except (BadData, UnicodeError):
        return "", ""
    account_id, _, version = value.partition(":")
    return account_id, version


def _claim(request: Request) -> tuple[str, str]:
    """What can be rejected without reading the database: the cookie and which account the page says the request is for.
    """
    account_id, version = _read_cookie(request.cookies.get(COOKIE_NAME))
    if not account_id or request.headers.get("x-account") != account_id:
        raise no_access()
    return account_id, version


def current_account(conn: psycopg.Connection, account_id: str, version: int | str | None) -> Account:
    """The account, if its session is still valid: it exists, is not suspended and the version matches. Otherwise, 401.

    With `version` as `None` there is no session to compare with.
    """
    account = store.by_id(conn, account_id)
    if account and not account.disabled and (version is None or str(version) == str(account.session_version)):
        return account
    raise no_access()


def require_account(
    claim: tuple[str, str] = Depends(_claim),  # before the connection: that way a request without a session opens none
    conn: psycopg.Connection = Depends(request_db),
) -> Account:
    """Dependency of the private routes. It does not touch the cookie: sync and the password change renew it.

    The page says in `X-Account` which account the request is for; if it is not the cookie's, nothing is read
    or written.
    """
    return current_account(conn, *claim)


def require_owner(account: Account = Depends(require_account)) -> Account:
    if not account.is_owner:
        raise ApiError(403, "not_owner", "Solo la cuenta dueña puede hacer esto.")
    return account
