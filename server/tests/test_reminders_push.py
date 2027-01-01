"""The gateway to Apple: only the network is replaced, with a local server, and the message is decrypted."""

import base64
import json
import logging
import os
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import http_ece
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from py_vapid import Vapid

from server.reminders import push

ORIGIN = "https://gimnasio.example"
SECRET_PATH = "/envio/secreto-del-telefono"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def public_bytes(key) -> bytes:
    return key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


class Phone:
    def __init__(self):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.auth = os.urandom(16)


@pytest.fixture
def vapid(env):
    key = ec.generate_private_key(ec.SECP256R1())
    env.setenv("VAPID_PRIVATE_KEY", b64(key.private_numbers().private_value.to_bytes(32, "big")))
    return key


@pytest.fixture
def apple():
    class Apple:
        answer = 201  # a code, "silencio" (no answer) or "corta" (cuts off)
        requests: list = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["content-length"]))
            Apple.requests.append((self.path, {k.lower(): v for k, v in self.headers.items()}, body))
            if Apple.answer == "silencio":
                time.sleep(1)
            if Apple.answer in ("silencio", "corta"):
                self.close_connection = True
                return
            self.send_response(Apple.answer)
            self.send_header("location", "/otro-lado")
            self.send_header("content-length", "0")
            self.end_headers()

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    Apple.url = f"http://127.0.0.1:{server.server_port}{SECRET_PATH}"
    yield Apple
    server.shutdown()
    server.server_close()


def send(url, phone=None, **fields):
    phone = phone or Phone()
    values = {"name": "Creatina 5 g", "reminder_id": "a1", "day": "2026-12-21", "time_of_day": "09:00", "ttl": 7200, **fields}
    return push.send(url, b64(public_bytes(phone.key)), b64(phone.auth), ORIGIN, **values)


def test_the_message_is_declarative_encrypted_and_signed(vapid, apple):
    phone = Phone()
    before = time.time()
    result = send(apple.url, phone, reminder_id="un id/raro?&#ñ", ttl=5400)
    assert result is push.Result.SENT
    [(path, headers, body)] = apple.requests
    assert path == SECRET_PATH
    plain = http_ece.decrypt(body, private_key=phone.key, auth_secret=phone.auth, version="aes128gcm")
    assert json.loads(plain) == {
        "web_push": 8030,
        "notification": {
            "title": "Creatina 5 g",
            "body": "Tocá para marcarlo como tomado.",
            "navigate": f"{ORIGIN}/avisos?aviso=un%20id%2Fraro%3F%26%23%C3%B1&dia=2026-12-21&hora=09:00",
        },
    }
    assert headers["ttl"] == "5400"
    assert headers["urgency"] == "high"
    assert headers["content-encoding"] == "aes128gcm"
    scheme, _, rest = headers["authorization"].partition(" ")
    parts = dict(part.split("=", 1) for part in rest.split(","))
    claims = json.loads(unb64(parts["t"].split(".")[1]))
    assert scheme == "vapid"
    assert claims["sub"] == ORIGIN
    assert claims["aud"] == apple.url.removesuffix(SECRET_PATH)
    assert before < claims["exp"] <= before + 24 * 3600
    assert unb64(parts["k"]) == public_bytes(vapid)
    assert Vapid.verify(headers["authorization"])


def test_the_test_notification_opens_reminders(vapid, apple):
    phone = Phone()
    result = push.send_test(apple.url, b64(public_bytes(phone.key)), b64(phone.auth), ORIGIN)
    assert result is push.Result.SENT
    [(_, headers, body)] = apple.requests
    plain = http_ece.decrypt(body, private_key=phone.key, auth_secret=phone.auth, version="aes128gcm")
    assert json.loads(plain) == {
        "web_push": 8030,
        "notification": {
            "title": "Aviso de prueba",
            "body": "Así te van a llegar los avisos.",
            "navigate": f"{ORIGIN}/avisos",
        },
    }
    assert headers["urgency"] == "high"
    assert headers["ttl"] == "300"


@pytest.mark.parametrize(
    "status, expected",
    [
        (200, "SENT"), (201, "SENT"), (204, "SENT"),
        (404, "GONE"), (410, "GONE"),
        (429, "RETRY"), (500, "RETRY"), (503, "RETRY"),
        (400, "REJECTED"), (403, "REJECTED"), (413, "REJECTED"),
        (301, "REJECTED"), (302, "REJECTED"), (307, "REJECTED"), (308, "REJECTED"),
    ],
)
def test_what_apple_answers(vapid, apple, status, expected):
    apple.answer = status
    assert send(apple.url) is push.Result[expected]
    assert [path for path, _, _ in apple.requests] == [SECRET_PATH]  # does not follow redirects


