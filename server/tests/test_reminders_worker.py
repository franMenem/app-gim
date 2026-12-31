"""`api/cola.py` as Vercel calls it: a request with the `ce-*` headers. The queue is a local server."""

import asyncio
import json
import logging
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from api.cola import app
from server.reminders import push, service

from .test_reminders_queue import oidc_token
from .test_reminders_service import World, at

GROUP = "api_Scola_Dpy"


@pytest.fixture
def queue_client(env):
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


def deliver_message(client, message, group=GROUP, headers=None, raw=None, deadline=timedelta(minutes=5)):
    now = datetime.now(UTC)
    return client.post(
        "/api/cola",
        content=raw if raw is not None else json.dumps(message).encode(),
        headers={
            "content-type": "application/json",
            "ce-type": "com.vercel.queue.v2beta",
            "ce-vqsqueuename": "avisos",
            "ce-vqsconsumergroup": group,
            "ce-vqsmessageid": "m-1",
            "ce-vqsreceipthandle": "recibo-1",
            "ce-vqsdeliverycount": "1",
            "ce-vqscreatedat": now.isoformat(),
            "ce-vqsvisibilitydeadline": (now + deadline).isoformat(),
            "ce-vqsregion": "gru1",
            **(headers or {}),
        },
    )


def acked(broker) -> bool:
    return bool(broker.calls("DELETE"))


def delays(broker) -> list:
    return [body["visibilityTimeoutSeconds"] for _, _, body, _ in broker.calls("PATCH")]


@pytest.fixture
def seen(monkeypatch):
    """What reaches our code, without a database."""
    calls = []

    class Fake:
        result = None
        error = None

        def deliver(self, conn, owner_id, moment):
            calls.append(("deliver", owner_id, moment, conn.autocommit))
            try:
                asyncio.get_running_loop()
                calls.append("en el bucle de eventos")
            except RuntimeError:
                pass
            if self.error:
                raise self.error
            return self.result

        def run_all(self, conn, now):
            calls.append(("run_all", conn.autocommit))

    fake = Fake()
    fake.calls = calls
    monkeypatch.setattr(service, "deliver", fake.deliver)
    monkeypatch.setattr(service, "run_all", fake.run_all)
    return fake


@pytest.fixture
def database(env, pg):
    env.setenv("DATABASE_URL", pg)


def message(moment="2026-12-21T12:00:00.000Z", owner="cuenta"):
    return {"owner": owner, "at": moment}


def test_message_reaches_delivery_outside_the_loop_and_is_acknowledged(queue_client, broker, seen, database):
    assert deliver_message(queue_client, message()).status_code == 200
    assert seen.calls == [("deliver", "cuenta", datetime(2026, 12, 21, 12, 0, tzinfo=UTC), True)]
    assert acked(broker) and delays(broker) == []


def test_scheduled_message_runs_the_full_run(queue_client, broker, seen, database):
    assert deliver_message(queue_client, {"scheduleId": "avisos-plan"}).status_code == 200
    assert seen.calls == [("run_all", True)]
    assert acked(broker)


def test_if_something_is_left_it_asks_for_redelivery(queue_client, broker, seen, database):
    seen.result = 600
    assert deliver_message(queue_client, message()).status_code == 200
    assert delays(broker) == [600] and not acked(broker)


def test_the_requested_delay_does_not_exceed_what_the_queue_allows(queue_client, broker, seen, database):
    seen.result = 7200
    assert deliver_message(queue_client, message()).status_code == 200
    assert delays(broker) == [3600] and not acked(broker)


def test_unexpected_failure_is_redelivered(queue_client, broker, seen, database, caplog):
    seen.error = RuntimeError("detalle privado")
    assert deliver_message(queue_client, message()).status_code == 200
    assert delays(broker) == [60] and not acked(broker)
    assert "RuntimeError" in caplog.text and "detalle privado" not in caplog.text


def test_with_the_database_down_the_message_is_redelivered(queue_client, broker, caplog):
    for body in [message(), {"scheduleId": "avisos-plan"}]:
        broker.requests.clear()
        with pytest.MonkeyPatch.context() as patch:
            patch.setenv("VAPID_PRIVATE_KEY", "x")
            assert deliver_message(queue_client, body).status_code == 200
        assert delays(broker) == [60] and not acked(broker)


@pytest.mark.parametrize(
    "body",
    [
        None,
        "secreto",
        ["secreto"],
        {},
        {"owner": "secreto"},
        {"owner": 3, "at": "2026-12-21T12:00:00.000Z"},
        {"owner": "", "at": "2026-12-21T12:00:00.000Z"},
        {"owner": "se\x00creto", "at": "2026-12-21T12:00:00.000Z"},
        {"owner": "secreto", "at": "ayer"},
        {"owner": "secreto", "at": "2026-12-21T12:00:00"},
    ],
)
def test_malformed_message_is_logged_without_its_content_and_dropped(queue_client, broker, seen, caplog, body):
    caplog.set_level(logging.INFO, logger="server")
    assert deliver_message(queue_client, body).status_code == 200
    assert seen.calls == [] and acked(broker)
    assert "mal formado" in caplog.text
    assert "secreto" not in caplog.text and "creto" not in caplog.text


def test_with_another_group_it_is_rejected(queue_client, broker, seen):
    assert deliver_message(queue_client, message(), group="server_Dreminders_Dworker_Dhandle").status_code == 500
    assert seen.calls == [] and not acked(broker)


def test_the_message_lease_is_renewed_for_longer_than_the_run(queue_client, broker, seen, database, monkeypatch):
    def slow(conn, owner_id, moment):
        time.sleep(1)

    monkeypatch.setattr(service, "deliver", slow)
    assert deliver_message(queue_client, message(), deadline=timedelta(seconds=5)).status_code == 200
    assert delays(broker) and min(delays(broker)) >= 300
    assert acked(broker)


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json", "/", "/api/cola"])
def test_exposes_nothing_else(queue_client, path):
    assert queue_client.get(path).status_code in (404, 405)


def test_the_full_run_queues_with_the_token_the_request_brings(queue_client, broker, env, pg, make_account):
    env.delenv("VERCEL_QUEUE_TOKEN")
    env.setenv("VAPID_PRIVATE_KEY", "clave de mentira: acá no se firma nada")
    env.setattr(service, "utcnow", lambda: at("08:00"))
    env.setattr(push, "send", lambda *a, **k: push.Result.SENT)
    world = World(pg, make_account())
    world.device()
    world.reminder(time_of_day="13:00")
    token = oidc_token("corrida")
    response = deliver_message(queue_client, {"scheduleId": "avisos-plan"}, headers={"x-vercel-oidc-token": token})
    assert response.status_code == 200
    [(_, headers, body, _)] = broker.calls("POST")
    assert body == {"owner": world.owner, "at": "2026-12-21T16:00:00.000Z"}
    assert headers["authorization"] == f"Bearer {token}"
    assert acked(broker)
