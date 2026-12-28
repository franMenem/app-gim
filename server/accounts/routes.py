"""Entrar y salir, los links, la contraseña y lo que hace la cuenta dueña."""

from datetime import datetime

import psycopg
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, StrictBool

from server import auth, passwords
from server.accounts import limits, links, store
from server.accounts.store import Account
from server.db import request_db
from server.errors import ApiError
from server.sync.models import format_stamp

router = APIRouter()
# En el decorador se resuelve antes que todo: quien no es la dueña no llega a la ruta.
OWNER_ONLY = [Depends(auth.require_owner)]


class LoginRequest(BaseModel):
    username: str
    password: str


@router.post("/api/login")
def login(body: LoginRequest, request: Request, response: Response, conn: psycopg.Connection = Depends(request_db)):
    attempt = limits.begin_attempt(conn, body.username, limits.client_ip(request))
    account = store.by_username(conn, body.username)
    # fuera de toda transacción: `scrypt` tarda, y se calcula también para un usuario que no existe
    if not passwords.verify_password(body.password, account.password_hash if account else None):
        raise ApiError(401, "bad_credentials", "Usuario o contraseña incorrectos.")
    limits.attempt_ok(conn, attempt, body.username)
    if account.disabled:
        raise ApiError(403, "disabled", "Esta cuenta está suspendida. Hablá con quien te invitó.")
    auth.set_session_cookie(response, account)
    return {"account": {"id": account.id, "username": account.username, "isOwner": account.is_owner}}


@router.post("/api/logout", status_code=204, dependencies=[Depends(auth.require_account)])
def logout():
    response = Response(status_code=204)
    auth.clear_session_cookie(response)
    return response


class LinkRequest(BaseModel):
    token: str


class UseLinkRequest(BaseModel):
    token: str
    username: str | None = None
    password: str


class PasswordRequest(BaseModel):
    current: str
    next: str


class AccessRequest(BaseModel):
    enabled: StrictBool


@router.post("/api/links/check")
def check_link(body: LinkRequest, conn: psycopg.Connection = Depends(request_db)):
    link = links.check_link(conn, body.token)
    if link is None:
        raise links.gone()
    return {"kind": link.kind} | ({"username": link.username} if link.username else {})


@router.post("/api/links/use", status_code=204)
def use_link(body: UseLinkRequest, conn: psycopg.Connection = Depends(request_db)):
    links.use_link(conn, body.token, body.username, body.password)  # sin cookie: después hay que entrar
    return Response(status_code=204)


@router.post("/api/password", status_code=204)
def change_password(
    body: PasswordRequest,
    request: Request,
    account: Account = Depends(auth.require_account),
    conn: psycopg.Connection = Depends(request_db),
):
    attempt = limits.begin_attempt(conn, account.username, limits.client_ip(request))
    if not passwords.verify_password(body.current, account.password_hash):
        raise ApiError(401, "bad_credentials", "La contraseña actual no es correcta.")
    limits.attempt_ok(conn, attempt, account.username)
    problem = passwords.password_problem(body.next, account.username)
    if problem:
        raise ApiError(422, "weak", problem)
    hashed = passwords.hash_password(body.next)
    with conn.transaction():
        store.lock(conn, account.id)
        # mientras se esperaba el candado otro pedido pudo cerrar esta sesión
        current = store.by_id(conn, account.id)
        if current is None or current.disabled or current.session_version != account.session_version:
            raise auth.no_access()
        changed = store.set_password_hash(conn, account.id, hashed)
    response = Response(status_code=204)
    auth.set_session_cookie(response, changed)
    return response


def _new_link(link: tuple[str, datetime]) -> dict:
    token, expires_at = link
    return {"token": token, "expiresAt": format_stamp(expires_at)}


def _existing(conn: psycopg.Connection, account_id: str) -> Account:
    account = store.by_id(conn, account_id)
    if account is None:
        raise ApiError(404, "not_found", "Esa cuenta no existe.")
    return account


@router.get("/api/people", dependencies=OWNER_ONLY)
def people(conn: psycopg.Connection = Depends(request_db)):
    return {
        "people": [
            {"id": a.id, "username": a.username, "isOwner": a.is_owner, "disabled": a.disabled}
            for a in store.all_accounts(conn)
        ],
        "pendingInvites": links.pending_invites(conn),
    }


@router.post("/api/people/invite", dependencies=OWNER_ONLY)
def invite(conn: psycopg.Connection = Depends(request_db)):
    return _new_link(links.create_link(conn, "invite"))


@router.post("/api/people/cancel-invites", status_code=204, dependencies=OWNER_ONLY)
def cancel_invites(conn: psycopg.Connection = Depends(request_db)):
    links.cancel_invites(conn)
    return Response(status_code=204)


@router.post("/api/people/{account_id}/reset", dependencies=OWNER_ONLY)
def reset(account_id: str, conn: psycopg.Connection = Depends(request_db)):
    return _new_link(links.create_link(conn, "reset", _existing(conn, account_id).id))


@router.post("/api/people/{account_id}/access", status_code=204, dependencies=OWNER_ONLY)
def access(account_id: str, body: AccessRequest, conn: psycopg.Connection = Depends(request_db)):
    if _existing(conn, account_id).is_owner:
        raise ApiError(422, "is_owner", "La cuenta dueña no se puede suspender.")
    store.set_access(conn, account_id, body.enabled)
    return Response(status_code=204)
