"""La API: rutas y manejo de errores."""

import os
from typing import Any

from fastapi import Body, Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError
from starlette.exceptions import HTTPException

from server import auth
from server.db import connect
from server.errors import ApiError
from server.sync import service
from server.sync.models import SyncRequest

REQUIRED_ENV = ("DATABASE_URL", "APP_ACCESS_CODE", "COOKIE_SECRET")
# Largo mínimo y cómo generar uno. El del código no cuenta espacios ni guiones.
MIN_SECRETS = {
    "APP_ACCESS_CODE": (20, "uv run python -m server.auth nuevo-codigo"),
    "COOKIE_SECRET": (32, "python3 -c 'import secrets; print(secrets.token_hex(32))'"),
}


def check_env() -> None:
    """Sin los secretos el servidor no arranca. El mensaje nombra la variable, nunca su valor."""
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name, "").strip()]
    if "APP_ACCESS_CODE" not in missing and not auth.normalize_code(os.environ["APP_ACCESS_CODE"]):
        missing.append("APP_ACCESS_CODE")
    if missing:
        raise RuntimeError(f"Faltan variables de entorno: {', '.join(missing)}")
    if os.environ.get("COOKIE_SECURE") == "0":  # solo en local
        return
    lengths = {
        "APP_ACCESS_CODE": len(auth.normalize_code(os.environ["APP_ACCESS_CODE"])),
        "COOKIE_SECRET": len(os.environ["COOKIE_SECRET"].strip()),
    }
    short = [
        f"{name} tiene que tener {minimum} caracteres o más. Generá uno con: {command}"
        for name, (minimum, command) in MIN_SECRETS.items()
        if lengths[name] < minimum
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
def invalid_request(_: Request, __: RequestValidationError):
    # sin el detalle: repetiría lo recibido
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


class LoginRequest(BaseModel):
    code: str


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/login", status_code=204)
def login(body: LoginRequest):
    if not auth.code_matches(body.code):
        raise ApiError(401, "bad_code", "Ese código no es correcto.")
    response = Response(status_code=204)
    auth.set_access_cookie(response)
    return response


@app.post("/api/logout", status_code=204, dependencies=[Depends(auth.require_access)])
def logout():
    response = Response(status_code=204)
    auth.clear_access_cookie(response)
    return response


@app.post("/api/sync")
def sync(body: Any = Body(), owner_id: str = Depends(auth.require_access)):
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
    with connect() as conn:
        return service.sync(conn, owner_id, request.cursor, request.changes, request.server_id)
