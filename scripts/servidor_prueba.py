"""La API para los recorridos del navegador: `uv run python -m scripts.servidor_prueba`.

Levanta un Postgres temporal (el mismo de las pruebas del servidor), lo migra, crea las cuentas de prueba y atiende en
el puerto de `PORT` (8790 si falta). Nunca lee `.env.local`. Se apaga con SIGTERM, con Ctrl+C o al cerrarse su entrada
estándar (así no queda colgado si muere quien lo lanzó), y al apagarse borra la base. Con `URL_FILE`, deja ahí la
dirección de la base temporal, para que un recorrido pueda mirar qué quedó guardado.
"""

import os
import signal
import threading
from pathlib import Path

import psycopg
import uvicorn
from psycopg.conninfo import conninfo_to_dict

from server.accounts import store
from server.db import connect
from server.migrate import migrate
from server.tests.conftest import temporary_postgres

PORT = 8790
PASSWORD = "prueba-local-1"  # de prueba: solo abre bases locales
ACCOUNTS = {"duenia": True, "ana": False, "beto": False}  # usuario: si es la cuenta dueña


def create_accounts(url: str, accounts: dict[str, bool]) -> None:
    """Crea las que falten. Si ya hay otra cuenta dueña, la de prueba no se crea.

    Su contraseña es pública: solo en una base local, a la que se llega por un socket.
    """
    target = conninfo_to_dict(url)
    host = target.get("host", "")
    if not host.startswith("/") or "," in host or "hostaddr" in target:
        raise ValueError("Las cuentas de prueba solo se crean en una base local, por socket.")
    with connect(url) as conn:
        for username, owner in accounts.items():
            if store.by_username(conn, username):
                continue
            if owner and any(account.is_owner for account in store.all_accounts(conn)):
                continue
            store.create(conn, username, PASSWORD, owner=owner)


def main() -> None:
    port = int(os.environ.get("PORT") or PORT)
    server = uvicorn.Server(uvicorn.Config("server.app:app", host="127.0.0.1", port=port, log_level="warning"))

    def stop(*_):
        server.should_exit = True

    # uvicorn repite la señal al terminar: con este manejador puesto, el apagado sigue y borra la base
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, stop)

    def watch_parent():
        # directo sobre el descriptor: `sys.stdin` con un hilo leyendo hace fallar el cierre de Python
        while os.read(0, 1024):
            pass
        stop()

    threading.Thread(target=watch_parent, daemon=True).start()

    with temporary_postgres() as url:
        with psycopg.connect(url("postgres"), autocommit=True) as conn:
            conn.execute("create database recorrido")
        migrate(url("recorrido"))
        create_accounts(url("recorrido"), ACCOUNTS)
        if target := os.environ.get("URL_FILE"):
            Path(target).write_text(url("recorrido"))
        os.environ.update(
            DATABASE_URL=url("recorrido"),
            COOKIE_SECRET="secreto-de-prueba-para-firmar",
            COOKIE_SECURE="0",  # sin esto WebKit no guarda la cookie en http://localhost
        )
        server.run()


if __name__ == "__main__":
    main()
