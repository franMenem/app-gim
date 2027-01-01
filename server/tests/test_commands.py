"""The account commands (`python -m server.accounts`) and the test scripts' accounts."""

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
def test_first_account_prints_a_working_link(client, env, pg, app):
    env.setenv("DATABASE_URL", pg)
    result = run(pg, "first-account", "--app", app, "--yes")
    assert dbname(pg) in result.stdout
    assert use(client, token_of(result), "duena").status_code == 204
    assert login(client, "duena").json()["account"]["isOwner"] is True


def test_first_account_cancels_the_previous_link(client, env, pg):
    env.setenv("DATABASE_URL", pg)
    first = token_of(run(pg, "first-account", "--app", APP, "--yes"))
    second = token_of(run(pg, "first-account", "--app", APP, "--yes"))
    assert use(client, first, "duena").status_code == 410
    assert use(client, second, "duena").status_code == 204


def test_first_account_fails_if_there_is_already_an_owner(pg, make_account):
    make_account("duena", owner=True)
    result = run(pg, "first-account", "--app", APP, "--yes")
    assert result.returncode != 0
    assert "Ya existe la cuenta dueña (duena)" in result.stderr
    assert "/cuenta/link" not in result.stdout
    assert query(pg, "select count(*) from account_links") == [(0,)]


def test_reset_link_prints_a_link_to_choose_another_password(client, pg, make_account):
    make_account("ana")
    result = run(pg, "reset-link", "ANA", "--app", f"{APP}/", "--yes")
    assert use(client, token_of(result), password="otra clave bien larga").status_code == 204
    assert login(client, "ana", "otra clave bien larga").status_code == 200


def test_reset_link_also_works_for_the_owner_account(client, pg, make_account):
    """It cannot be requested from the app: this is the only way."""
    make_account("duena", owner=True)
    result = run(pg, "reset-link", "duena", "--app", APP, "--yes")
    assert use(client, token_of(result), password="otra clave bien larga").status_code == 204
    assert login(client, "duena", "otra clave bien larga").status_code == 200


@pytest.mark.parametrize("args", [["reset-link", "nadie", "--app", APP], ["delete", "nadie"]])
def test_command_on_an_unknown_user_fails_with_a_message(pg, args):
    result = run(pg, *args, "--yes")
    assert result.returncode != 0
    assert result.stderr.strip() == "No existe el usuario nadie."


@pytest.mark.parametrize("args", [["first-account", "--app", APP], ["reset-link", "ana", "--app", APP]])
@pytest.mark.parametrize("answer", ["", "n\n"])
def test_without_confirming_no_link_is_created(pg, make_account, args, answer):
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
def test_delete_without_typing_the_username_deletes_nothing(pg, make_account, answer):
    add_routine(pg, make_account("ana").id)
    make_account("beto")
    result = run(pg, "delete", "ana", stdin=answer)
    assert result.returncode != 0
    assert "No se cambió nada." in result.stderr
    assert remaining(pg) == (["ana", "beto"], 1)


@pytest.mark.parametrize("extra, answer", [([], "ana\n"), (["--yes"], "")])
def test_delete_shows_database_and_user_and_deletes_the_account_with_its_data(pg, make_account, extra, answer):
    add_routine(pg, make_account("ana").id)
    make_account("beto")
    result = run(pg, "delete", "Ana", *extra, stdin=answer)
    assert result.returncode == 0, result.stderr
    assert dbname(pg) in result.stdout
    assert "Usuario: ana" in result.stdout
    assert remaining(pg) == (["beto"], 0)


def test_no_command_shows_the_database_password(pg, make_account):
    make_account("ana")
    url = pg.replace("postgres@", f"postgres:{SECRET}@")
    results = [
        run(url, "first-account", "--app", APP, "--yes"),
        run(url, "reset-link", "ana", "--app", APP, "--yes"),
        run(url, "delete", "ana", stdin="no\n"),
        run(url, "delete", "ana", "--yes"),
        run(url, "reset-link", "ana", "--app", APP, "--yes"),  # it no longer exists
        run(url.replace(dbname(pg), "no_existe"), "delete", "ana", "--yes"),  # does not connect
        run(f"{url}&esto_no_vale=1", "delete", "ana", "--yes"),  # malformed
    ]
    assert [r.returncode == 0 for r in results] == [True, True, False, True, False, False, False]
    for result in results:
        assert SECRET not in result.stdout + result.stderr
    assert "mal escrita" in results[-1].stderr


def test_test_accounts_are_created_only_once(client, env, pg):
    from scripts.e2e_server import PASSWORD as TEST_PASSWORD
    from scripts.e2e_server import create_accounts

    env.setenv("DATABASE_URL", pg)
    for _ in range(2):
        create_accounts(pg, {"duenia": True, "ana": False, "beto": False})
    assert query(pg, "select username, is_owner from accounts order by 1") == [
        ("ana", False), ("beto", False), ("duenia", True),
    ]
    assert login(client, "duenia", TEST_PASSWORD).status_code == 200