def test_a_response_that_never_arrives_differs_from_failing_to_connect(vapid, apple, monkeypatch):
    monkeypatch.setattr(push, "TIMEOUT", 0.2)
    apple.answer = "silencio"
    assert send(apple.url) is push.Result.NO_RESPONSE
    apple.answer = "corta"  # requests calls it ConnectionError, but the request has already gone out
    assert send(apple.url) is push.Result.NO_RESPONSE


def test_if_it_could_not_connect_it_is_retried(vapid, apple):
    with socket.socket() as closed:
        closed.bind(("127.0.0.1", 0))
        port = closed.getsockname()[1]
    assert send(f"http://127.0.0.1:{port}{SECRET_PATH}") is push.Result.RETRY
    # the TLS handshake fails: the request never went out
    assert send(apple.url.replace("http://", "https://")) is push.Result.RETRY


def test_broken_phone_key_is_rejected(vapid, apple):
    assert push.send(apple.url, "no-es-una-clave", "tampoco", ORIGIN, name="x", reminder_id="a", day="2026-12-21", time_of_day="09:00", ttl=1) is push.Result.REJECTED
    assert apple.requests == []


def test_neither_the_address_nor_the_name_is_ever_logged(vapid, apple, caplog):
    caplog.set_level(logging.INFO)
    phone = Phone()
    for answer in [201, 400, 410, 500, "corta"]:
        apple.answer = answer
        send(apple.url, phone, name="Nombre privado")
    send("http://127.0.0.1:1" + SECRET_PATH, phone, name="Nombre privado")
    for secret in ["secreto-del-telefono", "Nombre privado", b64(phone.auth), b64(public_bytes(phone.key))]:
        assert secret not in caplog.text


def test_rejection_is_logged_with_its_code(vapid, apple, caplog):
    apple.answer = 403
    send(apple.url)
    assert "403" in caplog.text


def test_without_a_key_it_is_not_enabled(env):
    assert not push.enabled()
    env.setenv("VAPID_PRIVATE_KEY", "  ")
    assert not push.enabled()
    env.setenv("VAPID_PRIVATE_KEY", "x")
    assert push.enabled()


def opened(apple, phone):
    [(_, _, body)] = apple.requests
    return json.loads(http_ece.decrypt(body, private_key=phone.key, auth_secret=phone.auth, version="aes128gcm"))["notification"]


def test_with_a_dose_the_body_states_it(vapid, apple):
    phone = Phone()
    assert send(apple.url, phone, dose="5 g", time_of_day="21:00") is push.Result.SENT
    notification = opened(apple, phone)
    assert notification["body"] == "5 g. Tocá para marcarlo como tomado."
    assert notification["navigate"] == f"{ORIGIN}/avisos?aviso=a1&dia=2026-12-21&hora=21:00"


@pytest.mark.parametrize(
    "days, empty, body",
    [
        (3, False, "Te queda para 3 días. Comprá más."),
        (1, False, "Te queda para 1 día. Comprá más."),
        (0, False, "Te queda para menos de un día. Comprá más."),
        (0, True, "No queda nada, según la cuenta."),
    ],
)
def test_the_purchase_notification(vapid, apple, days, empty, body):
    phone = Phone()
    result = push.send_stock(
        apple.url, b64(public_bytes(phone.key)), b64(phone.auth), ORIGIN,
        name="Creatina", reminder_id="un/id", days=days, empty=empty, ttl=60,
    )
    assert result is push.Result.SENT
    assert opened(apple, phone) == {"title": "Creatina", "body": body, "navigate": f"{ORIGIN}/avisos/un%2Fid/stock"}


@pytest.mark.parametrize(
    "amount, unit, text",
    [(5.0, "g", "5 g"), (2.25, "ml", "2,25 ml"), (1.0, "comprimidos", "1 comprimido"), (2.0, "cápsulas", "2 cápsulas"),
     (1.0, "cápsulas", "1 cápsula"), (1500.0, "gotas", "1.500 gotas"), (0.5, "sobres", "0,5 sobres")],
)
def test_the_dose_is_written_as_in_the_app(amount, unit, text):
    assert push.format_dose(amount, unit) == text
