"""Los comandos de cuentas (`python -m server.accounts`) y las cuentas de los scripts de prueba."""

import os
import re
import subprocess
import sys
from pathlib import Path

import psycopg
import pytest

from .conftest import PASSWORD

ROOT = Path(__file__).resolve().parents[2]
APP = "https://gym.test"
SECRET = "clave-secreta"


def run(url, *args, stdin=""):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DATABASE_URL")}
    return subprocess.run(
        [sys.executable, "-m", "server.accounts", *args], cwd=ROOT, env={**env, "DATABASE_URL": url},
        input=stdin, capture_output=True, text=True,
    )


def dbname(url):
    return url.split("?")[0].rsplit("/", 1)[1]


def query(url, sql):
    with psycopg.connect(url) as conn:
        return conn.execute(sql).fetchall()


def token_of(result):
    assert result.returncode == 0, result.stderr
    return re.search(rf"{APP}/cuenta/link#([\w-]+)$", result.stdout, re.MULTILINE).group(1)


def use(client, token, username=None, password=PASSWORD):
    return client.post("/api/links/use", json={"token": token, "username": username, "password": password})


def login(client, username, password=PASSWORD):
    return client.post("/api/login", json={"username": username, "password": password})


@pytest.mark.parametrize("app", [APP, f"{APP}/"])
def test_primera_cuenta_imprime_un_link_que_funciona(client, env, pg, app):
    env.setenv("DATABASE_URL", pg)
    result = run(pg, "primera-cuenta", "--app", app, "--si")
    assert dbname(pg) in result.stdout
    assert use(client, token_of(result), "duena").status_code == 204
    assert login(client, "duena").json()["account"]["isOwner"] is True


def test_primera_cuenta_anula_el_link_anterior(client, env, pg):
    env.setenv("DATABASE_URL", pg)
    first = token_of(run(pg, "primera-cuenta", "--app", APP, "--si"))
    second = token_of(run(pg, "primera-cuenta", "--app", APP, "--si"))
    assert use(client, first, "duena").status_code == 410
    assert use(client, second, "duena").status_code == 204


def test_primera_cuenta_falla_si_ya_hay_duenio(pg, make_account):
    make_account("duena", owner=True)
    result = run(pg, "primera-cuenta", "--app", APP, "--si")
    assert result.returncode != 0
    assert "Ya existe la cuenta dueña (duena)" in result.stderr
    assert "/cuenta/link" not in result.stdout
    assert query(pg, "select count(*) from account_links") == [(0,)]


def test_recuperar_imprime_un_link_para_elegir_otra_clave(client, pg, make_account):
    make_account("ana")
    result = run(pg, "recuperar", "ANA", "--app", f"{APP}/", "--si")
    assert use(client, token_of(result), password="otra clave bien larga").status_code == 204
    assert login(client, "ana", "otra clave bien larga").status_code == 200


def test_recuperar_anda_tambien_para_la_cuenta_duenia(client, pg, make_account):
    """Desde la app no se puede pedir: es la única forma."""
    make_account("duena", owner=True)
    result = run(pg, "recuperar", "duena", "--app", APP, "--si")
    assert use(client, token_of(result), password="otra clave bien larga").status_code == 204
    assert login(client, "duena", "otra clave bien larga").status_code == 200


@pytest.mark.parametrize("args", [["recuperar", "nadie", "--app", APP], ["borrar", "nadie"]])
def test_recuperar_un_usuario_que_no_existe_falla_con_mensaje(pg, args):
    result = run(pg, *args, "--si")
    assert result.returncode != 0
    assert result.stderr.strip() == "No existe el usuario nadie."


@pytest.mark.parametrize("args", [["primera-cuenta", "--app", APP], ["recuperar", "ana", "--app", APP]])
@pytest.mark.parametrize("answer", ["", "n\n"])
def test_sin_confirmar_no_se_crea_ningun_link(pg, make_account, args, answer):
    make_account("ana")
    result = run(pg, *args, stdin=answer)
    assert result.returncode != 0
    assert "No se cambió nada." in result.stderr
    assert dbname(pg) in result.stdout
    assert query(pg, "select count(*) from account_links") == [(0,)]


