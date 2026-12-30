"""La API: rutas y manejo de errores."""

import os
from typing import Any

import psycopg
from fastapi import Body, Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException

from server import auth
from server.accounts import routes as account_routes
from server.accounts.store import Account
from server.db import request_db
from server.errors import ApiError
from server.food_ai import routes as food_ai_routes
from server.reminders import queue
from server.reminders import routes as reminder_routes
from server.reminders import service as reminders
from server.sync import private, service
from server.sync.models import SyncRequest

REQUIRED_ENV = ("DATABASE_URL", "COOKIE_SECRET")
# Largo mínimo y cómo generar uno.
MIN_SECRETS = {"COOKIE_SECRET": (32, "python3 -c 'import secrets; print(secrets.token_hex(32))'")}


def check_env() -> None:
    """Sin los secretos el servidor no arranca. El mensaje nombra la variable, nunca su valor."""
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name, "").strip()]
    if missing:
        raise RuntimeError(f"Faltan variables de entorno: {', '.join(missing)}")
    if os.environ.get("COOKIE_SECURE") == "0":  # solo en local
        return
    short = [
        f"{name} tiene que tener {minimum} caracteres o más. Generá uno con: {command}"
        for name, (minimum, command) in MIN_SECRETS.items()
        if len(os.environ[name].strip()) < minimum
    ]
    if short:
        raise RuntimeError(" | ".join(short))


check_env()

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


INVALID_REQUEST = "El pedido no tiene la forma esperada."
SCHEMA = 1


def error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": code, "message": message}, status_code=status)


@app.exception_handler(ApiError)
def api_error(_: Request, exc: ApiError):
    return error(exc.status, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, exc: RequestValidationError):
    # sin el detalle: repetiría lo recibido
    if any(detail["type"] == "string_too_long" for detail in exc.errors()):
        return error(422, "invalid_request", "Ese texto es demasiado largo.")
    return error(422, "invalid_request", INVALID_REQUEST)


@app.exception_handler(HTTPException)
def http_error(_: Request, exc: HTTPException):
    if exc.status_code == 404:
        return error(404, "not_found", "Esa ruta no existe.")
    if exc.status_code == 405:
        return error(405, "method_not_allowed", "Esa ruta no acepta ese método.")
    return error(exc.status_code, "invalid_request", INVALID_REQUEST)


@app.exception_handler(Exception)
def server_error(_: Request, __: Exception):
    return error(500, "server_error", "Algo falló en el servidor. Probá de nuevo.")


app.include_router(account_routes.router)
app.include_router(reminder_routes.router)
app.include_router(food_ai_routes.router)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/sync")
def sync(
    incoming: Request,
    response: Response,
    body: Any = Body(),
    account: Account = Depends(auth.require_account),
    conn: psycopg.Connection = Depends(request_db),  # la misma que usó el control de acceso
):
    if not isinstance(body, dict):
        raise ApiError(422, "invalid_request", INVALID_REQUEST)
    # Primero la versión: una app de otra versión puede mandar otra forma.
    schema = body.get("schema")
    if type(schema) is not int or schema != SCHEMA:
        raise ApiError(409, "update_required", "Hay una versión nueva de la app. Cerrala y volvé a abrirla.")
    try:
        request = SyncRequest.model_validate(body)
    except ValidationError:
        raise ApiError(422, "invalid_request", INVALID_REQUEST) from None
    result = private.run_quietly(request.changes, lambda: service.sync(
        conn, account.id, request.cursor, request.changes, request.server_id, account.session_version
    ))
    with queue.request_headers(incoming.headers):
        reminders.enqueue(conn, account.id, reminders.utcnow())  # repone lo que haya quedado sin encolar; nunca lanza
    auth.set_session_cookie(response, account)
    return result
