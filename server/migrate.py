"""Corre las migraciones de db/migrations en orden: `python -m server.migrate`.

En local: `uv run --env-file .env.local python -m server.migrate`.
"""

import os
import sys
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict

from server.db import connect

MIGRATIONS = Path(__file__).resolve().parents[1] / "db" / "migrations"
# Sin el texto de `psycopg`: puede repetir partes de la dirección.
UNREACHABLE = "No se pudo usar la base: revisá que esté andando y que la dirección sea la correcta."
# Cuánto espera cada migración una tabla que la app está usando. Mientras espera, los pedidos nuevos hacen cola detrás.
LOCK_TIMEOUT = "5s"
BUSY = "La base está ocupada: la migración que esperaba no se aplicó. Volvé a correr el comando en un rato."


def migrate(url: str) -> list[str]:
    """Aplica lo que falte, cada archivo en su transacción. Devuelve los nombres aplicados.

    Si una no consigue una tabla en `LOCK_TIMEOUT`, se deshace entera y sube `LockNotAvailable`; las anteriores quedan.
    """
    applied = []
    with connect(url) as conn:
        conn.autocommit = True  # así cada `transaction()` confirma la suya
        conn.execute(
            "create table if not exists schema_migrations "
            "(name text primary key, applied_at timestamptz not null default now())"
        )
        done = {name for (name,) in conn.execute("select name from schema_migrations")}
        for path in sorted(MIGRATIONS.glob("*.sql")):
            if path.name in done:
                continue
            with conn.transaction():
                conn.execute("select set_config('lock_timeout', %s, true)", [LOCK_TIMEOUT])  # solo en esta transacción
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("insert into schema_migrations (name) values (%s)", [path.name])
            applied.append(path.name)
    return applied


def database_url() -> str:
    """La base de los comandos: la dirección sin pool y, si falta, la común."""
    url = os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("Falta DATABASE_URL_UNPOOLED o DATABASE_URL.")
    return url


def show_target(url: str) -> None:
    """A dónde va el comando, sin la clave, para no tocar la base equivocada."""
    try:
        target = conninfo_to_dict(url)
    except psycopg.ProgrammingError:
        sys.exit("La dirección de la base está mal escrita.")
    host, dbname = target.get("host", "(local)"), target.get("dbname", "(la del usuario)")
    # Con `@` o `/` sin codificar en la clave, un pedazo de ella cae en el servidor o en la base.
    # Un servidor que empieza con `/` es la carpeta de un socket.
    if "@" in host + dbname or "/" in dbname or ("/" in host and not host.startswith("/")):
        sys.exit("La dirección de la base está mal escrita: revisá los caracteres especiales de la clave.")
    print(f"Servidor: {host}\nBase: {dbname}", flush=True)


def ask(prompt: str) -> str:
    """Lo que se conteste; sin entrada, nada."""
    try:
        return input(prompt).strip()
    except EOFError:
        return ""


def confirm(question: str, yes: bool) -> None:
    """Si no vino `--yes`, pregunta. Sin un sí, corta acá."""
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
    except psycopg.errors.LockNotAvailable:  # es un `OperationalError`: va antes
        sys.exit(BUSY)
    except psycopg.OperationalError:
        sys.exit(UNREACHABLE)
    print(f"Aplicadas: {', '.join(applied)}" if applied else "No había nada para aplicar.")


if __name__ == "__main__":
    main(sys.argv[1:])
