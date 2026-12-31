"""La nube en esta máquina, para probarla a mano: `npm run local-cloud` (con `-- --lan`, también desde la red local).

Compila la app, levanta un Postgres propio con los datos en `.local-cloud/`, migra, levanta la API y sirve la app en
el puerto 4300. Es otra dirección que la de desarrollo (`localhost:5173`): para el navegador es otro sitio, así que
los datos de ahí no se tocan. No lee `.env.local` ni usa ningún Postgres que ya esté corriendo (el suyo atiende solo
por un socket en una carpeta propia, sin puerto). Ctrl+C apaga todo.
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
ACCOUNTS = {"duenia": True, "ana": False}  # de prueba: solo abren los datos de `.local-cloud/`
PG_ENV = {**os.environ, "LC_ALL": "C"}  # sin esto Postgres no arranca en algunas Mac

stop = threading.Event()


class Problem(Exception):
    """Algo que impide arrancar y se explica en una línea."""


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
    """La dirección de esta máquina en la red local (la del Wi-Fi, si se puede saber)."""
    for interface in ("en0", "en1"):
        try:
            found = subprocess.run(["ipconfig", "getifaddr", interface], capture_output=True, text=True)
        except OSError:
            break
        if found.returncode == 0 and found.stdout.strip():
            return found.stdout.strip()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        try:
            probe.connect(("192.0.2.1", 9))  # no manda nada: solo elige por qué interfaz saldría
        except OSError:
            raise Problem("No encuentro la red local. Conectate al Wi-Fi o corré sin `--lan`.") from None
        return probe.getsockname()[0]


def cookie_secret() -> str:
    """Se guarda, así no hay que volver a poner la contraseña cada vez que se arranca."""
    path = FOLDER / "cookie-secret"
    if not path.exists():
        path.touch(mode=0o600)
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip()


def pg(tool: str, *args: str) -> subprocess.CompletedProcess:
    # en su propio grupo: un segundo Ctrl+C no corta el apagado
    return subprocess.run(
        [_pg_tool(tool), *args], env=PG_ENV, capture_output=True, text=True, start_new_session=True
    )


def start_postgres(data: Path, sockets: str) -> str:
    """Arranca el Postgres de `.local-cloud/` y devuelve la dirección de su base, ya migrada."""
    if not (data / "PG_VERSION").exists():
        done = pg("initdb", "-D", str(data), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C")
        if done.returncode != 0:
            raise Problem(f"No se pudo crear la base:\n{done.stderr}")
    if pg("pg_ctl", "-D", str(data), "status").returncode == 0:
        # quedó andando de una vez que se cortó mal (con el candado tomado, no hay otra corrida usándolo)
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
    """Las cuentas que hay: la carpeta puede venir de antes, con otra dueña."""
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
    # en su propio grupo: el Ctrl+C llega solo acá y el apagado lo ordena este script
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
    """Hasta que la app responda y llegue a la API a través de su proxy."""
    local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    # primero la API sola: preguntar por el proxy antes de que escuche llena la pantalla de errores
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

        sockets = tempfile.mkdtemp(prefix="gymcloud-", dir="/tmp")  # corta: la ruta de un socket tiene un máximo
        data = FOLDER / "pg"
        children: list[subprocess.Popen] = []
        try:
            database = start_postgres(data, sockets)
            create_accounts(database, ACCOUNTS)
            env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL_UNPOOLED", "ANTHROPIC_API_KEY")}
            env.update(
                DATABASE_URL=database,
                COOKIE_SECRET=cookie_secret(),
                COOKIE_SECURE="0",  # es http: con cookies Secure, Safari no la guardaría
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
