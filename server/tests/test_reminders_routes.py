"""The reminder routes, against Postgres. The queue and the send to Apple are replaced."""

import base64
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from server.reminders import push, queue, service

from .conftest import PASSWORD, enter, forbid_database
from .test_reminders_queue import oidc_token
from .test_reminders_service import World, at

ORIGIN = "https://testserver"  # the site `TestClient`'s requests arrive at
ENDPOINT = "https://web.push.apple.com/QGk2secreto"
DEVICE = "/api/avisos/dispositivo"
TEST = "/api/avisos/prueba"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


P256DH = b64(b"\x04" + b"k" * 64)
AUTH = b64(b"a" * 16)


@pytest.fixture
def key(env):
    private = ec.generate_private_key(ec.SECP256R1())
    env.setenv("VAPID_PRIVATE_KEY", b64(private.private_numbers().private_value.to_bytes(32, "big")))
    return private


@pytest.fixture
def gates(env, key):
    class Gates:
        published = []
        tests = []  # (endpoint, p256dh, auth, origin)
        result = push.Result.SENT
        delay = 0.0

        def publish(self, owner_id, moment, now, *, timeout):
            self.published.append((owner_id, moment))

        def send_test(self, *args):
            time.sleep(self.delay)
            self.tests.append(args)
            return self.result

    fake = Gates()
    env.setattr(queue, "publish", fake.publish)
    env.setattr(push, "send_test", fake.send_test)
    env.setattr(service, "utcnow", lambda: at("08:00"))
    return fake


@pytest.fixture
def world(api, pg, gates):
    return World(pg, api.account)


def body(**fields):
    return {"endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH, "timezone": "Europe/Madrid", **fields}


def register(client, origin=ORIGIN, **fields):
    headers = {} if origin is None else {"Origin": origin}
    return client.put(DEVICE, json=body(**fields), headers=headers)


def forget(client, endpoint=ENDPOINT):
    return client.request("DELETE", DEVICE, json={"endpoint": endpoint})


def devices(world, columns="endpoint"):
    return world.run(f"select {columns} from push_devices order by id")


def failure(response, status, code):
    assert (response.status_code, response.json()["code"]) == (status, code), response.text
    assert response.json()["message"]


# --- access --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "method, path", [("GET", "/api/avisos/clave"), ("PUT", DEVICE), ("DELETE", DEVICE), ("POST", TEST)]
)
def test_without_a_session_the_database_is_not_opened(client, env, method, path):
    opened = forbid_database(env)
    failure(client.request(method, path, json=body()), 401, "no_access")
    assert opened == []


# --- the key -------------------------------------------------------------------------------------


def test_the_public_key_is_derived_from_the_private_one(api, key):
    expected = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    response = api.get("/api/avisos/clave")
    assert response.status_code == 200
    assert response.json() == {"publicKey": b64(expected)}


def test_key_generated_as_the_example_says_works(api, env):
    import secrets

    env.setenv("VAPID_PRIVATE_KEY", base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("="))
    assert len(api.get("/api/avisos/clave").json()["publicKey"]) == 87


def test_without_a_key_there_are_no_reminders(api, env, caplog):
    failure(api.get("/api/avisos/clave"), 503, "reminders_off")
    assert "VAPID_PRIVATE_KEY" not in caplog.text


@pytest.mark.parametrize("broken", ["no es una clave", "AAAA", "A" * 43, "ñ" * 43, b64(b"\xff" * 32)])
def test_malformed_key_is_logged_without_its_value(world, api, env, caplog, broken):
    env.setenv("VAPID_PRIVATE_KEY", broken)
    failure(api.get("/api/avisos/clave"), 503, "reminders_off")
    assert "VAPID_PRIVATE_KEY" in caplog.text and broken not in caplog.text
    failure(register(api), 503, "reminders_off")
    assert devices(world) == []


