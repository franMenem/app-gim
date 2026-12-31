import threading

import psycopg
import pytest

from .conftest import PASSWORD, enter

WRONG = "otra clave distinta"
TOO_MANY = {"code": "too_many", "message": "Demasiados intentos. Probá de nuevo en 15 minutos."}


def login(client, username="ana", password=WRONG, forwarded=None):
    headers = {"x-forwarded-for": forwarded} if forwarded else {}
    return client.post("/api/login", json={"username": username, "password": password}, headers=headers)


def attempts(url):
    with psycopg.connect(url) as conn:
        return conn.execute("select count(*) from login_attempts").fetchone()[0]


def age(url, interval):
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("update login_attempts set at = at - %s::interval", [interval])


def test_el_fallo_11_responde_429_y_uno_rechazado_no_alarga_la_espera(client, make_account, pg):
    make_account()
    assert [login(client).status_code for _ in range(10)] == [401] * 10
    blocked = login(client, password=PASSWORD)  # not even with the right password
    assert (blocked.status_code, blocked.json()) == (429, TOO_MANY)
    assert login(client, "ANA ").status_code == 429
    assert attempts(pg) == 10
    age(pg, "16 minutes")
    assert login(client, password=PASSWORD).status_code == 200


def test_30_fallos_de_una_direccion_con_usuarios_distintos_429_y_otra_direccion_entra(client, make_account, env):
    env.setenv("VERCEL", "1")
    make_account()
    # the first value is written by the requester: only the last one counts
    codes = [login(client, f"nadie{n}", forwarded=f"10.0.0.{n}, 203.0.113.7").status_code for n in range(30)]
    assert codes == [401] * 30
    assert login(client, password=PASSWORD, forwarded="203.0.113.7").status_code == 429
    assert login(client, password=PASSWORD, forwarded="203.0.113.8").status_code == 200


def test_sin_VERCEL_el_encabezado_de_direccion_no_cuenta(client, make_account, pg):
    make_account()
    login(client, forwarded="203.0.113.7")
    login(client, forwarded="203.0.113.8")
    with psycopg.connect(pg) as conn:
        assert conn.execute("select count(distinct ip_hash) from login_attempts").fetchone() == (1,)


def at_once(pg, allowed, username):
    """Twice as many attempts as the maximum, all at once: each with its own connection."""
    from server.accounts.limits import begin_attempt
    from server.db import connect
    from server.errors import ApiError

    count = allowed * 2
    barrier, results = threading.Barrier(count), []

    def attempt(n):
        with connect(pg) as conn:
            conn.autocommit = True
            barrier.wait()
            try:
                begin_attempt(conn, username(n), "203.0.113.7")
                results.append("pasa")
            except ApiError as error:
                results.append(error.code)

    threads = [threading.Thread(target=attempt, args=(n,)) for n in range(count)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == ["pasa"] * allowed + ["too_many"] * allowed
    assert attempts(pg) == allowed


def test_20_fallos_a_la_vez_dejan_pasar_10(env, pg):
    at_once(pg, 10, lambda n: "ana")


def test_tampoco_se_esquiva_el_limite_por_direccion_cambiando_de_usuario(env, pg):
    at_once(pg, 30, lambda n: f"nadie{n}")


def test_entrar_bien_borra_los_fallos_de_ese_usuario(client, make_account, pg):
    ana = make_account()
    for _ in range(9):
        login(client)
    login(client, "beto")
    enter(client, ana)
    assert attempts(pg) == 1  # beto's attempt remains
    assert [login(client).status_code for _ in range(10)] == [401] * 10


def test_los_intentos_de_mas_de_un_dia_se_borran(client, make_account, pg):
    make_account()
    login(client)
    age(pg, "25 hours")
    login(client, "beto")
    assert attempts(pg) == 1


def test_el_limite_no_afecta_a_quien_ya_esta_adentro(api):
    for _ in range(11):
        response = login(api)
    assert response.status_code == 429
    assert api.post("/api/sync", json={"schema": 1, "cursor": 0, "changes": []}).status_code == 200
