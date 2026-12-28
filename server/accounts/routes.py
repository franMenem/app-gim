"""Entrar y salir."""

import psycopg
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel

from server import auth, passwords
from server.accounts import limits, store
from server.db import request_db
from server.errors import ApiError

router = APIRouter()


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