# --- register ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://web.push.apple.com/abc",
        "https://fcm.googleapis.com/fcm/send/abc:def",
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://wns2-par02p.notify.windows.com/w/?token=abc%2b",
        "https://WEB.Push.Apple.com/abc",
    ],
)
def test_known_services_are_accepted(world, api, endpoint):
    assert register(api, endpoint=endpoint).status_code == 204
    assert devices(world) == [(endpoint,)]


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://web.push.apple.com/abc",
        "HTTPS://web.push.apple.com/abc",
        "https://push.apple.com.malo.com/abc",
        "https://web.push.apple.com.malo.com/abc",
        "https://xpush.apple.com/abc",
        "https://push.apple.com/abc",
        "https://xfcm.googleapis.com/abc",
        "https://a.fcm.googleapis.com/abc",
        "https://googleapis.com/abc",
        "https://web.push.apple.com:443/abc",
        "https://web.push.apple.com:/abc",
        "https://alguien@web.push.apple.com/abc",
        "https://@web.push.apple.com/abc",
        "https://malo.com\\.push.apple.com/abc",
        "https://malo.com\\@web.push.apple.com/abc",
        "https://malo.com#.push.apple.com/abc",
        "https://malo.com?.push.apple.com/abc",
        "https://web.push.apple.com./abc",
        "https://web.push.apple\t.com/abc",
        " https://web.push.apple.com/abc",
        "https://web.push.apple.com/a b",
        "https://127.0.0.1/abc",
        "https://[::1]/abc",
        "https:///abc",
        "web.push.apple.com/abc",
        "",
        "https://web.push.apple.com/" + "a" * 2022,
    ],
)
def test_other_addresses_are_not_accepted(world, api, gates, endpoint):
    failure(register(api, endpoint=endpoint), 422, "invalid_request")
    assert devices(world) == []


def test_address_of_2048_characters_is_accepted(api, gates):
    prefix = "https://web.push.apple.com/"
    assert register(api, endpoint=prefix + "a" * (2048 - len(prefix))).status_code == 204


@pytest.mark.parametrize(
    "fields",
    [
        {"p256dh": b64(b"\x04" + b"k" * 63)},
        {"p256dh": b64(b"\x04" + b"k" * 65)},
        {"p256dh": b64(b"\x02" + b"k" * 64)},
        {"p256dh": "no es base64!"},
        {"p256dh": ""},
        {"auth": b64(b"a" * 15)},
        {"auth": b64(b"a" * 17)},
        {"auth": "ñ"},
        {"auth": None},
        {"timezone": "Marte/Olympus"},
        {"timezone": "America"},
        {"timezone": "../etc/passwd"},
        {"timezone": ""},
    ],
)
def test_broken_keys_and_zones_are_not_accepted(world, api, fields):
    failure(register(api, **fields), 422, "invalid_request")
    assert devices(world) == []


@pytest.mark.parametrize(
    "origin",
    [None, "null", "http://testserver", "https://testserver/", "https://otro.example", "https://testserver:443"],
)
def test_the_origin_must_be_the_requests_site(world, api, origin):
    failure(register(api, origin=origin), 403, "bad_origin")
    assert devices(world) == []


def test_the_host_comes_from_host_and_not_from_a_header_anyone_can_set(world, api):
    headers = {"Origin": "https://otro.example", "X-Forwarded-Host": "otro.example", "Forwarded": "host=otro.example"}
    failure(api.put(DEVICE, json=body(), headers=headers), 403, "bad_origin")


def test_registering_saves_the_device_plans_and_queues(world, api, gates):
    world.reminder(time_of_day="13:00")
    response = register(api)
    assert response.status_code == 204 and response.content == b""
    assert devices(world, "owner_id, p256dh, auth, timezone, origin, session_version, seen_at, gone_at") == [
        (world.owner, P256DH, AUTH, "Europe/Madrid", ORIGIN, 1, at("08:00"), None)
    ]
    madrid = at("09:00")  # 13:00 in Madrid
    assert [(r[1], r[2], r[4]) for r in world.rows()] == [("13:00", madrid, True)]
    assert gates.published == [(world.owner, madrid)]


