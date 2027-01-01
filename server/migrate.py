"""Runs the migrations in db/migrations in order: `python -m server.migrate`.

Locally: `uv run --env-file .env.local python -m server.migrate`.
"""

import os
import sys
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict

from server.db import connect

MIGRATIONS = Path(__file__).resolve().parents[1] / "db" / "migrations"
# Without `psycopg`'s text: it may repeat parts of the address.
UNREACHABLE = "No se pudo usar la base: revisá que esté andando y que la dirección sea la correcta."
# How long each migration waits for a table the app is using. While it waits, new requests queue up behind it.
LOCK_TIMEOUT = "5s"
BUSY = "La base está ocupada: la migración que esperaba no se aplicó. Volvé a correr el comando en un rato."


def migrate(url: str) -> list[str]:
    """Applies what is missing, each file in its own transaction. Returns the names applied.

    If one cannot get a table within `LOCK_TIMEOUT`, it is rolled back whole and `LockNotAvailable` propagates; the
    earlier ones remain.
    """
    applied = []
    with connect(url) as conn:
        conn.autocommit = True  # so each `transaction()` commits its own
        conn.execute(
            "create table if not exists schema_migrations "
            "(name text primary key, applied_at timestamptz not null default now())"
        )
        done = {name for (name,) in conn.execute("select name from schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute("select set_config('lock_timeout', %s, true)", [LOCK_TIMEOUT])  # only in this transaction
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("insert into schema_migrations (name) values (%s)", [path.name])
            applied.append(path.name)
    return applied


def database_url() -> str:
    """The commands' database: the unpooled address and, if it is missing, the regular one."""
    url = os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("Falta DATABASE_URL_UNPOOLED o DATABASE_URL.")
    return url


def show_target(url: str) -> None:
    """Where the command goes, without the password, so as not to touch the wrong database."""
    try:
        target = conninfo_to_dict(url)
    except psycopg.ProgrammingError:
        sys.exit("La dirección de la base está mal escrita.")
    host, dbname = target.get("host", "(local)"), target.get("dbname", "(la del usuario)")
    # With an unencoded `@` or `/` in the password, a piece of it lands in the host or in the database name.
    # A host starting with `/` is a socket's folder.
    if "@" in host + dbname or "/" in dbname or ("/" in host and not host.startswith("/")):
        sys.exit("La dirección de la base está mal escrita: revisá los caracteres especiales de la clave.")
    print(f"Servidor: {host}\nBase: {dbname}", flush=True)


def ask(prompt: str) -> str:
    """Whatever is answered; with no input, nothing."""
    try:
        return input(prompt).strip()
    except EOFError:
        return ""


def confirm(question: str, yes: bool) -> None:
    """If `--yes` was not given, asks. Without a yes, stops here."""
    if not yes and ask(f"{question} [s/N] ").lower() not in ("s", "si", "sí"):
        sys.exit("No se cambió nada.")


def confirm_target(url: str, question: str, yes: bool) -> None:
    show_target(url)
    confirm(question, yes)


def main(args: list[str]) -> None:
    url = database_url()
    confirm_target(url, "¿Aplicar las migraciones acá?", "--yes" in args)
    try:
        applied = migrate(url)
    except psycopg.errors.LockNotAvailable:  # it is an `OperationalError`: it is caught first
        sys.exit(BUSY)
    except psycopg.OperationalError:
        sys.exit(UNREACHABLE)
    print(f"Aplicadas: {', '.join(applied)}" if applied else "No había nada para aplicar.")


if __name__ == "__main__":
    main(sys.argv[1:])
