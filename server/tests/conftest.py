"""Fixtures compartidas. Las pruebas nunca usan secretos reales ni un Postgres del usuario."""

import contextlib
import itertools
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import psycopg
import pytest

# Valores de prueba: nada de esto sirve fuera de las pruebas.
PASSWORD = "una clave de prueba"
COOKIE_SECRET = "secreto-de-prueba-para-firmar"
ENV = {
    "DATABASE_URL": "postgresql://nadie@localhost:1/ninguna",
    "COOKIE_SECRET": COOKIE_SECRET,
    "COOKIE_SECURE": "0",
}


# `scrypt` al costo real tarda unos 0,2 s, casi cada prueba con cuenta lo calcula dos veces (crearla y entrar) y era
# el 40 % de la suite. Acá se abarata; el costo de producción se prueba en `test_passwords.py`, marcado `scrypt_real`.
# Los comandos que las pruebas lanzan en otro proceso usan el real.
LOG_N_DE_PRUEBA = 4


@pytest.fixture(autouse=True)
def scrypt_barato(request, monkeypatch):
    if request.node.get_closest_marker("scrypt_real"):
        return
    from server import passwords

    cheap = passwords.NOBODY.replace(f"${passwords.LOG_N}$", f"${LOG_N_DE_PRUEBA}$", 1)
    monkeypatch.setattr(passwords, "LOG_N", LOG_N_DE_PRUEBA)
    monkeypatch.setattr(passwords, "NOBODY", cheap)  # entrar con un usuario que no existe cuesta lo mismo


@pytest.fixture
def env(monkeypatch):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("VAPID_PRIVATE_KEY", raising=False)
    return monkeypatch


@pytest.fixture
def client(env):
    from fastapi.testclient import TestClient

    from server.app import app

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def broker(env):
    """Un servidor local que hace de Vercel Queues. Anota cada pedido: (ruta, encabezados, cuerpo, método)."""
    from vercel.oidc.token import _clear_cached_oidc_token

    class Broker:
        status = 201  # lo que contesta al publicar
        requests: list = []

        def calls(self, method: str) -> list:
            return [request for request in self.requests if request[3] == method]

    state = Broker()

    class Handler(BaseHTTPRequestHandler):
        def handle_any(self):
            body = self.rfile.read(int(self.headers.get("content-length") or 0))
            headers = {k.lower(): v for k, v in self.headers.items()}
            state.requests.append((self.path, headers, json.loads(body) if body else None, self.command))
            answer = json.dumps({"messageId": "m1"}).encode()
            self.send_response(state.status if self.command == "POST" else 200)
            self.send_header("content-length", str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)

        do_POST = do_PATCH = do_DELETE = handle_any

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env.setenv("VERCEL_QUEUE_BASE_URL", f"http://127.0.0.1:{server.server_port}")
    env.setenv("VERCEL_QUEUE_TOKEN", "token-de-prueba")
    env.setenv("VERCEL_REGION", "gru1")
    env.setenv("VERCEL_DEPLOYMENT_ID", "dpl_prueba")
    env.delenv("VERCEL_OIDC_TOKEN", raising=False)
    env.delenv("VERCEL_OIDC_TOKEN_FILE", raising=False)
    _clear_cached_oidc_token()  # la librería lo guarda para todo el proceso
    yield state
    _clear_cached_oidc_token()
    server.shutdown()
    server.server_close()


# --- Postgres temporal ---------------------------------------------------------------------------

HOMEBREW_PG = Path("/opt/homebrew/opt/postgresql@15/bin")


def _pg_tool(name: str) -> str:
    homebrew = HOMEBREW_PG / name
    found = str(homebrew) if homebrew.exists() else shutil.which(name)
    if not found:
        raise RuntimeError(
            f"Las pruebas necesitan Postgres y no encuentro `{name}` en {HOMEBREW_PG} ni en el PATH. "
            "Instalalo con `brew install postgresql@15`."
        )
    return found


