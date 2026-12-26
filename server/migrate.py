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


def migrate(url: str) -> list[str]:
    """Aplica lo que falte, cada archivo en su transacción. Devuelve los nombres aplicados."""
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
                conn.execute(path.read_text(encoding="utf-8"))
                conn.execute("insert into schema_migrations (name) values (%s)", [path.name])
            applied.append(path.name)
    return applied


def main(args: list[str]) -> None:
    url = os.environ.get("DATABASE_URL_UNPOOLED") or os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("Falta DATABASE_URL_UNPOOLED o DATABASE_URL.")
    try:
        target = conninfo_to_dict(url)
    except psycopg.ProgrammingError:
        sys.exit("La dirección de la base está mal escrita.")

    # Se muestra a dónde va, sin la clave, para no migrar la base equivocada.
    print(f"Servidor: {target.get('host', '(local)')}\nBase: {target.get('dbname', '(la del usuario)')}", flush=True)
    if "--si" not in args:
        try:
            answer = input("¿Aplicar las migraciones acá? [s/N] ")
        except EOFError:
            answer = ""
        if answer.strip().lower() not in ("s", "si", "sí"):
            sys.exit("No se cambió nada.")

    applied = migrate(url)
    print(f"Aplicadas: {', '.join(applied)}" if applied else "No había nada para aplicar.")


if __name__ == "__main__":
    main(sys.argv[1:])
