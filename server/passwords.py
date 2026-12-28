"""Usuarios y contraseñas: qué se acepta y cómo se guarda."""

import base64
import hashlib
import hmac
import re
import secrets
import unicodedata
from pathlib import Path

USERNAME = re.compile(r"[A-Za-z0-9._-]{3,30}")
MIN_LENGTH, MAX_LENGTH = 10, 128
# `scrypt`: los parámetros viajan con cada huella, así se pueden subir después.
LOG_N, R, P = 15, 8, 3
MAXMEM = 64 * 1024 * 1024  # el valor por defecto no alcanza
COMMON = frozenset((Path(__file__).with_name("common_passwords.txt")).read_text(encoding="utf-8").splitlines())


def username_key(text: str) -> str:
    return text.strip().casefold()


def username_problem(username: str) -> str | None:
    # sobre lo escrito y no sobre la clave: `casefold` convierte algunas letras raras en letras comunes
    if not USERNAME.fullmatch(username.strip()):
        return "El usuario tiene que tener de 3 a 30 caracteres: letras sin acento, números, punto, guion o guion bajo."
    return None


def _normalize(password: str) -> str:
    """Así un acento escrito en el iPhone y en la Mac es el mismo."""
    return unicodedata.normalize("NFKC", password)


def password_problem(password: str, username: str) -> str | None:
    password = _normalize(password)
    if len(password) < MIN_LENGTH:
        return f"La contraseña tiene que tener {MIN_LENGTH} caracteres o más."
    if len(password) > MAX_LENGTH:
        return f"La contraseña puede tener hasta {MAX_LENGTH} caracteres."
    if password.casefold() == username_key(username):
        return "La contraseña no puede ser igual al usuario."
    if password.casefold() in COMMON:
        return "Esa contraseña es muy común. Elegí otra."
    return None


def _scrypt(password: str, salt: bytes, log_n: int, r: int, p: int) -> bytes:
    # surrogatepass: JSON deja mandar un sustituto suelto, que no tiene que romper el servidor
    data = password.encode("utf-8", "surrogatepass")
    return hashlib.scrypt(data, salt=salt, n=2**log_n, r=r, p=p, maxmem=MAXMEM, dklen=32)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(_normalize(password), salt, LOG_N, R, P)
    return f"scrypt${LOG_N}${R}${P}${_b64(salt)}${_b64(digest)}"


# Para que un usuario que no existe tarde lo mismo que una contraseña equivocada.
NOBODY = f"scrypt${LOG_N}${R}${P}${_b64(bytes(16))}${_b64(bytes(32))}"


def verify_password(password: str, stored: str | None) -> bool:
    password = _normalize(password)
    if len(password) > MAX_LENGTH:  # nadie puede tener una así: no vale la pena calcular
        return False
    _, log_n, r, p, salt, digest = (stored or NOBODY).split("$")
    computed = _scrypt(password, base64.b64decode(salt), int(log_n), int(r), int(p))
    return hmac.compare_digest(computed, base64.b64decode(digest)) and stored is not None
