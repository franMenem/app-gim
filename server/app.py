"""La API: rutas y manejo de errores."""

import os

from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException

from server import auth
from server.errors import ApiError

REQUIRED_ENV = ("DATABASE_URL", "APP_ACCESS_CODE", "COOKIE_SECRET")


def check_env() -> None:
    """Sin los secretos el servidor no arranca. El mensaje nombra la variable, nunca su valor."""
    missing = [name for name in REQUIRED_ENV if not os.environ.get(name, "").strip()]
    if "APP_ACCESS_CODE" not in missing and not auth.normalize_code(os.environ["APP_ACCESS_CODE"]):
        missing.append("APP_ACCESS_CODE")
    if missing:
        raise RuntimeError(f"Faltan variables de entorno: {', '.join(missing)}")


check_env()

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


def error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"code": code, "message": message}, status_code=status)


@app.exception_handler(ApiError)
def api_error(_: Request, exc: ApiError):
    return error(exc.status, exc.code, exc.message)


@app.exception_handler(RequestValidationError)
def invalid_request(_: Request, __: RequestValidationError):
    # sin el detalle: repetiría lo recibido
    return error(422, "invalid_request", "El pedido no tiene la forma esperada.")


@app.exception_handler(HTTPException)
def http_error(_: Request, exc: HTTPException):
    if exc.status_code == 404:
        return error(404, "not_found", "Esa ruta no existe.")
    if exc.status_code == 405:
        return error(405, "method_not_allowed", "Esa ruta no acepta ese método.")
    return error(exc.status_code, "invalid_request", "El pedido no tiene la forma esperada.")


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