def test_registering_again_updates_the_same_one(world, api, env):
    register(api)
    env.setattr(service, "utcnow", lambda: at("09:00"))
    new_auth = b64(b"b" * 16)
    assert register(api, auth=new_auth, timezone="America/Bogota").status_code == 204
    assert devices(world, "auth, timezone, seen_at") == [(new_auth, "America/Bogota", at("09:00"))]


def test_deactivated_subscription_is_not_registered_again(world, api, gates):
    register(api)
    world.run("update push_devices set gone_at = now()")
    failure(register(api, timezone="America/Bogota"), 410, "subscription_gone")
    assert devices(world, "timezone, gone_at is not null") == [("Europe/Madrid", True)]


def test_the_same_phone_with_another_account_moves_to_it_and_loses_its_sends(world, api, api_for):
    world.reminder(time_of_day="13:00")
    register(api)
    assert len(world.rows()) == 1
    other = api_for("beto")
    assert register(other).status_code == 204
    assert devices(world, "owner_id") == [(other.account.id,)]
    assert world.rows() == []


def test_if_the_account_closes_sessions_midway_it_is_not_registered(world, api, env):
    from server.accounts import store

    original = store.lock

    def revoked(conn, account_id):
        conn.execute("update accounts set session_version = 2")
        original(conn, account_id)

    env.setattr(store, "lock", revoked)
    failure(register(api), 401, "no_access")
    assert devices(world) == []


def test_if_planning_fails_nothing_is_left(world, api, env):
    def fail(*_):
        raise RuntimeError("broken plan")

    env.setattr(service, "plan_rows", fail)
    with pytest.raises(RuntimeError):
        register(api)
    assert devices(world) == []


def seed(world, count, seen=at("07:00")):
    for number in range(count):
        world.device(f"viejo{number:02d}")
        world.run(
            "update push_devices set seen_at = %s where endpoint = %s",
            [seen + timedelta(minutes=number), f"viejo{number:02d}"],
        )


def test_registering_the_11th_deletes_the_one_not_seen_for_longest(world, api, make_account):
    other = make_account("beto")
    world.device("ajeno", owner=other.id)
    world.run("update push_devices set seen_at = '2000-01-01'")
    seed(world, 9)
    register(api)  # the tenth: it gets in without pushing anyone out
    assert len(devices(world)) == 11
    register(api, endpoint=ENDPOINT + "-once")
    assert [e for (e,) in devices(world)] == [
        "ajeno", *[f"viejo{n:02d}" for n in range(1, 9)], ENDPOINT, ENDPOINT + "-once"
    ]


def test_the_newly_registered_one_is_not_deleted_even_if_it_looks_oldest(world, api):
    seed(world, 10, seen=at("12:00"))  # a clock running ahead
    register(api)
    assert [e for (e,) in devices(world)] == [*[f"viejo{n:02d}" for n in range(1, 10)], ENDPOINT]


def test_registering_passes_the_request_token_to_the_queue(api, env, key, broker, pg, monkeypatch):
    env.delenv("VERCEL_QUEUE_TOKEN")
    monkeypatch.setattr(service, "utcnow", lambda: at("08:00"))
    World(pg, api.account).reminder(time_of_day="13:00")
    token = oidc_token("put")
    response = api.put(DEVICE, json=body(), headers={"Origin": ORIGIN, "x-vercel-oidc-token": token})
    assert response.status_code == 204
    [(_, headers, _, _)] = broker.calls("POST")
    assert headers["authorization"] == f"Bearer {token}"


def test_syncing_passes_the_request_token_to_the_queue(api, env, key, broker, pg, monkeypatch):
    env.delenv("VERCEL_QUEUE_TOKEN")
    monkeypatch.setattr(service, "utcnow", lambda: at("08:00"))
    world = World(pg, api.account)
    world.device()
    world.reminder(time_of_day="13:00")
    world.plan()
    token = oidc_token("sync")
    response = api.post(
        "/api/sync", json={"schema": 1, "cursor": 0, "changes": []}, headers={"x-vercel-oidc-token": token}
    )
    assert response.status_code == 200
    [(_, headers, _, _)] = broker.calls("POST")
    assert headers["authorization"] == f"Bearer {token}"


