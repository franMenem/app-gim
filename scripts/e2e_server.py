"""The API for the browser e2e tests: `uv run python -m scripts.e2e_server`.

Starts a temporary Postgres (the same one the server tests use), migrates it, creates the test accounts and serves on
the port in `PORT` (8790 if missing). It never reads `.env.local`. It shuts down on SIGTERM, on Ctrl+C or when its
standard input closes (so it is not left hanging if whoever launched it dies), and deletes the database on shutdown.
With `URL_FILE`, it writes the temporary database's address there, so an e2e test can check what was saved.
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
PASSWORD = "prueba-local-1"  # for testing only: it only opens local databases
ACCOUNTS = {"duenia": True, "ana": False, "beto": False}  # username: whether it is the owner account


def create_accounts(url: str, accounts: dict[str, bool]) -> None:
    """Creates the missing ones. If there is already another owner account, the test one is not created.

    Its password is public: only on a local database, reached through a socket.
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

    # uvicorn repeats the signal when it finishes: with this handler set, shutdown goes on and deletes the database
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, stop)

    def watch_parent():
        # straight on the descriptor: `sys.stdin` with a thread reading it makes Python's shutdown fail
        while os.read(0, 1024):
            pass
        stop()

    threading.Thread(target=watch_parent, daemon=True).start()

    with temporary_postgres() as url:
        with psycopg.connect(url("postgres"), autocommit=True) as conn:
            conn.execute("create database e2e")
        migrate(url("e2e"))
        create_accounts(url("e2e"), ACCOUNTS)
        if target := os.environ.get("URL_FILE"):
            Path(target).write_text(url("e2e"))
        os.environ.update(
            DATABASE_URL=url("e2e"),
            COOKIE_SECRET="secreto-de-prueba-para-firmar",
            COOKIE_SECURE="0",  # without this WebKit does not store the cookie on http://localhost
        )
        server.run()


if __name__ == "__main__":
    main()
