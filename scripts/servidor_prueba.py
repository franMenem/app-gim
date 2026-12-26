"""La API para los recorridos del navegador: `uv run python -m scripts.servidor_prueba`.

Levanta un Postgres temporal (el mismo de las pruebas del servidor), lo migra y atiende en el puerto 8790 con un
código de prueba. Nunca lee `.env.local`. Se apaga con SIGTERM, con Ctrl+C o al cerrarse su entrada estándar
(así no queda colgado si muere quien lo lanzó), y al apagarse borra la base.
"""

import os
import signal
import threading

import psycopg
import uvicorn

from server.migrate import migrate
from server.tests.conftest import temporary_postgres

PORT = 8790
ACCESS_CODE = "PRUEBA-E2E"


def main() -> None:
    server = uvicorn.Server(uvicorn.Config("server.app:app", host="127.0.0.1", port=PORT, log_level="warning"))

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
        os.environ.update(
            DATABASE_URL=url("recorrido"),
            APP_ACCESS_CODE=ACCESS_CODE,
            COOKIE_SECRET="secreto-de-prueba-para-firmar",
            COOKIE_SECURE="0",  # sin esto WebKit no guarda la cookie en http://localhost
        )
        server.run()


if __name__ == "__main__":
    main()
