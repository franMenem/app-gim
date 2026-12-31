import os
import re
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

import psycopg
import pytest
from fastapi import Depends
from itsdangerous import TimestampSigner

from server import passwords
from .conftest import COOKIE_SECRET, ENV, PASSWORD, forbid_database, while_queued
from .rows import put, routine

ROOT = Path(__file__).resolve().parents[2]
MAX_AGE = 34_560_000  # 400 days


@pytest.fixture(autouse=True)
def protected_routes(env):
    """Routes that only exist in the tests, to exercise `require_account` and `require_owner`."""
    from server.app import app
    from server.auth import require_account, require_owner

    if not any(getattr(route, "path", "") == "/api/protected" for route in app.routes):

        @app.get("/api/protected")
        def protected(account=Depends(require_account)):
            return {"id": account.id}

        @app.get("/api/solo-duena")
        def owner_route(account=Depends(require_owner)):
            return {"id": account.id}


@pytest.fixture
def ana(make_account):
    return make_account()


def login(client, username="ana", password=PASSWORD):
    return client.post("/api/login", json={"username": username, "password": password})


def signed(monkeypatch, value, secret=COOKIE_SECRET, age=3600):
    """A cookie signed `age` seconds ago."""
    then = int(time.time()) - age
    with monkeypatch.context() as patch:
        patch.setattr(TimestampSigner, "get_timestamp", lambda self: then)
        return TimestampSigner(secret).sign(value.encode()).decode()


def get(client, cookie, account_id):
    client.cookies.clear()
    return client.get("/api/protected", headers={"cookie": f"gym={cookie}", "X-Account": account_id})


def run_sql(url, query, params=()):
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(query, params)


def everything(url):
    with psycopg.connect(url) as conn:
        return {
            table: conn.execute(f"select * from {table} order by 1, 2").fetchall()
            for table in [
                "accounts", "routines", "sessions", "set_logs", "exercise_maxes", "reminders", "reminder_logs",
                "food_entries", "custom_foods", "calorie_goals", "exercise_aliases",
                "water_logs", "water_goals", "reminder_plans", "stock_events",
                "injuries", "body_weights", "bodyweight_exercises",
                "diet_days", "diet_notes", "food_marks", "runs", "lab_reports",
            ]
        }


def assert_no_access(response):
    assert (response.status_code, response.json()["code"]) == (401, "no_access")
    assert response.json()["message"] == "Poné tu contraseña para seguir sincronizando."
    assert "set-cookie" not in response.headers


def test_health_no_pide_nada(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_entrar_devuelve_la_cuenta_y_deja_la_cookie(client, env, ana):
    env.delenv("COOKIE_SECURE")
    response = login(client)
    assert response.status_code == 200
    assert response.json() == {"account": {"id": ana.id, "username": "ana", "isOwner": False}}
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("gym=")
    parts = [part.strip().lower() for part in cookie.split(";")]
    assert {"httponly", "samesite=strict", "path=/api", f"max-age={MAX_AGE}", "secure"} <= set(parts)


def test_con_COOKIE_SECURE_0_la_cookie_sirve_en_http_local(client, ana):
    assert "secure" not in login(client).headers["set-cookie"].lower()
    assert client.get("/api/protected", headers={"X-Account": ana.id}).json() == {"id": ana.id}


@pytest.mark.parametrize("typed", ["Ana", " ana ", "ANA"])
def test_el_usuario_ignora_mayusculas_y_espacios_de_los_bordes(client, ana, typed):
    response = login(client, typed)
    assert response.status_code == 200
    assert response.json()["account"]["id"] == ana.id


def test_usuario_inexistente_y_clave_mala_responden_igual(client, ana, monkeypatch):
    from server import passwords

    original, checked = passwords.verify_password, []
    monkeypatch.setattr(passwords, "verify_password", lambda *args: checked.append(args[1]) or original(*args))
    wrong = login(client, password="otra clave distinta")
    unknown = login(client, "nadie", "otra clave distinta")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"code": "bad_credentials", "message": "Usuario o contraseña incorrectos."}
    assert "set-cookie" not in wrong.headers and "set-cookie" not in unknown.headers
    assert checked == [ana.password_hash, None]