# --- delete --------------------------------------------------------------------------------------


def test_delete_removes_only_your_own(world, api, api_for):
    register(api)
    other = api_for("beto")
    assert forget(other).status_code == 204
    assert devices(world) == [(ENDPOINT,)]
    assert forget(api).status_code == 204
    assert devices(world) == []
    assert forget(api).status_code == 204  # already gone


def test_the_address_goes_in_the_body(world, api):
    register(api)
    failure(api.delete(DEVICE, params={"endpoint": ENDPOINT}), 422, "invalid_request")
    assert devices(world) == [(ENDPOINT,)]


@pytest.mark.parametrize("path, method", [(DEVICE, "DELETE"), (TEST, "POST")])
def test_impossible_address_does_not_break(world, api, path, method):
    for endpoint in ["a\x00b", "a" * 2049, 3]:
        failure(api.request(method, path, json={"endpoint": endpoint}), 422, "invalid_request")


# --- test send -----------------------------------------------------------------------------------


def probe(client, endpoint=ENDPOINT):
    return client.post(TEST, json={"endpoint": endpoint})


def test_the_test_goes_only_to_the_requested_device(world, api, gates):
    register(api)
    register(api, endpoint=ENDPOINT + "-otro")
    response = probe(api)
    assert response.status_code == 204 and response.content == b""
    assert gates.tests == [(ENDPOINT, P256DH, AUTH, ORIGIN)]


def test_someone_elses_or_missing_device_gets_404(world, api, api_for, gates):
    register(api)
    failure(probe(api_for("beto")), 404, "not_found")
    failure(probe(api, ENDPOINT + "-nada"), 404, "not_found")
    assert gates.tests == []


def test_one_test_every_10_seconds(world, api, gates, env):
    register(api)
    assert probe(api).status_code == 204
    env.setattr(service, "utcnow", lambda: at("08:00") + timedelta(seconds=9))
    failure(probe(api), 429, "too_many")
    env.setattr(service, "utcnow", lambda: at("08:00") + timedelta(seconds=10))
    assert probe(api).status_code == 204
    assert len(gates.tests) == 2


def test_two_simultaneous_tests_send_only_one(world, api, gates):
    register(api)
    gates.delay = 0.3
    with ThreadPoolExecutor(2) as pool:
        codes = sorted(pool.map(lambda _: probe(api).status_code, range(2)))
    assert codes == [204, 429]
    assert len(gates.tests) == 1


def test_no_response_counts_as_sent(world, api, gates):
    register(api)
    gates.result = push.Result.NO_RESPONSE
    assert probe(api).status_code == 204


@pytest.mark.parametrize("result", [push.Result.RETRY, push.Result.REJECTED])
def test_if_it_could_not_be_sent_502(world, api, gates, result):
    register(api)
    gates.result = result
    failure(probe(api), 502, "push_failed")
    assert devices(world, "gone_at") == [(None,)]


def test_if_the_subscription_no_longer_exists_it_is_deactivated(world, api, gates):
    world.reminder(time_of_day="13:00")
    register(api)
    gates.result = push.Result.GONE
    failure(probe(api), 410, "subscription_gone")
    assert devices(world, "gone_at") == [(at("08:00"),)]
    assert set(world.states().values()) == {"skipped"}
    failure(probe(api), 410, "subscription_gone")
    assert len(gates.tests) == 1  # a deactivated one is not written to again


def test_without_a_key_no_test_is_sent(world, api, env, gates):
    register(api)
    env.delenv("VAPID_PRIVATE_KEY")
    failure(probe(api), 503, "reminders_off")
    assert gates.tests == []
