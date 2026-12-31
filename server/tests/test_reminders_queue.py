"""The gateway to the queue, against a local server acting as Vercel Queues."""

import base64
import json
import time
from datetime import UTC, datetime, timedelta

import pytest
from vercel.headers import get_headers

from server.reminders import queue

NOW = datetime(2026, 12, 21, 11, 0, tzinfo=UTC)


def sent(broker):
    path, headers, body, _ = broker.requests[-1]
    assert "avisos" in path
    return headers, body


def test_publica_con_la_demora_redondeada_para_arriba_y_guarda_hasta_3_horas_despues(broker):
    queue.publish("cuenta", NOW + timedelta(minutes=1), NOW + timedelta(milliseconds=100), timeout=3)
    headers, body = sent(broker)
    assert body == {"owner": "cuenta", "at": "2026-12-21T11:01:00.000Z"}
    assert headers["vqs-delay-seconds"] == "60"
    assert headers["vqs-retention-seconds"] == str(3 * 3600 + 60)
    assert headers["vqs-idempotency-key"] == "cuenta:2026-12-21T11:01:00.000Z"


def test_una_hora_ya_pasada_va_sin_demora_y_no_se_descarta_por_repetida(broker):
    queue.publish("cuenta", NOW - timedelta(hours=1), NOW, timeout=3)
    headers, _ = sent(broker)
    assert headers.get("vqs-delay-seconds", "0") == "0"
    assert headers["vqs-retention-seconds"] == str(2 * 3600)
    # with the same key as the already handled message for that time, the queue would drop it
    assert headers["vqs-idempotency-key"] != "cuenta:2026-12-21T10:00:00.000Z"


def test_un_mensaje_repetido_cuenta_como_publicado(broker):
    broker.status = 409
    queue.publish("cuenta", NOW + timedelta(minutes=1), NOW, timeout=3)


def test_una_falla_de_la_cola_se_avisa_a_quien_llama(broker):
    broker.status = 500
    with pytest.raises(Exception):
        queue.publish("cuenta", NOW + timedelta(minutes=1), NOW, timeout=3)


def oidc_token(label: str) -> str:
    """A token shaped like Vercel's; it is not signed and is of no use outside."""
    parts = [{"alg": "none"}, {"exp": int(time.time()) + 3600, "sub": label}]
    return ".".join(base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") for p in parts) + ".x"


def test_el_token_del_pedido_llega_a_la_cola_y_no_queda_para_el_siguiente(broker, env):
    env.delenv("VERCEL_QUEUE_TOKEN")
    token = oidc_token("pedido")
    with queue.request_headers({"x-vercel-oidc-token": token}):
        queue.publish("cuenta", NOW + timedelta(minutes=1), NOW, timeout=3)
    assert sent(broker)[0]["authorization"] == f"Bearer {token}"
    assert get_headers() is None
