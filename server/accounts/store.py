"""The accounts in the database."""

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
    """The caller has already checked the username and password (`username_problem` and `password_problem`)."""
    return insert(conn, username, passwords.hash_password(password), owner=owner)


def insert(conn: psycopg.Connection, username: str, hashed: str, *, owner: bool = False) -> Account:
    """Like `create`, with the hash already computed: `scrypt` is slow, so it stays out of the caller's transaction."""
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
    if passwords.username_problem(username):  # not even queried: it may carry a null character
        return None
    query = f"select {COLUMNS} from accounts where username_key = %s"
    row = conn.execute(query, [passwords.username_key(username)]).fetchone()
    return Account(*row) if row else None


def by_id(conn: psycopg.Connection, account_id: str) -> Account | None:
    if "\x00" in account_id:  # not even queried: Postgres does not accept it and the request would give a 500
        return None
    row = conn.execute(f"select {COLUMNS} from accounts where id = %s", [account_id]).fetchone()
    return Account(*row) if row else None


def existing(conn: psycopg.Connection, account_id: str) -> Account:
    account = by_id(conn, account_id)
    if account is None:
        raise ApiError(404, "not_found", "Esa cuenta no existe.")
    return account


def all_accounts(conn: psycopg.Connection) -> list[Account]:
    """The owner first and the rest by name."""
    rows = conn.execute(f"select {COLUMNS} from accounts order by is_owner desc, username_key")
    return [Account(*row) for row in rows]


def lock(conn: psycopg.Connection, account_id: str) -> None:
    """The lock on an account's data, until the open transaction ends.

    Sync, password change and deletion share it.
    """
    conn.execute("select pg_advisory_xact_lock(hashtext(%s))", [account_id])


def set_password_hash(conn: psycopg.Connection, account_id: str, hashed: str) -> Account:
    """Changes the password and closes all sessions. The caller has checked the password (`password_problem`)."""
    with conn.transaction():
        lock(conn, account_id)  # waits for the sync in progress, which would otherwise restore the old cookie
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
    """The account and all its server data, with no way back. Its links go with it."""
    with conn.transaction():
        lock(conn, account_id)
        for table in TABLES.values():
            conn.execute(f"delete from {table.sql_name} where owner_id = %s", [account_id])
        # the AI spend stays, without saying whose it was: the monthly cap keeps counting it
        conn.execute("update ai_usage set owner_id = null where owner_id = %s", [account_id])
        conn.execute("delete from accounts where id = %s", [account_id])
