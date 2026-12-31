"""The cloud on this machine, to try it by hand: `npm run local-cloud` (with `-- --lan`, also from the local network).

Builds the app, starts its own Postgres with the data in `.local-cloud/`, migrates, starts the API and serves the app on
port 4300. It is a different address from the development one (`localhost:5173`): for the browser it is another site, so
the data there is not touched. It does not read `.env.local` nor use any Postgres that is already running (its own
listens only on a socket in its own folder, with no port). Ctrl+C shuts everything down.
"""

import fcntl
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import urllib.request
from pathlib import Path

import psycopg

from scripts.e2e_server import PASSWORD, create_accounts
from server.accounts import store
from server.db import connect
from server.migrate import migrate
from server.tests.conftest import _pg_tool

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / ".local-cloud"
APP_PORT = 4300
API_PORT = 8300
ACCOUNTS = {"duenia": True, "ana": False}  # for testing: they only open the data in `.local-cloud/`
PG_ENV = {**os.environ, "LC_ALL": "C"}  # without this Postgres does not start on some Macs

stop = threading.Event()


class Problem(Exception):
    """Something that prevents startup and is explained in one line."""


def check_port(port: int) -> None:
    for host in ("127.0.0.1", "::1"):
        try:
            socket.create_connection((host, port), timeout=1).close()
        except OSError:
            continue
        raise Problem(
            f"El puerto {port} está ocupado. ¿Quedó otro `npm run local-cloud` abierto? "
            f"Para ver quién lo usa: lsof -nP -iTCP:{port} -sTCP:LISTEN"
        )


def lan_address() -> str:
    """This machine's address on the local network (the Wi-Fi one, if it can be told)."""
    for interface in ("en0", "en1"):
        try:
            found = subprocess.run(["ipconfig", "getifaddr", interface], capture_output=True, text=True)
        except OSError:
            break
        if found.returncode == 0 and found.stdout.strip():
            return found.stdout.strip()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("192.0.2.1", 9))  # sends nothing: it only picks which interface it would go out through
        except OSError:
            raise Problem("No encuentro la red local. Conectate al Wi-Fi o corré sin `--lan`.") from None
        return probe.getsockname()[0]


def cookie_secret() -> str:
    """It is saved, so the password does not have to be entered again on every start."""
    path = FOLDER / "cookie-secret"
    if not path.exists():
        path.touch(mode=0o600)
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


def pg(tool: str, *args: str) -> subprocess.CompletedProcess:
    # in its own group: a second Ctrl+C does not cut off the shutdown
    return subprocess.run(
        [_pg_tool(tool), *args], env=PG_ENV, capture_output=True, text=True, start_new_session=True
    )


