"""Links de un solo uso: cuenta dueña, invitaciones y contraseña nueva. Y el cambio de contraseña desde la app."""

import hashlib
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest

from .conftest import PASSWORD, enter, while_queued

NEW = "otra clave bien larga"
WRONG = "esta no es la clave"
GONE = {"code": "link_gone", "message": "Este link ya no sirve. Pedí uno nuevo."}


@pytest.fixture
def db(env, pg):
    """Una conexión a la base de la prueba, que también es la del servidor."""
    from server.db import connect

    env.setenv("DATABASE_URL", pg)
    with connect(pg) as conn:
        conn.autocommit = True
        yield conn


@pytest.fixture
def link(db):
    from server.accounts import links

    def make(kind: str, account_id: str | None = None) -> str:
        return links.create_link(db, kind, account_id)[0]

    return make


def check(client, token):
    return client.post("/api/links/check", json={"token": token})


def use(client, token, username="beto", password=PASSWORD):
    body = {"token": token, "password": password}
    if username is not None:
        body["username"] = username
    return client.post("/api/links/use", json=body)


def login(client, username="ana", password=PASSWORD):
    return client.post("/api/login", json={"username": username, "password": password})


def change(client, current=PASSWORD, next=NEW):
    return client.post("/api/password", json={"current": current, "next": next})


def usernames(db):
    return [name for (name,) in db.execute("select username from accounts order by 1").fetchall()]


def assert_gone(response):
    assert (response.status_code, response.json()) == (410, GONE)


@pytest.mark.parametrize("kind, lifetime", [("invite", timedelta(days=7)), ("owner", timedelta(hours=24))])
def test_cada_link_dura_lo_suyo(db, kind, lifetime):
    from server.accounts import links

    _, expires = links.create_link(db, kind)
    assert abs(expires - datetime.now(UTC) - lifetime) < timedelta(minutes=1)


def test_un_link_de_clave_dura_24_horas(db, make_account):
    from server.accounts import links

    _, expires = links.create_link(db, "reset", make_account().id)
    assert abs(expires - datetime.now(UTC) - timedelta(hours=24)) < timedelta(minutes=1)


def test_check_dice_que_link_es_y_de_quien(client, link, make_account):
    ana = make_account()
    assert check(client, link("invite")).json() == {"kind": "invite"}
    assert check(client, link("reset", ana.id)).json() == {"kind": "reset", "username": "ana"}


def test_invitacion_crea_la_cuenta_una_sola_vez_y_no_inicia_sesion(client, link, db):
    token = link("invite")
    response = use(client, token)
    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert db.execute("select username, is_owner from accounts").fetchall() == [("beto", False)]
    assert_gone(use(client, token, "carla"))
    assert_gone(check(client, token))
    assert usernames(db) == ["beto"]
    assert login(client, "beto").status_code == 200


def test_dos_usos_a_la_vez_del_mismo_link_crean_una_sola_cuenta(client, link, db, monkeypatch):
    from server import passwords

    # los dos ya comprobaron que el link sirve antes de que ninguno lo gaste
    original, barrier = passwords.hash_password, threading.Barrier(2, timeout=10)

    def hash_together(password):
        hashed = original(password)
        barrier.wait()
        return hashed

    monkeypatch.setattr(passwords, "hash_password", hash_together)
    token = link("invite")
    with ThreadPoolExecutor(2) as pool:
        codes = [r.status_code for r in pool.map(lambda name: use(client, token, name), ["beto", "carla"])]
    assert sorted(codes) == [204, 410]
    assert len(usernames(db)) == 1


def test_usuario_repetido_409_y_el_link_sigue_sirviendo(client, link, db, make_account):
    make_account("ana")
    token = link("invite")
    response = use(client, token, " ANA ")
    assert response.status_code == 409
    assert response.json() == {"code": "username_taken", "message": "Ese usuario ya existe. Elegí otro."}
    assert use(client, token).status_code == 204
    assert usernames(db) == ["ana", "beto"]


