"""The route that reads the label, with a fake reader: no test calls a model. Made-up data."""

import json
import logging

import pytest

from server.db import connect
from server.food_ai import usage
from server.food_ai.client import ModelReply, ProviderError, get_reader
from server.food_ai.config import HAIKU

from .conftest import enter
from .jpegs import b64, jpeg

PHOTO = b64(jpeg(800, 600))
UNREADABLE = "No pudimos leer la tabla. Probá con más luz y de frente, o cargala a mano."
READ_FAILED = "No se pudo leer la foto. Probá de nuevo o cargala a mano."


def label_text(**fields) -> str:
    """What the model would write."""
    empty = {"kcal": None, "kj": None, "protein": None, "carbs": None, "fat": None}
    reading = {
        "is_nutrition_table": True,
        "name": "Galletitas de ejemplo",
        "portion_size": 30,
        "portion_unit": "g",
        "hundred_unit": "g",
        "per_portion": {**empty, "kcal": 135, "protein": 2},
        "per_100": {**empty, "kcal": 450, "protein": 7},
    }
    return json.dumps({**reading, **fields})


class FakeReader:
    """Records each photo and answers `reply`, or raises `error`."""

    model = HAIKU  # not `MODEL`: changing models does not break the expected costs

    def __init__(self):
        self.calls: list[str] = []
        self.reply = ModelReply("end_turn", label_text(), 3200, 200)
        self.error: Exception | None = None
        self.during = None  # what runs while it "answers"

    def read(self, jpeg_b64: str) -> ModelReply:
        self.calls.append(jpeg_b64)
        if self.during:
            self.during()
        if self.error:
            raise self.error
        return self.reply


@pytest.fixture
def reader(client):
    fake = FakeReader()
    client.app.dependency_overrides[get_reader] = lambda: fake
    yield fake
    client.app.dependency_overrides.pop(get_reader, None)


@pytest.fixture
def boss(client, make_account):
    return enter(client, make_account("duena", owner=True))


def read(test_client, image: str = PHOTO):
    return test_client.post("/api/food-ai/label", json={"image": image})


def rows(url: str) -> list[tuple]:
    with connect(url) as conn:
        return conn.execute("select feature, model, cost_micro_usd, state from ai_usage order by id").fetchall()


def test_reads_and_records_the_real_cost(boss, reader, pg):
    response = read(boss)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "name": "Galletitas de ejemplo",
        "basis": "portion",
        "measure": "g",
        "portion": 30,
        "kcal": 135,
        "protein": 2,
        "mismatch": False,
    }
    assert reader.calls == [PHOTO]
    assert rows(pg) == [("label", "claude-haiku-5-5", 420, "settled")]
    with connect(pg) as conn:
        assert conn.execute("select owner_id from ai_usage").fetchall() == [(boss.account.id,)]


def test_without_a_session_401_and_not_the_owner_403(client, reader, make_account, pg):
    account = make_account("otra")
    assert read(client).status_code == 401
    enter(client, account)
    response = read(client)
    assert (response.status_code, response.json()["code"]) == (403, "not_owner")
    assert (reader.calls, rows(pg)) == ([], [])


def test_without_a_key_503_without_reserving(boss, pg):
    response = read(boss)
    assert (response.status_code, response.json()) == (
        503,
        {"code": "unavailable", "message": "La lectura de fotos no está disponible. Cargala a mano."},
    )
    assert rows(pg) == []


@pytest.mark.parametrize(
    "image, status", [("not base64!", 422), (b64(jpeg(1601, 100)), 422), ("A" * 2_000_004, 413)]
)
def test_an_invalid_photo_does_not_reserve(boss, reader, pg, image, status):
    assert read(boss, image).status_code == status
    assert (reader.calls, rows(pg)) == ([], [])


def test_a_request_without_a_photo_is_invalid(boss, reader, pg):
    response = boss.post("/api/food-ai/label", json={})
    assert (response.status_code, response.json()["code"]) == (422, "invalid_request")
    assert (reader.calls, rows(pg)) == ([], [])