def start_postgres(data: Path, sockets: str) -> str:
    """Starts the Postgres in `.local-cloud/` and returns the address of its database, already migrated."""
    if not (data / "PG_VERSION").exists():
        done = pg("initdb", "-D", str(data), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C")
        if done.returncode != 0:
            raise Problem(f"No se pudo crear la base:\n{done.stderr}")
    if pg("pg_ctl", "-D", str(data), "status").returncode == 0:
        # left running after a run that did not shut down cleanly (since we hold the lock, no other run is using it)
        pg("pg_ctl", "-D", str(data), "-m", "fast", "-w", "stop")

    log = FOLDER / "postgres.log"
    options = f"-k {sockets} -c listen_addresses=''"
    if pg("pg_ctl", "-D", str(data), "-o", options, "-l", str(log), "-w", "start").returncode != 0:
        raise Problem(f"Postgres no arrancó. Mirá {log}")

    def url(name: str) -> str:
        return f"postgresql://postgres@/{name}?host={sockets}"

    with psycopg.connect(url("postgres"), autocommit=True) as conn:
        if not conn.execute("select 1 from pg_database where datname = 'cloud'").fetchone():
            conn.execute("create database cloud")
    migrate(url("cloud"))
    return url("cloud")


def how_to_enter(url: str) -> str:
    """The accounts that exist: the folder may be left over from before, with another owner."""
    with connect(url) as conn:
        accounts = store.all_accounts(conn)
    test, others = [], []
    for account in accounts:
        name = f"{account.username} (dueña)" if account.is_owner else account.username
        (test if account.username in ACCOUNTS else others).append(name)
    lines = [f"Para entrar:          {' o '.join(test)}, contraseña {PASSWORD} (si no la cambiaste)"]
    if others:
        lines.append(f"Otras cuentas:        {', '.join(others)}, con su propia contraseña")
    return "\n".join(lines)


def spawn(command: list[str], env: dict, **options) -> subprocess.Popen:
    # in its own group: Ctrl+C arrives only here and this script orders the shutdown
    return subprocess.Popen(command, cwd=ROOT, env=env, start_new_session=True, **options)


def shut_down(child: subprocess.Popen) -> None:
    if child.poll() is not None:
        return
    os.killpg(child.pid, signal.SIGTERM)
    try:
        child.wait(timeout=10)
    except subprocess.TimeoutExpired:
        os.killpg(child.pid, signal.SIGKILL)
        child.wait()


def wait_until_up(children: list[subprocess.Popen]) -> None:
    """Until the app answers and reaches the API through its proxy."""
    local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    # first the API alone: asking through the proxy before it listens fills the screen with errors
    pending = [f"http://127.0.0.1:{API_PORT}/api/health", f"http://localhost:{APP_PORT}/api/health"]
    for _ in range(150):
        if stop.is_set():
            return
        if any(child.poll() is not None for child in children):
            raise Problem("No pudo arrancar la app o la API (mirá el error de arriba).")
        try:
            local.open(pending[0], timeout=1).close()
            pending.pop(0)
            if not pending:
                return
        except OSError:
            stop.wait(0.2)
    raise Problem("La app no respondió a tiempo.")


def run(lan: bool) -> None:
    npm, node = shutil.which("npm"), shutil.which("node")
    if not npm or not node:
        raise Problem("No encuentro `npm` y `node`.")
    try:
        _pg_tool("initdb"), _pg_tool("pg_ctl")
    except RuntimeError:
        raise Problem("Falta Postgres. Instalalo con `brew install postgresql@15`.") from None

    FOLDER.mkdir(exist_ok=True)
    with open(FOLDER / "lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise Problem("Ya hay un `npm run local-cloud` andando. Cerralo con Ctrl+C.") from None
        check_port(APP_PORT)
        check_port(API_PORT)
        address = lan_address() if lan else None

        print("Compilando la app…", flush=True)
        built = subprocess.run([npm, "run", "build"], cwd=ROOT, capture_output=True, text=True)
        if stop.is_set():
            return
        if built.returncode != 0:
            raise Problem(f"La app no compiló:\n{built.stdout}{built.stderr}")

        sockets = tempfile.mkdtemp(prefix="gymcloud-", dir="/tmp")  # a short path: a socket path has a maximum length
        data = FOLDER / "pg"
        children: list[subprocess.Popen] = []
        try:
            database = start_postgres(data, sockets)
            create_accounts(database, ACCOUNTS)
            env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL_UNPOOLED", "ANTHROPIC_API_KEY")}
            env.update(
                DATABASE_URL=database,
                COOKIE_SECRET=cookie_secret(),
                COOKIE_SECURE="0",  # this is http: with Secure cookies, Safari would not store it
            )
            uvicorn = [sys.executable, "-m", "uvicorn", "server.app:app", "--host", "127.0.0.1"]
            children.append(spawn([*uvicorn, "--port", str(API_PORT), "--log-level", "warning"], env))
            preview = [node, "node_modules/vite/bin/vite.js", "preview", "--port", str(APP_PORT), "--strictPort"]
            if lan:
                preview += ["--host", "0.0.0.0"]
            app_env = {**os.environ, "API_TARGET": f"http://127.0.0.1:{API_PORT}"}
            children.append(spawn(preview, app_env, stdout=subprocess.DEVNULL))
            wait_until_up(children)
            if stop.is_set():
                return

            print(f"\nApp en esta máquina:  http://localhost:{APP_PORT}")
            if address:
                print(f"Desde el iPhone:      http://{address}:{APP_PORT}   (misma red Wi-Fi)")
            print(how_to_enter(database))
            print(f"Datos en:             {FOLDER}   (borrá la carpeta para empezar de cero)")
            print("\nCtrl+C para apagar.", flush=True)

            while not stop.wait(0.5):
                if any(child.poll() is not None for child in children):
                    raise Problem("Se cayó la app o la API (mirá el error de arriba).")
        finally:
            for child in reversed(children):
                shut_down(child)
            pg("pg_ctl", "-D", str(data), "-m", "fast", "-w", "stop")
            shutil.rmtree(sockets, ignore_errors=True)


def main(args: list[str]) -> None:
    if args not in ([], ["--lan"]):
        sys.exit("Uso: npm run local-cloud [-- --lan]")
    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, lambda *_: stop.set())
    try:
        run(lan=args == ["--lan"])
    except Problem as problem:
        sys.exit(str(problem))


if __name__ == "__main__":
    main(sys.argv[1:])