@pytest.mark.parametrize(
    "username, password, message",
    [
        ("beto", "corta", "La contraseña tiene que tener 10 caracteres o más."),
        ("beto-el-grande", "Beto-El-Grande", "La contraseña no puede ser igual al usuario."),
        ("be", PASSWORD, "El usuario tiene que tener de 3 a 30 caracteres"),
        (None, PASSWORD, "El usuario tiene que tener de 3 a 30 caracteres"),
    ],
)
def test_clave_debil_422_con_mensaje_y_el_link_sigue_sirviendo(client, link, db, username, password, message):
    token = link("invite")
    response = use(client, token, username, password)
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert response.json()["message"].startswith(message)
    assert usernames(db) == []
    assert use(client, token).status_code == 204


def test_link_vencido_usado_anulado_o_inventado_responden_igual(client, link, db):
    from server.accounts import links

    expired = link("invite")
    db.execute("update account_links set expires_at = now() - interval '1 second'")
    used = link("invite")
    assert use(client, used, "carla").status_code == 204
    cancelled = link("invite")
    links.cancel_invites(db)
    for token in [expired, used, cancelled, "inventado", "", "con\x00nulo"]:
        assert_gone(check(client, token))
        assert_gone(use(client, token))
    assert usernames(db) == ["carla"]


def test_la_base_no_guarda_el_token(db, link):
    token = link("invite")
    (row,) = db.execute("select * from account_links").fetchall()
    assert token not in str(row)
    assert row[0] == hashlib.sha256(token.encode()).hexdigest()
    assert len(token) >= 43  # 32 bytes al azar


def test_reset_cambia_la_clave_cierra_todas_las_sesiones_y_borra_los_fallos(api, link, db):
    token = link("reset", api.account.id)
    for _ in range(10):
        login(api, password=WRONG)
    assert login(api).status_code == 429
    response = use(api, token, None, NEW)
    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert db.execute("select count(*) from login_attempts").fetchone() == (0,)
    assert api.post("/api/sync", json={"schema": 1, "cursor": 0, "changes": []}).status_code == 401
    assert login(api).status_code == 401
    assert login(api, password=NEW).status_code == 200


def test_el_reset_no_cambia_el_usuario_y_valida_contra_el_suyo(client, link, db, make_account):
    ana = make_account("ana-maria-lopez")
    token = link("reset", ana.id)
    response = use(client, token, "otro", "ANA-MARIA-LOPEZ")
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert use(client, token, "otro", NEW).status_code == 204
    assert usernames(db) == ["ana-maria-lopez"]


def test_un_reset_nuevo_anula_el_anterior(client, link, make_account):
    ana, beto = make_account("ana"), make_account("beto")
    first, of_beto = link("reset", ana.id), link("reset", beto.id)
    second = link("reset", ana.id)
    assert_gone(use(client, first, None, NEW))
    assert check(client, of_beto).status_code == 200  # el de otra cuenta sigue
    assert use(client, second, None, NEW).status_code == 204


def test_reset_de_una_suspendida_no_la_reactiva(client, link, db, make_account):
    ana = make_account()
    db.execute("update accounts set disabled_at = now()")
    assert use(client, link("reset", ana.id), None, NEW).status_code == 204
    response = login(client, password=NEW)
    assert (response.status_code, response.json()["code"]) == (403, "disabled")


def test_owner_crea_la_cuenta_duenia_y_da_410_si_ya_hay_una(client, link, db):
    assert use(client, link("owner"), "duena").status_code == 204
    assert db.execute("select username, is_owner from accounts").fetchall() == [("duena", True)]
    late = link("owner")
    assert_gone(check(client, late))
    assert_gone(use(client, late, "beto"))
    assert usernames(db) == ["duena"]


def test_si_la_duenia_aparece_mientras_se_usa_el_link_410(client, link, db, make_account, monkeypatch):
    from server import passwords

    original, created = passwords.hash_password, []

    def hash_while_another_wins(password):
        if not created:
            created.append(True)
            make_account("duena", owner=True)
        return original(password)

    token = link("owner")
    monkeypatch.setattr(passwords, "hash_password", hash_while_another_wins)
    assert_gone(use(client, token, "beto"))
    assert usernames(db) == ["duena"]