def test_with_another_owner_account_the_test_accounts_do_not_fail(pg, make_account):
    """The `npm run local-cloud` folder may have an owner created by hand."""
    from scripts.e2e_server import create_accounts

    make_account("otra", owner=True)
    create_accounts(pg, {"duenia": True, "ana": False})
    assert query(pg, "select username, is_owner from accounts order by 1") == [("ana", False), ("otra", True)]


@pytest.mark.parametrize("args", [["first-account", "--app", APP], ["reset-link", "ana", "--app", APP]])
def test_answering_s_without_yes_creates_the_link(pg, make_account, args):
    make_account("ana")
    token_of(run(pg, *args, stdin="s\n"))
    assert query(pg, "select count(*) from account_links") == [(1,)]


def run_migrate(url):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DATABASE_URL")}
    return subprocess.run(
        [sys.executable, "-m", "server.migrate", "--yes"], cwd=ROOT, env={**env, "DATABASE_URL": url},
        capture_output=True, text=True,
    )


def run_delete(url):
    return run(url, "delete", "ana", "--yes")


@pytest.mark.parametrize("command", [run_delete, run_migrate])
@pytest.mark.parametrize(
    "url",
    [
        "postgresql://a:cl/ave@h.example/db",  # the database would be `ave@h.example/db`
        "postgresql://a:cl@ave@h.example/db",  # the host would be `ave@h.example`
        "postgresql://a:cl@ave/otra@h.example/db",  # the host would be `ave`, part of the password
    ],
)
def test_unencoded_password_is_not_shown_even_in_pieces(command, url):
    result = command(url)
    assert result.returncode != 0
    assert result.stdout == ""
    assert result.stderr == "La dirección de la base está mal escrita: revisá los caracteres especiales de la clave.\n"


def assert_one_line_failure(result, message):
    assert result.returncode != 0
    assert result.stderr.startswith(message) and result.stderr.count("\n") == 1, result.stderr
    assert SECRET not in result.stdout + result.stderr


@pytest.mark.parametrize("command", [run_delete, run_migrate])
def test_if_the_database_does_not_answer_the_message_is_one_line(command):
    result = command(f"postgresql://nadie:{SECRET}@127.0.0.1:1/ninguna")
    assert_one_line_failure(result, "No se pudo usar la base")


@pytest.mark.parametrize(
    "args", [["first-account", "--app", APP], ["reset-link", "ana", "--app", APP], ["delete", "ana"]]
)
def test_with_an_unmigrated_database_the_message_is_one_line(empty_pg, args):
    url = empty_pg.replace("postgres@", f"postgres:{SECRET}@")
    result = run(url, *args, "--yes")
    assert_one_line_failure(result, "La base no está migrada")
    assert "`uv run --env-file .env.local python -m server.migrate`" in result.stderr


@pytest.mark.parametrize(
    "url",
    [
        f"postgresql://u:{SECRET}@db.example.com/gimnasio",
        f"postgresql://u:{SECRET}@localhost:5432/gimnasio",
        f"postgresql://u:{SECRET}@/gimnasio",  # no host: the environment would decide it
        f"postgresql://u:{SECRET}@/gimnasio?host=/tmp/x&hostaddr=192.0.2.1",
        f"postgresql://u:{SECRET}@/gimnasio?host=/tmp/x,db.example.com",
    ],
)
def test_test_accounts_are_only_created_in_a_local_database(monkeypatch, url):
    from scripts import e2e_server

    monkeypatch.setattr(e2e_server, "connect", lambda *_: pytest.fail("opened the database"))
    with pytest.raises(ValueError) as failure:
        e2e_server.create_accounts(url, {"duenia": True})
    assert SECRET not in str(failure.value)


def test_local_cloud_lists_the_existing_accounts(pg):
    from scripts.local_cloud import ACCOUNTS, how_to_enter
    from scripts.e2e_server import create_accounts

    create_accounts(pg, ACCOUNTS)
    assert how_to_enter(pg) == "Para entrar:          duenia (dueña) o ana, contraseña prueba-local-1 (si no la cambiaste)"


def test_local_cloud_does_not_name_duenia_if_the_owner_is_someone_else(pg, make_account):
    from scripts.local_cloud import ACCOUNTS, how_to_enter
    from scripts.e2e_server import create_accounts

    make_account("otra", owner=True)
    create_accounts(pg, ACCOUNTS)
    assert how_to_enter(pg) == (
        "Para entrar:          ana, contraseña prueba-local-1 (si no la cambiaste)\n"
        "Otras cuentas:        otra (dueña), con su propia contraseña"
    )
