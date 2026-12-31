"""Entrar y salir, los links, la contraseña y lo que hace la cuenta dueña."""

from datetime import datetime
from typing import Annotated

import psycopg
from fastapi import APIRouter, Depends, Request, Response
from pydantic import AfterValidator, BaseModel, StrictBool
from pydantic_core import PydanticCustomError

from server import auth, passwords
from server.accounts import limits, links, store
from server.accounts.store import Account
from server.db import request_db
from server.errors import ApiError
from server.sync.models import format_stamp

router = APIRouter()
# En el decorador se resuelve antes que todo: quien no es la dueña no llega a la ruta.
OWNER_ONLY = [Depends(auth.require_owner)]

# Topes muy por encima de lo válido: un texto enorme se rechaza antes de normalizarlo o guardar nada.
def _up_to(limit: int) -> AfterValidator:
    # a mano y no con `Field(max_length=...)`, que además rechaza un sustituto suelto y ese tiene que dar 401
    def check(text: str) -> str:
        if len(text) > limit:
            raise PydanticCustomError("string_too_long", "texto demasiado largo")
        return text

    return AfterValidator(check)


ShortText = Annotated[str, _up_to(200)]  # usuario (30) y token de un link (43)
PasswordText = Annotated[str, _up_to(1024)]  # la contraseña admite 128 ya normalizada


class LoginRequest(BaseModel):
    username: ShortText
    password: PasswordText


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
    token: ShortText


class UseLinkRequest(BaseModel):
    token: ShortText
    username: ShortText | None = None
    password: PasswordText


class PasswordRequest(BaseModel):
    current: PasswordText
    next: PasswordText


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
        auth.current_account(conn, account.id, account.session_version)
        links.cancel_resets(conn, account.id)  # quien tenga uno ya no puede pisar la contraseña nueva
        changed = store.set_password_hash(conn, account.id, hashed)
    response = Response(status_code=204)
    auth.set_session_cookie(response, changed)
    return response


def _new_link(link: tuple[str, datetime]) -> dict:
    token, expires_at = link
    return {"token": token, "expiresAt": format_stamp(expires_at)}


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
    account = store.existing(conn, account_id)
    if account.is_owner:  # con su sesión abierta, cualquiera le cambiaría la contraseña sin saber la actual
        raise ApiError(422, "is_owner", "La contraseña de la cuenta dueña se recupera con el comando `reset-link`.")
    return _new_link(links.create_link(conn, "reset", account.id))


@router.post("/api/people/{account_id}/access", status_code=204, dependencies=OWNER_ONLY)
def access(account_id: str, body: AccessRequest, conn: psycopg.Connection = Depends(request_db)):
    if store.existing(conn, account_id).is_owner:
        raise ApiError(422, "is_owner", "La cuenta dueña no se puede suspender.")
    store.set_access(conn, account_id, body.enabled)
    return Response(status_code=204)