def test_un_link_owner_nuevo_anula_el_anterior(client, link):
    first, invite = link("owner"), link("invite")
    second = link("owner")
    assert_gone(use(client, first, "duena"))
    assert check(client, invite).status_code == 200
    assert use(client, second, "duena").status_code == 204


def test_cambiar_clave_deja_adentro_a_este_dispositivo_y_afuera_a_los_demas(api, db):
    from fastapi.testclient import TestClient

    with TestClient(api.app) as other:
        enter(other, api.account)
        response = change(api)
        assert response.status_code == 204
        assert response.headers["set-cookie"].startswith("gym=")
        body = {"schema": 1, "cursor": 0, "changes": []}
        assert api.post("/api/sync", json=body).status_code == 200
        assert other.post("/api/sync", json=body).status_code == 401
    assert login(api).status_code == 401
    assert login(api, password=NEW).status_code == 200


def test_cambiar_clave_por_una_debil_422_y_no_cambia_nada(api):
    response = change(api, next="corta")
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert "set-cookie" not in response.headers
    assert login(api).status_code == 200


def test_cambiar_clave_con_la_actual_mal_cuenta_para_el_limite(api):
    for _ in range(10):
        response = change(api, current=WRONG)
        assert (response.status_code, response.json()["code"]) == (401, "bad_credentials")
        assert "set-cookie" not in response.headers
    blocked = change(api)
    assert (blocked.status_code, blocked.json()["code"]) == (429, "too_many")
    assert login(api).status_code == 429  # es el mismo límite que el del ingreso


def test_un_cambio_de_clave_que_esperaba_con_la_sesion_ya_cerrada_no_cambia_nada(api, db, pg):
    before = db.execute("select password_hash from accounts").fetchone()
    response = while_queued(
        pg,
        api.account.id,
        lambda: change(api),
        lambda conn: conn.execute("update accounts set session_version = session_version + 1"),
    )
    assert (response.status_code, response.json()["code"]) == (401, "no_access")
    assert "set-cookie" not in response.headers
    assert db.execute("select password_hash from accounts").fetchone() == before


def test_un_reset_espera_el_candado_y_anula_el_que_aparecio_mientras(db, make_account, pg):
    """Dos pedidos a la vez no dejan dos links vivos."""
    from server.accounts import links

    ana = make_account()

    def other_request(conn):
        conn.execute(
            "insert into account_links (token_hash, kind, account_id, expires_at) "
            "values ('del-otro-pedido', 'reset', %s, now() + interval '1 hour')",
            [ana.id],
        )

    token, _ = while_queued(pg, ana.id, lambda: links.create_link(db, "reset", ana.id), other_request)
    assert db.execute("select token_hash from account_links").fetchall() == [(hashlib.sha256(token.encode()).hexdigest(),)]


def test_un_reset_de_una_cuenta_que_se_borro_mientras_esperaba_404(api, db, pg, make_account):
    from server.accounts import links
    from server.errors import ApiError

    beto = make_account("beto")
    with pytest.raises(ApiError) as failure:
        while_queued(
            pg,
            beto.id,
            lambda: links.create_link(db, "reset", beto.id),
            lambda conn: conn.execute("delete from accounts where id = %s", [beto.id]),
        )
    assert (failure.value.status, failure.value.code, failure.value.message) == (404, "not_found", "Esa cuenta no existe.")
    assert db.execute("select count(*) from account_links").fetchone() == (0,)


def test_cambiar_clave_desde_la_app_anula_los_links_de_clave_sin_usar(api, link, db, make_account):
    beto = make_account("beto")
    mine, of_beto = link("reset", api.account.id), link("reset", beto.id)
    invite = link("invite")
    assert change(api).status_code == 204
    assert_gone(check(api, mine))
    assert_gone(use(api, mine, None, "una tercera clave larga"))
    assert check(api, of_beto).status_code == 200
    assert check(api, invite).status_code == 200
    assert login(api, password=NEW).status_code == 200