@pytest.mark.parametrize("username", ["", "x" * 200, "ana\x00", "señora"])
def test_un_usuario_imposible_da_401_y_cuenta_para_la_direccion(client, ana, pg, username):
    response = login(client, username)
    assert (response.status_code, response.json()["code"]) == (401, "bad_credentials")
    with psycopg.connect(pg) as conn:
        assert conn.execute("select username_key, length(ip_hash) from login_attempts").fetchall() == [("", 64)]


def test_un_sustituto_suelto_en_la_clave_no_rompe_el_servidor(client, ana):
    raw = '{"username":"ana","password":"clave rara \\ud800"}'
    response = client.post("/api/login", content=raw, headers={"content-type": "application/json"})
    assert (response.status_code, response.json()["code"]) == (401, "bad_credentials")


def test_clave_de_mas_de_128_caracteres_401_sin_calcular_scrypt(client, ana, monkeypatch):
    from server import passwords

    monkeypatch.setattr(passwords.hashlib, "scrypt", lambda *a, **k: pytest.fail("se calculó scrypt"))
    for username in ["ana", "nadie"]:
        response = login(client, username, "x" * 129)
        assert (response.status_code, response.json()["code"]) == (401, "bad_credentials")


def test_suspendida_con_clave_correcta_403_y_con_incorrecta_401(client, ana, pg):
    run_sql(pg, "update accounts set disabled_at = now()")
    right = login(client)
    assert right.status_code == 403
    assert right.json() == {"code": "disabled", "message": "Esta cuenta está suspendida. Hablá con quien te invitó."}
    assert "set-cookie" not in right.headers
    wrong = login(client, password="otra clave distinta")
    assert (wrong.status_code, wrong.json()["code"]) == (401, "bad_credentials")


def test_pedido_de_login_mal_formado_422_sin_repetir_lo_recibido(client, ana):
    response = client.post("/api/login", json={"username": "ana", "password": 12345678})
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_request"
    assert "12345678" not in response.text


def test_sin_cookie_o_sin_X_Account_401(client, ana):
    assert_no_access(client.get("/api/protected"))
    assert_no_access(client.get("/api/protected", headers={"X-Account": ana.id}))
    login(client)
    assert_no_access(client.get("/api/protected"))
    assert_no_access(client.post("/api/logout"))


def test_X_Account_de_otra_cuenta_401_sin_tocar_la_cookie_ni_los_datos(api, make_account, pg):
    other = make_account("beto")
    before = everything(pg)
    body = {"schema": 1, "cursor": 0, "changes": [put("routines", routine())]}
    for claimed in [other.id, "no-existe"]:
        headers = {"X-Account": claimed}
        assert_no_access(api.post("/api/sync", json=body, headers=headers))
        assert_no_access(api.post("/api/logout", headers=headers))
    assert everything(pg) == before
    assert api.get("/api/protected").status_code == 200  # the session stays as it was


@pytest.mark.parametrize("path", ["/api/sync", "/api/logout"])
def test_sin_credenciales_validas_401_sin_abrir_la_base(api, env, monkeypatch, path):
    good, mine = api.cookies["gym"], api.account.id
    api.cookies.clear()
    del api.headers["X-Account"]
    opened = forbid_database(monkeypatch)
    body = {"schema": 1, "cursor": 0, "changes": []}
    for headers in [
        {},
        {"X-Account": mine},
        {"cookie": f"gym={good}"},
        {"cookie": f"gym={good}", "X-Account": "otra"},
        {"cookie": f"gym={signed(env, f'{mine}:1', 'otra-clave')}", "X-Account": mine},
    ]:
        assert_no_access(api.post(path, json=body, headers=headers))
    assert opened == []


