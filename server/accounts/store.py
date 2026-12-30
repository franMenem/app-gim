"""Las cuentas en la base."""

import uuid
from dataclasses import dataclass

import psycopg

from server import passwords
from server.errors import ApiError
from server.sync.tables import TABLES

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
    return insert(conn, username, passwords.hash_password(password), owner=owner)


def insert(conn: psycopg.Connection, username: str, hashed: str, *, owner: bool = False) -> Account:
    """Como `create`, con la huella ya calculada: `scrypt` tarda y así queda fuera de la transacción de quien llama."""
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
    if "\x00" in account_id:  # ni se consulta: Postgres no lo acepta y el pedido daría 500
        return None
    row = conn.execute(f"select {COLUMNS} from accounts where id = %s", [account_id]).fetchone()
    return Account(*row) if row else None


def existing(conn: psycopg.Connection, account_id: str) -> Account:
    account = by_id(conn, account_id)
    if account is None:
        raise ApiError(404, "not_found", "Esa cuenta no existe.")
    return account


def all_accounts(conn: psycopg.Connection) -> list[Account]:
    """La dueña primero y el resto por nombre."""
    rows = conn.execute(f"select {COLUMNS} from accounts order by is_owner desc, username_key")
    return [Account(*row) for row in rows]


def lock(conn: psycopg.Connection, account_id: str) -> None:
    """El candado de los datos de una cuenta, hasta que termine la transacción abierta.

    Lo comparten la sincronización, el cambio de contraseña y el borrado.
    """
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", [account_id])


def set_password_hash(conn: psycopg.Connection, account_id: str, hashed: str) -> Account:
    """Cambia la contraseña y cierra todas las sesiones. Quien llama ya revisó la contraseña (`password_problem`)."""
    with conn.transaction():
        lock(conn, account_id)  # espera a la sincronización en curso, que si no repondría la cookie vieja
        row = conn.execute(
            "update accounts set password_hash = %s, session_version = session_version + 1 "
            f"where id = %s returning {COLUMNS}",
            [hashed, account_id],
        ).fetchone()
    return Account(*row)


def set_access(conn: psycopg.Connection, account_id: str, enabled: bool) -> None:
    conn.execute(
        "update accounts set disabled_at = case when %s then null else coalesce(disabled_at, now()) end where id = %s",
        [enabled, account_id],
    )


def delete(conn: psycopg.Connection, account_id: str) -> None:
    """La cuenta y todos sus datos del servidor, sin vuelta atrás. Sus links se van con ella."""
    with conn.transaction():
        lock(conn, account_id)
        for table in TABLES.values():
            conn.execute(f"delete from {table.sql_name} where owner_id = %s", [account_id])
        # el gasto de IA queda, sin decir de quién era: el tope del mes lo sigue contando
        conn.execute("update ai_usage set owner_id = null where owner_id = %s", [account_id])
        conn.execute("delete from accounts where id = %s", [account_id])
