"""La puerta a la cola, contra un servidor local que hace de Vercel Queues."""

import json
import threading
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from server.reminders import queue

NOW = datetime(2026, 12, 21, 11, 0, tzinfo=UTC)


@pytest.fixture
def broker(env):
    class Broker:
        status = 201
        requests: list = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["content-length"]))
            Broker.requests.append((self.path, {k.lower(): v for k, v in self.headers.items()}, json.loads(body)))
            answer = json.dumps({"messageId": "m1"}).encode()
            self.send_response(Broker.status)
            self.send_header("content-length", str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env.setenv("VERCEL_QUEUE_BASE_URL", f"http://127.0.0.1:{server.server_port}")
    env.setenv("VERCEL_QUEUE_TOKEN", "token-de-prueba")
    env.setenv("VERCEL_REGION", "gru1")
    env.setenv("VERCEL_DEPLOYMENT_ID", "dpl_prueba")
    yield Broker
    server.shutdown()
    server.server_close()


def sent(broker):
    path, headers, body = broker.requests[-1]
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
    # con la misma clave que el mensaje ya atendido de esa hora, la cola lo tiraría
    assert headers["vqs-idempotency-key"] != "cuenta:2026-12-21T10:00:00.000Z"


def test_un_mensaje_repetido_cuenta_como_publicado(broker):
    broker.status = 409
    queue.publish("cuenta", NOW + timedelta(minutes=1), NOW, timeout=3)


def test_una_falla_de_la_cola_se_avisa_a_quien_llama(broker):
    broker.status = 500
    with pytest.raises(Exception):
        queue.publish("cuenta", NOW + timedelta(minutes=1), NOW, timeout=3)
