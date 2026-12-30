"""El lector de Anthropic, con el SDK de verdad y un transporte de mentira: nada sale a la red."""

import json
import os
import subprocess
import sys
from pathlib import Path

import httpx2
import pytest

from server.food_ai.anthropic_reader import AnthropicReader
from server.food_ai.client import ModelReply, ProviderError, get_reader
from server.food_ai.config import MODEL, request_params
from server.tests.conftest import ENV
from server.tests.jpegs import b64, jpeg

ROOT = Path(__file__).resolve().parents[2]
KEY = "clave-inventada-para-pruebas"
PHOTO = b64(jpeg(64, 48))

WORKSPACE_CAP = "You have reached your specified workspace API usage limits. You will regain access on 2027-01-01."
OWN_CAP = "You have reached your specified API usage limits. You will regain access on 2027-01-01."
NO_CREDIT = "Your credit balance is too low to access the Anthropic API."


def answer(*blocks, stop_reason="end_turn") -> httpx2.Response:
    return httpx2.Response(
        200,
        json={
            "id": "msg_de_prueba",
            "type": "message",
            "role": "assistant",
            "model": MODEL.name,
            "content": list(blocks) or [{"type": "text", "text": "{}"}],
            "stop_reason": stop_reason,
            "stop_sequence": None,
            "usage": {"input_tokens": 3200, "output_tokens": 200},
        },
    )


def failure(status: int, message: str = "algo falló") -> httpx2.Response:
    body = {"type": "error", "error": {"type": "un_error", "message": message}}
    return httpx2.Response(status, json=body)


def reader_for(handle) -> tuple[AnthropicReader, list]:
    """Un lector cuyas llamadas contesta `handle`, y la lista de los pedidos que salieron."""
    sent = []

    def transport(request):
        sent.append(request)
        return handle(request)

    http_client = httpx2.Client(transport=httpx2.MockTransport(transport))
    return AnthropicReader(KEY, http_client=http_client), sent


def error_kind(handle) -> str:
    """De qué clase es el error, comprobando que se llamó una sola vez y que no arrastra el original."""
    reader, sent = reader_for(handle)
    with pytest.raises(ProviderError) as raised:
        reader.read(PHOTO)
    assert len(sent) == 1
    assert (raised.value.__cause__, raised.value.__context__) == (None, None)
    return raised.value.kind


def test_el_pedido_que_sale():
    reader, sent = reader_for(lambda request: answer())
    reader.read(PHOTO)
    [request] = sent
    assert (request.method, request.url.path) == ("POST", "/v1/messages")
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert json.loads(request.content) == request_params(MODEL, PHOTO)
    assert set(request.extensions["timeout"].values()) == {25.0}


def test_la_respuesta():
    reader, _ = reader_for(lambda request: answer({"type": "text", "text": '{"a": 1}'}, stop_reason="max_tokens"))
    assert reader.read(PHOTO) == ModelReply("max_tokens", '{"a": 1}', 3200, 200)


def test_toma_el_texto_aunque_venga_un_bloque_de_razonamiento_antes():
    blocks = [
        {"type": "thinking", "thinking": "miro la foto", "signature": "firma"},
        {"type": "text", "text": '{"a":'},
        {"type": "text", "text": " 1}"},
    ]
    reader, _ = reader_for(lambda request: answer(*blocks))
    assert reader.read(PHOTO).text == '{"a": 1}'


@pytest.mark.parametrize(
    "status, message, kind",
    [
        (400, WORKSPACE_CAP, "month_cap"),
        (400, OWN_CAP, "month_cap"),
        (400, NO_CREDIT, "unavailable"),
        (400, "max_tokens: too large", "failed"),
        (401, "invalid x-api-key", "unavailable"),
        (402, "billing", "unavailable"),
        (403, "forbidden", "unavailable"),
        (404, "model not found", "unavailable"),
        (429, "rate limit", "failed"),
        (529, "overloaded", "failed"),
        (500, "internal", "failed"),
    ],
)
def test_errores(status, message, kind):
    assert error_kind(lambda request: failure(status, message)) == kind


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, text="no es json"),
        httpx2.Response(400, json=["otra forma"]),
        httpx2.Response(400, json={"error": "otra forma"}),
        httpx2.Response(400, json={"error": {"message": None}}),
    ],
)
def test_un_400_sin_la_forma_de_siempre_es_una_falla(response):
    assert error_kind(lambda request: response) == "failed"


def test_el_tope_de_gasto_de_la_cuenta_es_tope_del_mes():
    details = {"error_code": "enforced_spend_limit_reached"}
    body = {"type": "error", "error": {"type": "rate_limit_error", "message": "tope", "details": details}}
    assert error_kind(lambda request: httpx2.Response(429, json=body)) == "month_cap"


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(429, text="no es json"),
        httpx2.Response(429, json=["otra forma"]),
        httpx2.Response(429, json={"error": "otra forma"}),
        httpx2.Response(429, json={"error": {"details": None}}),
        httpx2.Response(429, json={"error": {"details": "otra forma"}}),
        httpx2.Response(429, json={"error": {"details": {"error_code": "otro"}}}),
    ],
)
def test_un_429_sin_ese_codigo_es_una_falla(response):
    assert error_kind(lambda request: response) == "failed"


@pytest.mark.parametrize("error", [httpx2.ReadTimeout, httpx2.ConnectError])
def test_demora_y_corte_son_inciertos(error):
    def handle(request):
        raise error("se cortó", request=request)

    assert error_kind(handle) == "uncertain"


def test_una_respuesta_ilegible_es_incierta():
    headers = {"content-type": "application/json"}
    assert error_kind(lambda request: httpx2.Response(200, content=b"{cortada", headers=headers)) == "uncertain"


# Lee una etiqueta bien y otra con error, en un proceso donde el SDK se importa con `ANTHROPIC_LOG` ya puesta.
DEBUG_SCRIPT = f"""
from server.food_ai.client import ProviderError
from server.tests.test_food_ai_anthropic import PHOTO, answer, failure, reader_for

for response in (answer(), failure(500)):
    reader, sent = reader_for(lambda request: response)
    try:
        reader.read(PHOTO)
    except ProviderError:
        pass
    assert len(sent) == 1
print("listo")
"""


def run_python(code: str, **variables) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC_")}
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, env=clean | variables, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    return result


def test_con_ANTHROPIC_LOG_debug_no_se_registra_el_pedido():
    result = run_python(DEBUG_SCRIPT, ANTHROPIC_LOG="debug")
    output = result.stdout + result.stderr
    assert "listo" in output
    assert PHOTO not in output
    assert KEY not in output


@pytest.mark.parametrize("value", [None, "", "   "])
def test_get_reader_sin_clave_o_en_blanco_es_None(monkeypatch, value):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    if value is not None:
        monkeypatch.setenv("ANTHROPIC_API_KEY", value)
    assert get_reader() is None


def test_get_reader_con_clave(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", KEY)
    reader = get_reader()
    assert isinstance(reader, AnthropicReader)
    assert reader.model is MODEL


@pytest.mark.parametrize("variables", [{}, {"ANTHROPIC_API_KEY": KEY}])
def test_arrancar_la_app_no_carga_el_sdk(variables):
    result = run_python('import sys, server.app; print("anthropic" in sys.modules)', **ENV, **variables)
    assert result.stdout.strip() == "False"
