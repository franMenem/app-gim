import os
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi import Depends
from itsdangerous import TimestampSigner

from .conftest import ACCESS_CODE, COOKIE_SECRET, ENV

ROOT = Path(__file__).resolve().parents[2]
MAX_AGE = 34_560_000  # 400 días


@pytest.fixture(autouse=True)
def protected_route(env):
    """Una ruta que solo existe en las pruebas, para mirar `require_access` sin la base."""
    from server.app import app
    from server.auth import require_access

    if not any(getattr(route, "path", "") == "/api/protegida" for route in app.routes):

        @app.get("/api/protegida")
        def protegida(owner: str = Depends(require_access)):
            return {"owner": owner}


def login(client, code=ACCESS_CODE):
    return client.post("/api/login", json={"code": code})


def old_cookie(monkeypatch, secret=COOKIE_SECRET, age=3600):
    then = int(time.time()) - age
    with monkeypatch.context() as patch:
        patch.setattr(TimestampSigner, "get_timestamp", lambda self: then)
        return TimestampSigner(secret).sign(b"fran").decode()


def test_health_no_pide_nada(client):
    assert client.get("/api/health").json() == {"ok": True}


def test_sin_cookie_responde_401(client):
    response = client.get("/api/protegida")
    assert response.status_code == 401
    assert response.json()["code"] == "no_access"
    assert response.json()["message"]


def test_codigo_correcto_deja_cookie_httponly_strict_en_api(client, env):
    env.delenv("COOKIE_SECURE")
    response = login(client)
    assert response.status_code == 204
    cookie = response.headers["set-cookie"]
    assert cookie.startswith("gym=")
    parts = [part.strip().lower() for part in cookie.split(";")]
    assert {"httponly", "samesite=strict", "path=/api", f"max-age={MAX_AGE}", "secure"} <= set(parts)


def test_con_COOKIE_SECURE_0_la_cookie_sirve_en_http_local(client):
    assert "secure" not in login(client).headers["set-cookie"].lower()
    assert client.get("/api/protegida").json() == {"owner": "fran"}


@pytest.mark.parametrize(
    "code",
    [
        ACCESS_CODE.lower(),
        ACCESS_CODE.replace("-", ""),
        ACCESS_CODE.replace("-", " "),
        "  " + ACCESS_CODE.lower().replace("-", " - ") + "\n",
    ],
)
def test_el_codigo_ignora_espacios_guiones_y_mayusculas(client, code):
    assert login(client, code).status_code == 204


@pytest.mark.parametrize("code", ["", "---", "otro-codigo", ACCESS_CODE[:-1], ACCESS_CODE + "A", "código-ñandú"])
def test_codigo_incorrecto_401_y_sin_cookie(client, code):
    response = login(client, code)
    assert response.status_code == 401
    assert response.json()["code"] == "bad_code"
    assert "set-cookie" not in response.headers


def test_pedido_de_login_mal_formado_422_sin_repetir_lo_recibido(client):
    response = client.post("/api/login", json={"code": 12345678})
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_request"
    assert "12345678" not in response.text


def test_cookie_alterada_o_firmada_con_otra_clave_401(client, env):
    login(client)
    good = client.cookies["gym"]
    # un carácter del medio de la firma: en el último, algunos cambios dan los mismos bytes
    altered = good[:-10] + ("a" if good[-10] != "a" else "b") + good[-9:]
    for bad in [altered, "fran", "otro" + good[4:], old_cookie(env, "otra-clave")]:
        client.cookies.clear()
        response = client.get("/api/protegida", headers={"cookie": f"gym={bad}"})
        assert response.status_code == 401, bad
        assert response.json()["code"] == "no_access"


def test_cookie_vencida_401(client, env):
    expired = old_cookie(env, age=MAX_AGE + 60)
    assert client.get("/api/protegida", headers={"cookie": f"gym={expired}"}).status_code == 401