@pytest.mark.parametrize(
    "change",
    [
        "update accounts set session_version = session_version + 1",
        "update accounts set disabled_at = now()",
    ],
)
def test_un_sync_que_esperaba_mientras_se_cerraba_la_sesion_no_escribe_ni_repone_la_cookie(api, pg, change):
    body = {"schema": 1, "cursor": 0, "changes": [put("routines", routine())]}
    response = while_queued(
        pg, api.account.id, lambda: api.post("/api/sync", json=body), lambda conn: conn.execute(change)
    )
    assert_no_access(response)
    assert everything(pg)["routines"] == []


@pytest.mark.parametrize(
    "change",
    [
        "update accounts set session_version = session_version + 1",
        "update accounts set disabled_at = now()",
        "delete from accounts",
    ],
)
def test_session_version_vieja_cuenta_suspendida_o_borrada_401(api, pg, change):
    assert api.get("/api/protected").status_code == 200
    run_sql(pg, change)
    assert_no_access(api.get("/api/protected"))


def test_cookie_alterada_o_firmada_con_otra_clave_401(client, env, ana):
    login(client)
    good = client.cookies["gym"]
    # a character in the middle of the signature: changing the last one can give the same bytes
    altered = good[:-10] + ("a" if good[-10] != "a" else "b") + good[-9:]
    for bad in [altered, ana.id, "otro" + good[4:], signed(env, f"{ana.id}:1", "otra-clave"), signed(env, ana.id)]:
        assert_no_access(get(client, bad, ana.id))


def test_cookie_vencida_401(client, env, ana):
    assert_no_access(get(client, signed(env, f"{ana.id}:1", age=MAX_AGE + 60), ana.id))


def test_sync_renueva_la_cookie_y_las_demas_rutas_privadas_no(api, env):
    stale = signed(env, f"{api.account.id}:1")
    api.cookies.clear()
    headers = {"cookie": f"gym={stale}"}
    assert "set-cookie" not in api.get("/api/protected", headers=headers).headers
    response = api.post("/api/sync", json={"schema": 1, "cursor": 0, "changes": []}, headers=headers)
    assert response.status_code == 200, response.text
    cookie = response.headers["set-cookie"]
    assert f"Max-Age={MAX_AGE}" in cookie
    assert re.match(r"gym=([^;]+)", cookie).group(1) != stale


def test_logout_borra_la_cookie(api):
    response = api.post("/api/logout")
    assert response.status_code == 204
    cookies = response.headers.get_list("set-cookie")
    assert len(cookies) == 1
    assert "Max-Age=0" in cookies[0] and "Path=/api" in cookies[0]
    assert api.get("/api/protected").status_code == 401


def test_solo_la_duena_pasa_require_owner(api, api_for, pg):
    response = api.get("/api/solo-duena")
    assert (response.status_code, response.json()["code"]) == (403, "not_owner")
    run_sql(pg, "update accounts set is_owner = true where id = %s", [api.account.id])
    assert api.get("/api/solo-duena").json() == {"id": api.account.id}


def test_un_usuario_repetido_409(make_account):
    from server.errors import ApiError

    make_account("Ana")
    with pytest.raises(ApiError) as taken:
        make_account(" ana ")
    assert (taken.value.status, taken.value.code) == (409, "username_taken")


def test_acentos_compuestos_y_descompuestos_son_la_misma_clave(client, make_account):
    composed = unicodedata.normalize("NFC", "canción del ñandú")
    decomposed = unicodedata.normalize("NFD", composed)
    assert composed != decomposed
    make_account("ana", composed)
    make_account("beto", decomposed)
    assert login(client, "ana", decomposed).status_code == 200
    assert login(client, "beto", composed).status_code == 200


def test_una_ruta_que_no_existe_responde_json(client):
    response = client.get("/api/no-existe")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def run_server_import(env_vars):
    clean = {k: v for k, v in os.environ.items() if k not in (*ENV, "APP_ACCESS_CODE", "ANTHROPIC_API_KEY")}
    return subprocess.run(
        [sys.executable, "-c", "import server.app"], cwd=ROOT, env={**clean, **env_vars}, capture_output=True, text=True
    )


