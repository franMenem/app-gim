"""Shared fixtures. The tests never use real secrets or a Postgres of the user's."""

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

# Test values: none of this is of any use outside the tests.
PASSWORD = "una clave de prueba"
COOKIE_SECRET = "secreto-de-prueba-para-firmar"
ENV = {
    "DATABASE_URL": "postgresql://nadie@localhost:1/ninguna",
    "COOKIE_SECRET": COOKIE_SECRET,
    "COOKIE_SECURE": "0",
}


# `scrypt` at its real cost takes about 0.2 s, nearly every test with an account computes it twice (creating it and
# signing in) and it was 40 % of the suite. Here it is made cheaper; the production cost is tested in
# `test_passwords.py`, marked `scrypt_real`. The commands the tests launch in another process use the real one.
TEST_LOG_N = 4


@pytest.fixture(autouse=True)
def cheap_scrypt(request, monkeypatch):
    if request.node.get_closest_marker("scrypt_real"):
        return
    from server import passwords

    cheap = passwords.NOBODY.replace(f"${passwords.LOG_N}$", f"${TEST_LOG_N}$", 1)
    monkeypatch.setattr(passwords, "LOG_N", TEST_LOG_N)
    monkeypatch.setattr(passwords, "NOBODY", cheap)  # signing in with a username that does not exist costs the same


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
    """A local server acting as Vercel Queues. It records each request: (path, headers, body, method)."""
    from vercel.oidc.token import _clear_cached_oidc_token

    class Broker:
        status = 201  # what it answers on publish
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
    _clear_cached_oidc_token()  # the library keeps it for the whole process
    yield state
    _clear_cached_oidc_token()
    server.shutdown()
    server.server_close()


# --- temporary Postgres --------------------------------------------------------------------------

HOMEBREW_PG = Path("/opt/homebrew/opt/postgresql@15/bin")


def _pg_tool(name: str) -> str:
    homebrew = HOMEBREW_PG / name
    found = str(homebrew) if homebrew.exists() else shutil.which(name)
    if not found:
        raise RuntimeError(
            f"The tests need Postgres and `{name}` is neither in {HOMEBREW_PG} nor on the PATH. "
            "Install it with `brew install postgresql@15`."
        )
    return found


@contextlib.contextmanager
def temporary_postgres():
    """A Postgres of its own in a temporary folder, socket only. Yields `dbname -> url`.

    It does not touch any Postgres that is already running. It is shut down and deleted on exit, even if something
    fails.
    """
    initdb, pg_ctl = _pg_tool("initdb"), _pg_tool("pg_ctl")
    folder = Path(tempfile.mkdtemp(prefix="gympg-"))
    if len(str(folder)) > 70:  # the socket path has a maximum of about 100 characters
        folder.rmdir()
        folder = Path(tempfile.mkdtemp(prefix="gympg-", dir="/tmp"))
    data = folder / "data"
    env = {**os.environ, "LC_ALL": "C"}  # without this Postgres does not start on some Macs

    def run(*command: str):
        result = subprocess.run(command, env=env, capture_output=True, text=True)
        if result.returncode != 0:
            log = folder / "log"
            detail = log.read_text() if log.exists() else ""
            raise RuntimeError(f"{Path(command[0]).name} failed:\n{result.stdout}{result.stderr}{detail}")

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
    """The server for the whole run, with an already migrated database that serves as a template."""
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
    """Address of a new, migrated database."""
    return _new_database(postgres, "molde")


@pytest.fixture
def empty_pg(postgres) -> str:
    """Address of a new, empty database."""
    return _new_database(postgres, "template0")


@pytest.fixture
def make_account(env, pg):
    """Creates an account in the test database, which becomes the server's one."""
    from server.accounts import store
    from server.db import connect

    env.setenv("DATABASE_URL", pg)

    def make(username: str = "ana", password: str = PASSWORD, owner: bool = False):
        with connect(pg) as conn:
            return store.create(conn, username, password, owner=owner)

    return make


def enter(test_client, account, password: str = PASSWORD):
    """Signs in and leaves the client always sending `X-Account`."""
    response = test_client.post("/api/login", json={"username": account.username, "password": password})
    assert response.status_code == 200, response.text
    test_client.headers["X-Account"] = account.id
    test_client.account = account
    return test_client


def forbid_database(monkeypatch) -> list:
    """From here on, opening the database fails and is recorded."""
    from server import db

    opened = []

    def refuse(*args):
        opened.append(args)
        raise RuntimeError("the database was opened")

    monkeypatch.setattr(db, "connect", refuse)
    return opened


def while_queued(url: str, owner_id: str, call, meanwhile=None):
    """Holds the owner's lock, launches `call` in a thread and, with `call` already waiting for it, runs `meanwhile`.

    Returns what `call` returns once the lock is released.
    """
    with ThreadPoolExecutor(1) as pool:
        with psycopg.connect(url) as conn:  # on exit it commits and releases the lock
            conn.execute("select pg_advisory_xact_lock(hashtext(%s))", [owner_id])
            future = pool.submit(call)
            queued = "select count(*) from pg_locks where locktype = 'advisory' and not granted"
            deadline = time.monotonic() + 10
            while conn.execute(queued).fetchone()[0] == 0:
                assert not future.done(), f"did not wait for the lock: {future.result()}"
                assert time.monotonic() < deadline, "never got to request the lock"
                time.sleep(0.01)
            if meanwhile:
                meanwhile(conn)
        return future.result(timeout=10)


@pytest.fixture
def api(client, make_account):
    """The HTTP client already signed in to an account, against a new database."""
    return enter(client, make_account())


@pytest.fixture
def api_for(client, make_account):
    """Another client, with its own cookies, signed in to a new account."""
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
    """`service.sync` with one connection per call, to choose the owner."""
    from server.db import connect
    from server.sync.service import sync

    def call(owner_id: str, cursor: int = 0, changes: list | None = None):
        with connect(pg) as conn:
            return sync(conn, owner_id, cursor, changes or [])

    return call