def test_cada_pedido_valido_renueva_la_cookie(client, env):
    stale = old_cookie(env)
    response = client.get("/api/protegida", headers={"cookie": f"gym={stale}"})
    assert response.status_code == 200
    cookie = response.headers["set-cookie"]
    assert f"Max-Age={MAX_AGE}" in cookie
    assert re.match(r"gym=([^;]+)", cookie).group(1) != stale


def test_logout_borra_la_cookie(client):
    login(client)
    response = client.post("/api/logout")
    assert response.status_code == 204
    cookies = response.headers.get_list("set-cookie")
    assert len(cookies) == 1
    assert "Max-Age=0" in cookies[0] and "Path=/api" in cookies[0]
    assert client.get("/api/protegida").status_code == 401


def test_logout_sin_cookie_401(client):
    assert client.post("/api/logout").status_code == 401


def test_una_ruta_que_no_existe_responde_json(client):
    response = client.get("/api/no-existe")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def run_server_import(env_vars):
    clean = {k: v for k, v in os.environ.items() if k not in (*ENV, "ANTHROPIC_API_KEY")}
    return subprocess.run(
        [sys.executable, "-c", "import server.app"], cwd=ROOT, env={**clean, **env_vars}, capture_output=True, text=True
    )


@pytest.mark.parametrize("missing", ["DATABASE_URL", "APP_ACCESS_CODE", "COOKIE_SECRET"])
@pytest.mark.parametrize("empty", [False, True])
def test_si_falta_un_secreto_el_servidor_no_arranca(missing, empty):
    env_vars = {k: v for k, v in ENV.items() if k != missing}
    if empty:
        env_vars[missing] = ""
    result = run_server_import(env_vars)
    assert result.returncode != 0
    assert missing in result.stderr
    for value in (ENV["DATABASE_URL"], ENV["APP_ACCESS_CODE"], ENV["COOKIE_SECRET"]):
        assert value not in result.stderr + result.stdout


def test_sin_ANTHROPIC_API_KEY_arranca_igual():
    result = run_server_import(ENV)
    assert result.returncode == 0, result.stderr


def test_nuevo_codigo_imprime_24_caracteres_sin_confundibles():
    def new_code():
        result = subprocess.run(
            [sys.executable, "-m", "server.auth", "nuevo-codigo"], cwd=ROOT, capture_output=True, text=True, check=True
        )
        return result.stdout.strip()

    code = new_code()
    assert re.fullmatch(r"([A-HJ-KM-NP-Z2-9]{4}-){5}[A-HJ-KM-NP-Z2-9]{4}", code), code
    assert not set("IL1O0") & set(code)
    assert new_code() != code


# En producción (cookie Secure) un código o una clave cortos se pueden adivinar.
PRODUCTION = {**{k: v for k, v in ENV.items() if k != "COOKIE_SECURE"}, "COOKIE_SECRET": "x" * 32}


@pytest.mark.parametrize(
    ("name", "value", "hint"),
    [
        ("APP_ACCESS_CODE", "abcde-fghjk-mnpqr-stuv", "python -m server.auth nuevo-codigo"),  # 19 sin guiones
        ("APP_ACCESS_CODE", "a b c d e f g h j k m n p q r s t u v", "python -m server.auth nuevo-codigo"),
        ("COOKIE_SECRET", "z" * 31, "secrets.token_hex(32)"),
    ],
)
def test_con_un_secreto_corto_el_servidor_no_arranca_y_no_lo_muestra(name, value, hint):
    result = run_server_import({**PRODUCTION, name: value})
    assert result.returncode != 0
    assert name in result.stderr and hint in result.stderr
    assert value not in result.stderr + result.stdout


def test_con_los_largos_justos_arranca():
    result = run_server_import({**PRODUCTION, "APP_ACCESS_CODE": "abcde-fghjk-mnpqr-stuvw"})
    assert result.returncode == 0, result.stderr


def test_en_local_con_COOKIE_SECURE_0_se_aceptan_cortos():
    result = run_server_import({**ENV, "APP_ACCESS_CODE": "PRUEBA", "COOKIE_SECRET": "corto"})
    assert result.returncode == 0, result.stderr
