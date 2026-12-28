"""Límite de intentos de ingreso, por usuario y por dirección de red."""

import hashlib
import hmac
import os

import psycopg
from fastapi import Request

from server import passwords
from server.errors import ApiError

WINDOW = "15 minutes"
MAX_PER_USERNAME = 10
MAX_PER_IP = 30


def client_ip(request: Request) -> str:
    # En Vercel la conexión es siempre la de su proxy; el último valor del encabezado lo pone él.
    if "VERCEL" in os.environ:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else ""


def _ip_hash(ip: str) -> str:
    return hmac.new(os.environ["COOKIE_SECRET"].encode(), ip.encode(), hashlib.sha256).hexdigest()


def _key(username: str) -> str:
    """Un usuario que no cumple el formato se anota vacío: cuenta para la dirección y no rompe el índice."""
    return "" if passwords.username_problem(username) else passwords.username_key(username)


def begin_attempt(conn: psycopg.Connection, username: str, ip: str) -> int:
    """Anota el intento antes de comprobar la contraseña, así muchos a la vez no esquivan el límite.

    Uno rechazado no se anota: la espera no se alarga.
    """
    key, ip_hash = _key(username), _ip_hash(ip)
    # (espacio del candado, columna, valor, máximo)
    checks = [(1, "username_key", key, MAX_PER_USERNAME)] if key else []
    checks.append((2, "ip_hash", ip_hash, MAX_PER_IP))
    with conn.transaction():
        # primero todos los candados (usuario y después dirección, siempre así) y recién ahí se cuenta
        for space, _, value, _ in checks:
            conn.execute("select pg_advisory_xact_lock(%s, hashtext(%s))", [space, value])
        for _, column, value, maximum in checks:
            query = f"select count(*) from login_attempts where {column} = %s and at > now() - %s::interval"
            if conn.execute(query, [value, WINDOW]).fetchone()[0] >= maximum:
                raise ApiError(429, "too_many", "Demasiados intentos. Probá de nuevo en 15 minutos.")
        (attempt_id,) = conn.execute(
            "insert into login_attempts (username_key, ip_hash) values (%s, %s) returning id", [key, ip_hash]
        ).fetchone()
        conn.execute("delete from login_attempts where at < now() - interval '1 day'")
    return attempt_id


def attempt_ok(conn: psycopg.Connection, attempt_id: int, username: str) -> None:
    """La contraseña era buena: se borran este intento y los fallos anteriores de ese usuario."""
    conn.execute("delete from login_attempts where username_key = %s and id <= %s", [_key(username), attempt_id])


def clear_failures(conn: psycopg.Connection, username: str) -> None:
    """Con una contraseña nueva, los fallos anteriores ya no frenan a esa persona."""
    conn.execute("delete from login_attempts where username_key = %s", [_key(username)])
