"""The Anthropic reader, with the real SDK and a fake transport: nothing goes out to the network."""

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
KEY = "made-up-test-key"
PHOTO = b64(jpeg(64, 48))

WORKSPACE_CAP = "You have reached your specified workspace API usage limits. You will regain access on 2027-01-01."
OWN_CAP = "You have reached your specified API usage limits. You will regain access on 2027-01-01."
NO_CREDIT = "Your credit balance is too low to access the Anthropic API."


def answer(*blocks, stop_reason="end_turn") -> httpx2.Response:
    return httpx2.Response(
        200,
        json={
            "id": "msg_test",
            "type": "message",
            "role": "assistant",
            "model": MODEL.name,
            "content": list(blocks) or [{"type": "text", "text": "{}"}],
            "stop_reason": stop_reason,
            "stop_sequence": None,
            "usage": {"input_tokens": 3200, "output_tokens": 200},
        },
    )


def failure(status: int, message: str = "something failed") -> httpx2.Response:
    body = {"type": "error", "error": {"type": "an_error", "message": message}}
    return httpx2.Response(status, json=body)


def reader_for(handle) -> tuple[AnthropicReader, list]:
    """A reader whose calls `handle` answers, and the list of the requests that went out."""
    sent = []

    def transport(request):
        sent.append(request)
        return handle(request)

    http_client = httpx2.Client(transport=httpx2.MockTransport(transport))
    return AnthropicReader(KEY, http_client=http_client), sent


def error_kind(handle) -> str:
    """What kind the error is, checking that only one call was made and that it does not carry the original."""
    reader, sent = reader_for(handle)
    with pytest.raises(ProviderError) as raised:
        reader.read(PHOTO)
    assert len(sent) == 1
    assert (raised.value.__cause__, raised.value.__context__) == (None, None)
    return raised.value.kind


def test_the_request_that_goes_out():
    reader, sent = reader_for(lambda request: answer())
    reader.read(PHOTO)
    [request] = sent
    assert (request.method, request.url.path) == ("POST", "/v1/messages")
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert json.loads(request.content) == request_params(MODEL, PHOTO)
    assert set(request.extensions["timeout"].values()) == {25.0}


def test_the_response():
    reader, _ = reader_for(lambda request: answer({"type": "text", "text": '{"a": 1}'}, stop_reason="max_tokens"))
    assert reader.read(PHOTO) == ModelReply("max_tokens", '{"a": 1}', 3200, 200)


def test_takes_the_text_even_if_a_thinking_block_comes_first():
    blocks = [
        {"type": "thinking", "thinking": "looking at the photo", "signature": "signature"},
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
def test_errors(status, message, kind):
    assert error_kind(lambda request: failure(status, message)) == kind


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(400, text="not json"),
        httpx2.Response(400, json=["another shape"]),
        httpx2.Response(400, json={"error": "another shape"}),
        httpx2.Response(400, json={"error": {"message": None}}),
    ],
)
def test_a_400_without_the_usual_shape_is_a_failure(response):
    assert error_kind(lambda request: response) == "failed"


def test_the_account_spend_limit_is_the_monthly_cap():
    details = {"error_code": "enforced_spend_limit_reached"}
    body = {"type": "error", "error": {"type": "rate_limit_error", "message": "cap", "details": details}}
    assert error_kind(lambda request: httpx2.Response(429, json=body)) == "month_cap"


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(429, text="not json"),
        httpx2.Response(429, json=["another shape"]),
        httpx2.Response(429, json={"error": "another shape"}),
        httpx2.Response(429, json={"error": {"details": None}}),
        httpx2.Response(429, json={"error": {"details": "another shape"}}),
        httpx2.Response(429, json={"error": {"details": {"error_code": "other"}}}),
    ],
)
def test_a_429_without_that_code_is_a_failure(response):
    assert error_kind(lambda request: response) == "failed"


@pytest.mark.parametrize("error", [httpx2.ReadTimeout, httpx2.ConnectError])
def test_timeout_and_dropped_connection_are_uncertain(error):
    def handle(request):
        raise error("connection dropped", request=request)

    assert error_kind(handle) == "uncertain"


def test_an_unreadable_response_is_uncertain():
    headers = {"content-type": "application/json"}
    assert error_kind(lambda request: httpx2.Response(200, content=b"{truncated", headers=headers)) == "uncertain"


# Reads one label fine and another with an error, in a process that imports the SDK with `ANTHROPIC_LOG` already set.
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
print("done")
"""


def run_python(code: str, **variables) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC_")}
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, env=clean | variables, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    return result


def test_with_ANTHROPIC_LOG_debug_the_request_is_not_logged():
    result = run_python(DEBUG_SCRIPT, ANTHROPIC_LOG="debug")
    output = result.stdout + result.stderr
    assert "done" in output
    assert PHOTO not in output
    assert KEY not in output


@pytest.mark.parametrize("value", [None, "", "   "])
def test_get_reader_without_a_key_or_blank_is_None(monkeypatch, value):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    if value is not None:
        monkeypatch.setenv("ANTHROPIC_API_KEY", value)
    assert get_reader() is None


def test_get_reader_with_a_key(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", KEY)
    reader = get_reader()
    assert isinstance(reader, AnthropicReader)
    assert reader.model is MODEL


@pytest.mark.parametrize("variables", [{}, {"ANTHROPIC_API_KEY": KEY}])
def test_starting_the_app_does_not_load_the_sdk(variables):
    result = run_python('import sys, server.app; print("anthropic" in sys.modules)', **ENV, **variables)
    assert result.stdout.strip() == "False"