def add_routine(url, owner_id):
    with psycopg.connect(url) as conn:
        conn.execute(
            "insert into routines (owner_id, id, name, format_version, is_active, created_at, updated_at, rev) "
            "values (%s, 'r1', 'x', 1, true, now(), now(), nextval('sync_rev'))",
            [owner_id],
        )


def remaining(url):
    return (
        [name for (name,) in query(url, "select username from accounts order by 1")],
        query(url, "select count(*) from routines")[0][0],
    )


@pytest.mark.parametrize("answer", ["", "\n", "s\n", "si\n", "beto\n"])
def test_borrar_sin_escribir_el_usuario_no_borra_nada(pg, make_account, answer):
    add_routine(pg, make_account("ana").id)
    make_account("beto")
    result = run(pg, "borrar", "ana", stdin=answer)
    assert result.returncode != 0
    assert "No se cambió nada." in result.stderr
    assert remaining(pg) == (["ana", "beto"], 1)


@pytest.mark.parametrize("extra, answer", [([], "ana\n"), (["--si"], "")])
def test_borrar_muestra_la_base_y_el_usuario_y_borra_la_cuenta_con_sus_datos(pg, make_account, extra, answer):
    add_routine(pg, make_account("ana").id)
    make_account("beto")
    result = run(pg, "borrar", "Ana", *extra, stdin=answer)
    assert result.returncode == 0, result.stderr
    assert dbname(pg) in result.stdout
    assert "Usuario: ana" in result.stdout
    assert remaining(pg) == (["beto"], 0)


def test_ningun_comando_muestra_la_clave_de_la_base(pg, make_account):
    make_account("ana")
    url = pg.replace("postgres@", f"postgres:{SECRET}@")
    results = [
        run(url, "primera-cuenta", "--app", APP, "--si"),
        run(url, "recuperar", "ana", "--app", APP, "--si"),
        run(url, "borrar", "ana", stdin="no\n"),
        run(url, "borrar", "ana", "--si"),
        run(url, "recuperar", "ana", "--app", APP, "--si"),  # ya no existe
        run(url.replace(dbname(pg), "no_existe"), "borrar", "ana", "--si"),  # no conecta
        run(f"{url}&esto_no_vale=1", "borrar", "ana", "--si"),  # mal escrita
    ]
    assert [r.returncode == 0 for r in results] == [True, True, False, True, False, False, False]
    for result in results:
        assert SECRET not in result.stdout + result.stderr
    assert "mal escrita" in results[-1].stderr


def test_las_cuentas_de_prueba_se_crean_una_sola_vez(client, env, pg):
    from scripts.servidor_prueba import PASSWORD as TEST_PASSWORD
    from scripts.servidor_prueba import create_accounts

    env.setenv("DATABASE_URL", pg)
    for _ in range(2):
        create_accounts(pg, {"duenia": True, "ana": False, "beto": False})
    assert query(pg, "select username, is_owner from accounts order by 1") == [
        ("ana", False), ("beto", False), ("duenia", True),
    ]
    assert login(client, "duenia", TEST_PASSWORD).status_code == 200


def test_con_otra_cuenta_duenia_las_de_prueba_no_fallan(pg, make_account):
    """La carpeta de `npm run probar-nube` puede tener una dueña creada a mano."""
    from scripts.servidor_prueba import create_accounts

    make_account("otra", owner=True)
    create_accounts(pg, {"duenia": True, "ana": False})
    assert query(pg, "select username, is_owner from accounts order by 1") == [("ana", False), ("otra", True)]


@pytest.mark.parametrize("args", [["primera-cuenta", "--app", APP], ["recuperar", "ana", "--app", APP]])
def test_contestando_s_sin_si_se_crea_el_link(pg, make_account, args):
    make_account("ana")
    token_of(run(pg, *args, stdin="s\n"))
    assert query(pg, "select count(*) from account_links") == [(1,)]


