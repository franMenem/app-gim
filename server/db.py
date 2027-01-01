"""Postgres connection: one per request."""

import os
from collections.abc import Iterator

import psycopg


def connect(url: str | None = None) -> psycopg.Connection:
    try:
        return psycopg.connect(
            url or os.environ["DATABASE_URL"],
            prepare_threshold=None,  # Neon's pooler works per transaction
            connect_timeout=10,
        )
    except psycopg.ProgrammingError:
        # the original message may repeat parts of the address, with its password
        raise RuntimeError("La dirección de la base está mal escrita") from None


def request_db() -> Iterator[psycopg.Connection]:
    """Dependency: the request's connection, shared between the access check and the route.

    With `autocommit`, each `transaction()` commits on exit. Without it, the first query would open a transaction
    that only commits on close, after having already answered "saved".
    """
    with connect() as conn:
        conn.autocommit = True
        yield conn