@pytest.mark.parametrize("missing", ["DATABASE_URL", "COOKIE_SECRET"])
@pytest.mark.parametrize("empty", [False, True])
def test_sin_DATABASE_URL_o_COOKIE_SECRET_no_arranca(missing, empty):
    env_vars = {k: v for k, v in ENV.items() if k != missing}
    if empty:
        env_vars[missing] = ""
    result = run_server_import(env_vars)
    assert result.returncode != 0
    assert missing in result.stderr
    for value in (ENV["DATABASE_URL"], ENV["COOKIE_SECRET"]):
        assert value not in result.stderr + result.stdout


def test_sin_APP_ACCESS_CODE_ni_ANTHROPIC_API_KEY_arranca_igual():
    result = run_server_import(ENV)
    assert result.returncode == 0, result.stderr


# In production (Secure cookie) a short key can be guessed.
PRODUCTION = {**{k: v for k, v in ENV.items() if k != "COOKIE_SECURE"}, "COOKIE_SECRET": "x" * 32}


def test_con_un_secreto_corto_el_servidor_no_arranca_y_no_lo_muestra():
    result = run_server_import({**PRODUCTION, "COOKIE_SECRET": "z" * 31})
    assert result.returncode != 0
    assert "COOKIE_SECRET" in result.stderr and "secrets.token_hex(32)" in result.stderr
    assert "z" * 31 not in result.stderr + result.stdout


def test_con_el_largo_justo_arranca():
    result = run_server_import(PRODUCTION)
    assert result.returncode == 0, result.stderr


def test_en_local_con_COOKIE_SECURE_0_se_acepta_corta():
    result = run_server_import({**ENV, "COOKIE_SECRET": "corto"})
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    "change, version, current",
    [
        (None, 1, True),
        (None, "1", True),  # as it comes in the cookie
        (None, None, True),  # without a session there is no version to compare
        (None, 2, False),
        (None, "", False),
        ("update accounts set disabled_at = now()", None, False),
        ("delete from accounts", None, False),
    ],
)
def test_current_account_dice_si_la_sesion_sigue_vigente(ana, pg, change, version, current):
    from server.auth import current_account
    from server.db import connect
    from server.errors import ApiError

    if change:
        run_sql(pg, change)
    with connect(pg) as conn:
        if current:
            assert current_account(conn, ana.id, version).id == ana.id
        else:
            with pytest.raises(ApiError) as failure:
                current_account(conn, ana.id, version)
            assert failure.value.code == "no_access"


@pytest.mark.parametrize(
    "path, body",
    [
        ("/api/login", {"username": "a" * 201, "password": PASSWORD}),
        ("/api/login", {"username": "ana", "password": "x" * 1025}),
        ("/api/links/check", {"token": "t" * 201}),
        ("/api/links/use", {"token": "t" * 201, "password": PASSWORD}),
        ("/api/links/use", {"token": "t", "username": "a" * 201, "password": PASSWORD}),
        ("/api/links/use", {"token": "t", "password": "x" * 1025}),
        ("/api/password", {"current": "x" * 1025, "next": PASSWORD}),
        ("/api/password", {"current": PASSWORD, "next": "x" * 1025}),
    ],
)
def test_un_texto_enorme_se_rechaza_sin_mirarlo_ni_repetirlo(client, ana, monkeypatch, path, body):
    """Normalizing a million characters takes more than a second: the length is checked first."""
    assert login(client).status_code == 200
    monkeypatch.setattr(passwords, "_normalize", lambda _: pytest.fail("se normalizó"))
    response = client.post(path, json=body, headers={"X-Account": ana.id})
    assert response.status_code == 422
    assert response.json() == {"code": "invalid_request", "message": "Ese texto es demasiado largo."}
