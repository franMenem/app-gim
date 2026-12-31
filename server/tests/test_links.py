"""Single-use links: owner account, invites and new password. And the password change from the app."""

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
    """A connection to the test database, which is also the server's one."""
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
def test_each_link_lasts_its_own_time(db, kind, lifetime):
    from server.accounts import links

    _, expires = links.create_link(db, kind)
    assert abs(expires - datetime.now(UTC) - lifetime) < timedelta(minutes=1)


def test_password_link_lasts_24_hours(db, make_account):
    from server.accounts import links

    _, expires = links.create_link(db, "reset", make_account().id)
    assert abs(expires - datetime.now(UTC) - timedelta(hours=24)) < timedelta(minutes=1)


def test_check_tells_the_link_kind_and_whose_it_is(client, link, make_account):
    ana = make_account()
    assert check(client, link("invite")).json() == {"kind": "invite"}
    assert check(client, link("reset", ana.id)).json() == {"kind": "reset", "username": "ana"}


def test_invite_creates_the_account_only_once_and_does_not_sign_in(client, link, db):
    token = link("invite")
    response = use(client, token)
    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert db.execute("select username, is_owner from accounts").fetchall() == [("beto", False)]
    assert_gone(use(client, token, "carla"))
    assert_gone(check(client, token))
    assert usernames(db) == ["beto"]
    assert login(client, "beto").status_code == 200


def test_two_simultaneous_uses_of_a_link_create_only_one_account(client, link, db, monkeypatch):
    from server import passwords

    # both have already checked that the link works before either spends it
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


def test_repeated_username_gets_409_and_the_link_keeps_working(client, link, db, make_account):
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
def test_weak_credentials_get_422_with_message_and_link_keeps_working(client, link, db, username, password, message):
    token = link("invite")
    response = use(client, token, username, password)
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert response.json()["message"].startswith(message)
    assert usernames(db) == []
    assert use(client, token).status_code == 204


def test_expired_used_cancelled_or_made_up_links_answer_the_same(client, link, db):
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


def test_the_database_does_not_store_the_token(db, link):
    token = link("invite")
    (row,) = db.execute("select * from account_links").fetchall()
    assert token not in str(row)
    assert row[0] == hashlib.sha256(token.encode()).hexdigest()
    assert len(token) >= 43  # 32 random bytes


def test_reset_changes_the_password_closes_all_sessions_and_clears_failures(api, link, db):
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


def test_reset_does_not_change_the_username_and_validates_against_the_accounts_own(client, link, db, make_account):
    ana = make_account("ana-maria-lopez")
    token = link("reset", ana.id)
    response = use(client, token, "otro", "ANA-MARIA-LOPEZ")
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert use(client, token, "otro", NEW).status_code == 204
    assert usernames(db) == ["ana-maria-lopez"]


def test_new_reset_cancels_the_previous_one(client, link, make_account):
    ana, beto = make_account("ana"), make_account("beto")
    first, of_beto = link("reset", ana.id), link("reset", beto.id)
    second = link("reset", ana.id)
    assert_gone(use(client, first, None, NEW))
    assert check(client, of_beto).status_code == 200  # the other account's link stays
    assert use(client, second, None, NEW).status_code == 204


def test_reset_of_a_suspended_account_does_not_reactivate_it(client, link, db, make_account):
    ana = make_account()
    db.execute("update accounts set disabled_at = now()")
    assert use(client, link("reset", ana.id), None, NEW).status_code == 204
    response = login(client, password=NEW)
    assert (response.status_code, response.json()["code"]) == (403, "disabled")


def test_owner_link_creates_the_owner_account_and_gets_410_if_there_is_one(client, link, db):
    assert use(client, link("owner"), "duena").status_code == 204
    assert db.execute("select username, is_owner from accounts").fetchall() == [("duena", True)]
    late = link("owner")
    assert_gone(check(client, late))
    assert_gone(use(client, late, "beto"))
    assert usernames(db) == ["duena"]


def test_if_the_owner_appears_while_the_link_is_used_410(client, link, db, make_account, monkeypatch):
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


def test_new_owner_link_cancels_the_previous_one(client, link):
    first, invite = link("owner"), link("invite")
    second = link("owner")
    assert_gone(use(client, first, "duena"))
    assert check(client, invite).status_code == 200
    assert use(client, second, "duena").status_code == 204


def test_changing_the_password_keeps_this_device_signed_in_and_signs_out_the_others(api, db):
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


def test_changing_to_a_weak_password_gets_422_and_changes_nothing(api):
    response = change(api, next="corta")
    assert (response.status_code, response.json()["code"]) == (422, "weak")
    assert "set-cookie" not in response.headers
    assert login(api).status_code == 200


def test_password_change_with_a_wrong_current_one_counts_toward_the_limit(api):
    for _ in range(10):
        response = change(api, current=WRONG)
        assert (response.status_code, response.json()["code"]) == (401, "bad_credentials")
        assert "set-cookie" not in response.headers
    blocked = change(api)
    assert (blocked.status_code, blocked.json()["code"]) == (429, "too_many")
    assert login(api).status_code == 429  # it is the same limit as the sign-in one


def test_password_change_that_waited_with_the_session_already_closed_changes_nothing(api, db, pg):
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


def test_reset_waits_for_the_lock_and_cancels_the_link_that_appeared_meanwhile(db, make_account, pg):
    """Two requests at once do not leave two live links."""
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


def test_reset_of_an_account_deleted_while_waiting_gets_404(api, db, pg, make_account):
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


def test_changing_the_password_in_the_app_cancels_unused_password_links(api, link, db, make_account):
    beto = make_account("beto")
    mine, of_beto = link("reset", api.account.id), link("reset", beto.id)
    invite = link("invite")
    assert change(api).status_code == 204
    assert_gone(check(api, mine))
    assert_gone(use(api, mine, None, "una tercera clave larga"))
    assert check(api, of_beto).status_code == 200
    assert check(api, invite).status_code == 200
    assert login(api, password=NEW).status_code == 200
