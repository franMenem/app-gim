"""Single-use links: create the owner account, invite and choose a new password.

The token travels in the clear only once, when the link is created: the database stores its hash.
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
# An owner link stops working as soon as the owner exists.
USABLE = (
    "l.token_hash = %s and l.used_at is null and l.expires_at > now() "
    "and (l.kind <> 'owner' or not exists (select 1 from accounts where is_owner))"
)


@dataclass(frozen=True)
class Link:
    kind: str
    username: str | None  # only for `reset`


def _hash(token: str) -> str:
    # surrogatepass: a made-up token can carry anything and must not break the server
    return hashlib.sha256(token.encode("utf-8", "surrogatepass")).hexdigest()


def gone() -> ApiError:
    return ApiError(410, "link_gone", "Este link ya no sirve. Pedí uno nuevo.")


def create_link(conn: psycopg.Connection, kind: str, account_id: str | None = None) -> tuple[str, datetime]:
    """Returns the token and its expiry. A new `owner` or `reset` voids the previous one."""
    token = secrets.token_urlsafe(32)
    with conn.transaction():
        if kind == "reset":
            # the lock first: of two requests at once only one link remains, and it does not race with account deletion
            store.lock(conn, account_id)
            store.existing(conn, account_id)  # it may have been deleted while waiting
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
    """The link that still works and, for `reset`, its account."""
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
    """Creates the account or changes its password, and spends the link. If something fails, the link still works."""
    found = _find(conn, token)
    if found is None:
        raise gone()
    link, account_id = found
    # for `reset` the username is the account's: whatever is sent does not count
    name = link.username if link.kind == "reset" else username or ""
    problem = passwords.username_problem(name) or passwords.password_problem(password, name)
    if problem:
        raise ApiError(422, "weak", problem)
    hashed = passwords.hash_password(password)  # slow: it goes before the transaction
    try:
        with conn.transaction():
            if account_id:
                store.lock(conn, account_id)  # before the link's row, in the same order as account deletion
            # spend it first: of two uses at once, the second waits for the row and no longer finds it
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
        raise gone() from None  # another owner link won in the meantime


def cancel_resets(conn: psycopg.Connection, account_id: str) -> None:
    """An account's unused password links."""
    conn.execute("delete from account_links where kind = 'reset' and account_id = %s and used_at is null", [account_id])


def cancel_invites(conn: psycopg.Connection) -> None:
    conn.execute("delete from account_links where kind = 'invite' and used_at is null")


def pending_invites(conn: psycopg.Connection) -> int:
    query = "select count(*) from account_links where kind = 'invite' and used_at is null and expires_at > now()"
    return conn.execute(query).fetchone()[0]
