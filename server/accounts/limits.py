"""Sign-in attempt limit, per username and per network address."""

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
    # On Vercel the connection is always its proxy's; the proxy sets the header's last value.
    if "VERCEL" in os.environ:
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
        if forwarded:
            return forwarded
    return request.client.host if request.client else ""


def _ip_hash(ip: str) -> str:
    return hmac.new(os.environ["COOKIE_SECRET"].encode(), ip.encode(), hashlib.sha256).hexdigest()


def _key(username: str) -> str:
    """A username that breaks the format is recorded as empty: it counts for the address and does not break the index.
    """
    return "" if passwords.username_problem(username) else passwords.username_key(username)


def begin_attempt(conn: psycopg.Connection, username: str, ip: str) -> int:
    """Records the attempt before checking the password, so many at once do not get around the limit.

    A rejected one is not recorded: the wait does not get longer.
    """
    key, ip_hash = _key(username), _ip_hash(ip)
    # (lock space, column, value, maximum)
    checks = [(1, "username_key", key, MAX_PER_USERNAME)] if key else []
    checks.append((2, "ip_hash", ip_hash, MAX_PER_IP))
    with conn.transaction():
        # first all the locks (username and then address, always in that order) and only then is anything counted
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
    """The password was right: this attempt and that username's earlier failures are deleted."""
    conn.execute("delete from login_attempts where username_key = %s and id <= %s", [_key(username), attempt_id])


def clear_failures(conn: psycopg.Connection, username: str) -> None:
    """With a new password, earlier failures no longer hold that person back."""
    conn.execute("delete from login_attempts where username_key = %s", [_key(username)])