def test_at_the_cap_the_model_is_not_called(boss, reader, pg):
    with connect(pg) as conn:
        conn.execute(
            "insert into ai_usage (feature, month, model, cost_micro_usd, state) "
            "select 'label', to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM'), 'm', 0, 'settled' "
            "from generate_series(1, 100)"
        )
    response = read(boss)
    assert (response.status_code, response.json()["code"]) == (429, "month_cap")
    assert reader.calls == []


@pytest.mark.parametrize(
    "error, status, code, row",
    [
        (ProviderError("month_cap"), 429, "month_cap", (0, "released")),
        (ProviderError("unavailable"), 503, "unavailable", (0, "released")),
        (ProviderError("failed"), 502, "read_failed", (0, "released")),
        (ProviderError("uncertain"), 502, "read_failed", (1_200, "reserved")),
        (RuntimeError("it broke"), 502, "read_failed", (1_200, "reserved")),
    ],
)
def test_provider_errors(boss, reader, pg, error, status, code, row):
    reader.error = error
    response = read(boss)
    assert (response.status_code, response.json()["code"]) == (status, code)
    assert [saved[2:] for saved in rows(pg)] == [row]


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens", "schema_enforcement_failed", None])
def test_without_end_turn_it_is_not_read(boss, reader, pg, stop_reason):
    reader.reply = ModelReply(stop_reason, label_text(), 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()) == (502, {"code": "read_failed", "message": READ_FAILED})
    assert [saved[2:] for saved in rows(pg)] == [(420, "settled")]


@pytest.mark.parametrize("text", ["", "not json", "[]", "{}"])
def test_broken_response(boss, reader, pg, text):
    reader.reply = ModelReply("end_turn", text, 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()["code"]) == (502, "read_failed")
    assert [saved[2:] for saved in rows(pg)] == [(420, "settled")]


def test_it_is_not_a_table(boss, reader):
    reader.reply = ModelReply("end_turn", label_text(is_nutrition_table=False), 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()) == (422, {"code": "unreadable", "message": UNREADABLE})


def test_the_call_is_made_outside_the_transaction(boss, reader, pg):
    seen = []

    def look():
        with connect(pg) as conn:  # another connection: it only sees what is already committed
            seen.append(conn.execute("select state from ai_usage").fetchall())
            seen.append(conn.execute("select pg_try_advisory_xact_lock(3, 0)").fetchone()[0])

    reader.during = look
    assert read(boss).status_code == 200
    assert seen == [[("reserved",)], True]


def fail_to_settle(*_):
    raise RuntimeError("SECRET-" + PHOTO)


def test_if_settling_fails_the_reading_is_still_returned_and_the_reservation_stays(boss, reader, pg, monkeypatch):
    monkeypatch.setattr(usage, "settle", fail_to_settle)
    response = read(boss)
    assert (response.status_code, response.json()["kcal"]) == (200, 135)
    assert [saved[2:] for saved in rows(pg)] == [(1_200, "reserved")]


@pytest.mark.parametrize("failure", ["broken response", "unexpected error", "settle"])
def test_no_log_carries_the_photo_or_what_was_read(boss, reader, monkeypatch, caplog, failure):
    caplog.set_level(logging.DEBUG)
    name = "Nombre leído de ejemplo"
    reader.reply = ModelReply("end_turn", label_text(name=name), 3200, 200)
    if failure == "broken response":
        reader.reply = ModelReply("end_turn", label_text(name=name, portion_size="SECRET-"), 3200, 200)
    elif failure == "unexpected error":
        reader.error = RuntimeError("SECRET-" + PHOTO)
    else:
        monkeypatch.setattr(usage, "settle", fail_to_settle)
    response = read(boss)
    for secret in (PHOTO, "SECRET-", name):
        assert secret not in caplog.text
    assert PHOTO not in response.text and "SECRET-" not in response.text
    if failure != "settle":  # with settling failed the reading comes out fine and carries the name
        assert name not in response.text
    if failure != "broken response":
        assert "RuntimeError" in caplog.text