def run_migrate(url):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DATABASE_URL")}
    return subprocess.run(
        [sys.executable, "-m", "server.migrate", "--si"], cwd=ROOT, env={**env, "DATABASE_URL": url},
        capture_output=True, text=True,
    )


def run_borrar(url):
    return run(url, "borrar", "ana", "--si")


@pytest.mark.parametrize("command", [run_borrar, run_migrate])
@pytest.mark.parametrize(
    "url",
    [
        "postgresql://a:cl/ave@h.example/db",  # la base sería `ave@h.example/db`
        "postgresql://a:cl@ave@h.example/db",  # el servidor sería `ave@h.example`
        "postgresql://a:cl@ave/otra@h.example/db",  # el servidor sería `ave`, parte de la clave
    ],
)
def test_una_clave_sin_codificar_no_se_muestra_ni_en_pedazos(command, url):
    result = command(url)
    assert result.returncode != 0
    assert result.stdout == ""
    assert result.stderr == "La dirección de la base está mal escrita: revisá los caracteres especiales de la clave.\n"


def assert_one_line_failure(result, message):
    assert result.returncode != 0
    assert result.stderr.startswith(message) and result.stderr.count("\n") == 1, result.stderr
    assert SECRET not in result.stdout + result.stderr


@pytest.mark.parametrize("command", [run_borrar, run_migrate])
def test_si_la_base_no_responde_el_mensaje_es_de_una_linea(command):
    result = command(f"postgresql://nadie:{SECRET}@127.0.0.1:1/ninguna")
    assert_one_line_failure(result, "No se pudo usar la base")


@pytest.mark.parametrize(
    "args", [["primera-cuenta", "--app", APP], ["recuperar", "ana", "--app", APP], ["borrar", "ana"]]
)
def test_con_una_base_sin_migrar_el_mensaje_es_de_una_linea(empty_pg, args):
    url = empty_pg.replace("postgres@", f"postgres:{SECRET}@")
    result = run(url, *args, "--si")
    assert_one_line_failure(result, "La base no está migrada")
    assert "`uv run --env-file .env.local python -m server.migrate`" in result.stderr


@pytest.mark.parametrize(
    "url",
    [
        f"postgresql://u:{SECRET}@db.example.com/gimnasio",
        f"postgresql://u:{SECRET}@localhost:5432/gimnasio",
        f"postgresql://u:{SECRET}@/gimnasio",  # sin servidor: lo decidiría el entorno
        f"postgresql://u:{SECRET}@/gimnasio?host=/tmp/x&hostaddr=192.0.2.1",
        f"postgresql://u:{SECRET}@/gimnasio?host=/tmp/x,db.example.com",
    ],
)
def test_las_cuentas_de_prueba_solo_se_crean_en_una_base_local(monkeypatch, url):
    from scripts import servidor_prueba

    monkeypatch.setattr(servidor_prueba, "connect", lambda *_: pytest.fail("abrió la base"))
    with pytest.raises(ValueError) as failure:
        servidor_prueba.create_accounts(url, {"duenia": True})
    assert SECRET not in str(failure.value)


def test_probar_nube_dice_las_cuentas_que_hay(pg):
    from scripts.probar_nube import ACCOUNTS, how_to_enter
    from scripts.servidor_prueba import create_accounts

    create_accounts(pg, ACCOUNTS)
    assert how_to_enter(pg) == "Para entrar:          duenia (dueña) o ana, contraseña prueba-local-1 (si no la cambiaste)"


def test_probar_nube_no_nombra_a_duenia_si_la_duenia_es_otra(pg, make_account):
    from scripts.probar_nube import ACCOUNTS, how_to_enter
    from scripts.servidor_prueba import create_accounts

    make_account("otra", owner=True)
    create_accounts(pg, ACCOUNTS)
    assert how_to_enter(pg) == (
        "Para entrar:          ana, contraseña prueba-local-1 (si no la cambiaste)\n"
        "Otras cuentas:        otra (dueña), con su propia contraseña"
    )
