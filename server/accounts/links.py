"""Links de un solo uso: crear la cuenta dueña, invitar y elegir una contraseña nueva.

El token viaja en claro una sola vez, al crear el link: la base guarda su huella.
"""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

import psycopg

from server import passwords
from server.accounts import limits, store
from server.errors import ApiError

LIFETIMES = {"invite": timedelta(days=7), "owner": timedelta(hours=24), "reset": timedelta(hours=24)}
# Un link de la dueña deja de servir apenas existe la dueña.
USABLE = (
    "l.token_hash = %s and l.used_at is null and l.expires_at > now() "
    "and (l.kind <> 'owner' or not exists (select 1 from accounts where is_owner))"
)


@dataclass(frozen=True)
class Link:
    kind: str
    username: str | None  # solo en `reset`


def _hash(token: str) -> str:
    # surrogatepass: un token inventado puede traer cualquier cosa y no tiene que romper el servidor
    return hashlib.sha256(token.encode("utf-8", "surrogatepass")).hexdigest()


def gone() -> ApiError:
    return ApiError(410, "link_gone", "Este link ya no sirve. Pedí uno nuevo.")


def create_link(conn: psycopg.Connection, kind: str, account_id: str | None = None) -> tuple[str, datetime]:
    """Devuelve el token y su vencimiento. Un `owner` o un `reset` nuevo anula el anterior."""
    token = secrets.token_urlsafe(32)
    with conn.transaction():
        if kind == "reset":
            # el candado primero: de dos pedidos a la vez queda un solo link, y no se cruza con el borrado
            store.lock(conn, account_id)
            store.existing(conn, account_id)  # pudo borrarse mientras se esperaba
        if kind != "invite":
            conn.execute(
                "delete from account_links where kind = %s and account_id is not distinct from %s", [kind, account_id]
            )
        (expires_at,) = conn.execute(
            "insert into account_links (token_hash, kind, account_id, expires_at) "
            "values (%s, %s, %s, now() + %s) returning expires_at",
            [_hash(token), kind, account_id, LIFETIMES[kind]],
        ).fetchone()
    return token, expires_at


def _find(conn: psycopg.Connection, token: str) -> tuple[Link, str | None] | None:
    """El link que todavía sirve y, en `reset`, su cuenta."""
    row = conn.execute(
        "select l.kind, a.username, l.account_id from account_links l "
        f"left join accounts a on a.id = l.account_id where {USABLE}",
        [_hash(token)],
    ).fetchone()
    return (Link(row[0], row[1]), row[2]) if row else None


def check_link(conn: psycopg.Connection, token: str) -> Link | None:
    found = _find(conn, token)
    return found[0] if found else None


def use_link(conn: psycopg.Connection, token: str, username: str | None, password: str) -> None:
    """Crea la cuenta o cambia su contraseña, y gasta el link. Si algo falla, el link sigue sirviendo."""
    found = _find(conn, token)
    if found is None:
        raise gone()
    link, account_id = found
    # en `reset` el usuario es el de la cuenta: lo que se mande no cuenta
    name = link.username if link.kind == "reset" else username or ""
    problem = passwords.username_problem(name) or passwords.password_problem(password, name)
    if problem:
        raise ApiError(422, "weak", problem)
    hashed = passwords.hash_password(password)  # tarda: va antes de la transacción
    try:
        with conn.transaction():
            if account_id:
                store.lock(conn, account_id)  # antes que la fila del link, en el mismo orden que el borrado
            # gastarlo primero: de dos usos a la vez, el segundo espera la fila y ya no lo encuentra
            spent = conn.execute(
                f"update account_links l set used_at = now() where {USABLE} returning 1", [_hash(token)]
            ).fetchone()
            if spent is None:
                raise gone()
            if link.kind == "reset":
                store.set_password_hash(conn, account_id, hashed)
                limits.clear_failures(conn, name)
            else:
                store.insert(conn, name, hashed, owner=link.kind == "owner")
    except psycopg.errors.UniqueViolation as error:
        if error.diag.constraint_name != "accounts_one_owner":
            raise
        raise gone() from None  # otro link de dueña ganó mientras tanto


def cancel_resets(conn: psycopg.Connection, account_id: str) -> None:
    """Los links de contraseña sin usar de una cuenta."""
    conn.execute("delete from account_links where kind = 'reset' and account_id = %s and used_at is null", [account_id])


def cancel_invites(conn: psycopg.Connection) -> None:
    conn.execute("delete from account_links where kind = 'invite' and used_at is null")


def pending_invites(conn: psycopg.Connection) -> int:
    query = "select count(*) from account_links where kind = 'invite' and used_at is null and expires_at > now()"
    return conn.execute(query).fetchone()[0]
