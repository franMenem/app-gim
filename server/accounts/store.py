"""Las cuentas en la base."""

import uuid
from dataclasses import dataclass

import psycopg

from server import passwords
from server.errors import ApiError

COLUMNS = "id, username, password_hash, is_owner, session_version, disabled_at is not null"


@dataclass(frozen=True)
class Account:
    id: str
    username: str
    password_hash: str
    is_owner: bool
    session_version: int
    disabled: bool


def create(conn: psycopg.Connection, username: str, password: str, *, owner: bool = False) -> Account:
    """Quien llama ya revisó el usuario y la contraseña (`username_problem` y `password_problem`)."""
    hashed = passwords.hash_password(password)
    try:
        with conn.transaction():
            row = conn.execute(
                "insert into accounts (id, username, username_key, password_hash, is_owner) "
                f"values (%s, %s, %s, %s, %s) returning {COLUMNS}",
                [str(uuid.uuid4()), username.strip(), passwords.username_key(username), hashed, owner],
            ).fetchone()
    except psycopg.errors.UniqueViolation as error:
        if error.diag.constraint_name != "accounts_username_key_key":
            raise
        raise ApiError(409, "username_taken", "Ese usuario ya existe. Elegí otro.") from None
    return Account(*row)


def by_username(conn: psycopg.Connection, username: str) -> Account | None:
    if passwords.username_problem(username):  # ni se consulta: puede traer un carácter nulo
        return None
    query = f"select {COLUMNS} from accounts where username_key = %s"
    row = conn.execute(query, [passwords.username_key(username)]).fetchone()
    return Account(*row) if row else None


def by_id(conn: psycopg.Connection, account_id: str) -> Account | None:
    row = conn.execute(f"select {COLUMNS} from accounts where id = %s", [account_id]).fetchone()
    return Account(*row) if row else None