@contextlib.contextmanager
def temporary_postgres():
    """Un Postgres propio en una carpeta temporal, solo por socket. Entrega `dbname -> url`.

    No toca ningún Postgres que ya esté corriendo. Se apaga y se borra al salir, también si algo falla.
    """
    initdb, pg_ctl = _pg_tool("initdb"), _pg_tool("pg_ctl")
    folder = Path(tempfile.mkdtemp(prefix="gympg-"))
    if len(str(folder)) > 70:  # la ruta del socket tiene un máximo cercano a 100 caracteres
        folder.rmdir()
        folder = Path(tempfile.mkdtemp(prefix="gympg-", dir="/tmp"))
    data = folder / "data"
    env = {**os.environ, "LC_ALL": "C"}  # sin esto Postgres no arranca en algunas Mac

    def run(*command: str):
        result = subprocess.run(command, env=env, capture_output=True, text=True)
        if result.returncode != 0:
            log = folder / "log"
            detail = log.read_text() if log.exists() else ""
            raise RuntimeError(f"Falló {Path(command[0]).name}:\n{result.stdout}{result.stderr}{detail}")

    try:
        run(initdb, "-D", str(data), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C", "--no-sync")
        options = f"-k {folder} -c listen_addresses='' -c fsync=off"
        run(pg_ctl, "-D", str(data), "-o", options, "-l", str(folder / "log"), "-w", "start")
        try:
            yield lambda dbname: f"postgresql://postgres@/{dbname}?host={folder}"
        finally:
            run(pg_ctl, "-D", str(data), "-m", "immediate", "-w", "stop")
    finally:
        shutil.rmtree(folder, ignore_errors=True)


@pytest.fixture(scope="session")
def postgres():
    """El servidor de toda la corrida, con una base ya migrada que sirve de molde."""
    from server.migrate import migrate

    with temporary_postgres() as url:
        with psycopg.connect(url("postgres"), autocommit=True) as conn:
            conn.execute("create database molde")
        migrate(url("molde"))
        yield url


_databases = itertools.count()


def _new_database(url, template: str) -> str:
    name = f"prueba_{next(_databases)}"
    with psycopg.connect(url("postgres"), autocommit=True) as conn:
        conn.execute(f"create database {name} template {template}")
    return url(name)


@pytest.fixture
def pg(postgres) -> str:
    """Dirección de una base nueva y migrada."""
    return _new_database(postgres, "molde")


@pytest.fixture
def empty_pg(postgres) -> str:
    """Dirección de una base nueva y vacía."""
    return _new_database(postgres, "template0")


@pytest.fixture
def make_account(env, pg):
    """Crea una cuenta en la base de la prueba, que pasa a ser la del servidor."""
    from server.accounts import store
    from server.db import connect

    env.setenv("DATABASE_URL", pg)

    def make(username: str = "ana", password: str = PASSWORD, owner: bool = False):
        with connect(pg) as conn:
            return store.create(conn, username, password, owner=owner)

    return make


def enter(test_client, account, password: str = PASSWORD):
    """Entra y deja el cliente mandando `X-Account` siempre."""
    response = test_client.post("/api/login", json={"username": account.username, "password": password})
    assert response.status_code == 200, response.text
    test_client.headers["X-Account"] = account.id
    test_client.account = account
    return test_client


def forbid_database(monkeypatch) -> list:
    """Desde acá, abrir la base falla y queda anotado."""
    from server import db

    opened = []

    def refuse(*args):
        opened.append(args)
        raise RuntimeError("se abrió la base")

    monkeypatch.setattr(db, "connect", refuse)
    return opened


def while_queued(url: str, owner_id: str, call, meanwhile=None):
    """Retiene el candado del dueño, lanza `call` en otro hilo y, con `call` ya esperándolo, corre `meanwhile`.

    Devuelve lo que devuelva `call` una vez soltado el candado.
    """
    with ThreadPoolExecutor(1) as pool:
        with psycopg.connect(url) as conn:  # al salir confirma y suelta el candado
            conn.execute("select pg_advisory_xact_lock(hashtext(%s))", [owner_id])
            future = pool.submit(call)
            queued = "select count(*) from pg_locks where locktype = 'advisory' and not granted"
            deadline = time.monotonic() + 10
            while conn.execute(queued).fetchone()[0] == 0:
                assert not future.done(), f"no esperó el candado: {future.result()}"
                assert time.monotonic() < deadline, "nunca llegó a pedir el candado"
                time.sleep(0.01)
            if meanwhile:
                meanwhile(conn)
        return future.result(timeout=10)


@pytest.fixture
def api(client, make_account):
    """El cliente HTTP ya adentro de una cuenta, contra una base nueva."""
    return enter(client, make_account())


@pytest.fixture
def api_for(client, make_account):
    """Otro cliente, con sus propias cookies, adentro de una cuenta nueva."""
    from fastapi.testclient import TestClient

    from server.app import app

    opened = []

    def make(username: str):
        opened.append(TestClient(app))
        return enter(opened[-1], make_account(username))

    yield make
    for test_client in opened:
        test_client.close()


@pytest.fixture
def service(pg):
    """`service.sync` con una conexión por llamada, para elegir el dueño."""
    from server.db import connect
    from server.sync.service import sync

    def call(owner_id: str, cursor: int = 0, changes: list | None = None):
        with connect(pg) as conn:
            return sync(conn, owner_id, cursor, changes or [])

    return call
