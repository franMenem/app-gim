"""Acceso con un código personal: se ingresa una vez y queda una cookie firmada."""

import hmac
import os
import secrets
import sys

from fastapi import Request, Response
from itsdangerous import BadData, TimestampSigner

from server.errors import ApiError

OWNER_ID = "fran"
COOKIE_NAME = "gym"
COOKIE_PATH = "/api"
MAX_AGE = 400 * 24 * 60 * 60  # el máximo que aceptan los navegadores
# Sin I, L, O, 0 ni 1, que se confunden al copiar el código a mano.
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def normalize_code(code: str) -> str:
    return "".join(code.split()).replace("-", "").casefold()


def code_matches(code: str) -> bool:
    expected = normalize_code(os.environ["APP_ACCESS_CODE"])
    received = normalize_code(code)
    # en bytes: compare_digest no acepta texto con acentos
    return hmac.compare_digest(received.encode("utf-8", "replace"), expected.encode("utf-8"))


def _signer() -> TimestampSigner:
    return TimestampSigner(os.environ["COOKIE_SECRET"])


def _cookie_flags() -> dict:
    # Safari no acepta cookies Secure en http://localhost: COOKIE_SECURE=0 solo en local.
    return {"path": COOKIE_PATH, "httponly": True, "samesite": "strict", "secure": os.environ.get("COOKIE_SECURE") != "0"}


def set_access_cookie(response: Response) -> None:
    value = _signer().sign(OWNER_ID.encode()).decode()
    response.set_cookie(COOKIE_NAME, value, max_age=MAX_AGE, **_cookie_flags())


def clear_access_cookie(response: Response) -> None:
    response.delete_cookie(COOKIE_NAME, **_cookie_flags())


def require_access(request: Request, response: Response) -> str:
    """Dependencia de las rutas privadas: devuelve el dueño y renueva la cookie."""
    cookie = request.cookies.get(COOKIE_NAME)
    if cookie:
        try:
            owner = _signer().unsign(cookie, max_age=MAX_AGE).decode()
        except (BadData, UnicodeError):
            owner = None
        if owner == OWNER_ID:
            set_access_cookie(response)
            return owner
    raise ApiError(401, "no_access", "Este dispositivo no está conectado. Poné tu código.")


def new_code() -> str:
    groups = ("".join(secrets.choice(ALPHABET) for _ in range(4)) for _ in range(6))
    return "-".join(groups)


if __name__ == "__main__":
    if sys.argv[1:] != ["nuevo-codigo"]:
        sys.exit("Uso: python -m server.auth nuevo-codigo")
    print(new_code())
