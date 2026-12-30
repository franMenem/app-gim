"""La ruta que lee la etiqueta, con un lector de mentira: ninguna prueba llama a un modelo. Datos inventados."""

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
    """Lo que escribiría el modelo."""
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
    """Anota cada foto y contesta `reply`, o lanza `error`."""

    model = HAIKU  # no `MODEL`: cambiar de modelo no rompe los costos esperados

    def __init__(self):
        self.calls: list[str] = []
        self.reply = ModelReply("end_turn", label_text(), 3200, 200)
        self.error: Exception | None = None
        self.during = None  # lo que corre mientras "contesta"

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


def test_lee_y_anota_el_costo_real(boss, reader, pg):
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


def test_sin_sesion_401_y_no_duenia_403(client, reader, make_account, pg):
    account = make_account("otra")
    assert read(client).status_code == 401
    enter(client, account)
    response = read(client)
    assert (response.status_code, response.json()["code"]) == (403, "not_owner")
    assert (reader.calls, rows(pg)) == ([], [])


def test_sin_clave_503_sin_reservar(boss, pg):
    response = read(boss)
    assert (response.status_code, response.json()) == (
        503,
        {"code": "unavailable", "message": "La lectura de fotos no está disponible. Cargala a mano."},
    )
    assert rows(pg) == []


@pytest.mark.parametrize(
    "image, status", [("no es base64!", 422), (b64(jpeg(1601, 100)), 422), ("A" * 2_000_004, 413)]
)
def test_una_foto_invalida_no_reserva(boss, reader, pg, image, status):
    assert read(boss, image).status_code == status
    assert (reader.calls, rows(pg)) == ([], [])


def test_un_pedido_sin_foto_es_invalido(boss, reader, pg):
    response = boss.post("/api/food-ai/label", json={})
    assert (response.status_code, response.json()["code"]) == (422, "invalid_request")
    assert (reader.calls, rows(pg)) == ([], [])


def test_con_el_tope_no_llama_al_modelo(boss, reader, pg):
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
        (RuntimeError("se rompió"), 502, "read_failed", (1_200, "reserved")),
    ],
)
def test_errores_del_proveedor(boss, reader, pg, error, status, code, row):
    reader.error = error
    response = read(boss)
    assert (response.status_code, response.json()["code"]) == (status, code)
    assert [saved[2:] for saved in rows(pg)] == [row]


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens", "schema_enforcement_failed", None])
def test_sin_end_turn_no_se_lee(boss, reader, pg, stop_reason):
    reader.reply = ModelReply(stop_reason, label_text(), 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()) == (502, {"code": "read_failed", "message": READ_FAILED})
    assert [saved[2:] for saved in rows(pg)] == [(420, "settled")]


@pytest.mark.parametrize("text", ["", "no es json", "[]", "{}"])
def test_respuesta_rota(boss, reader, pg, text):
    reader.reply = ModelReply("end_turn", text, 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()["code"]) == (502, "read_failed")
    assert [saved[2:] for saved in rows(pg)] == [(420, "settled")]


def test_no_es_una_tabla(boss, reader):
    reader.reply = ModelReply("end_turn", label_text(is_nutrition_table=False), 3200, 200)
    response = read(boss)
    assert (response.status_code, response.json()) == (422, {"code": "unreadable", "message": UNREADABLE})


def test_la_llamada_va_fuera_de_la_transaccion(boss, reader, pg):
    seen = []

    def look():
        with connect(pg) as conn:  # otra conexión: solo ve lo ya confirmado
            seen.append(conn.execute("select state from ai_usage").fetchall())
            seen.append(conn.execute("select pg_try_advisory_xact_lock(3, 0)").fetchone()[0])

    reader.during = look
    assert read(boss).status_code == 200
    assert seen == [[("reserved",)], True]


def fail_to_settle(*_):
    raise RuntimeError("SECRETO-" + PHOTO)


def test_si_falla_el_ajuste_igual_devuelve_la_lectura_y_queda_la_reserva(boss, reader, pg, monkeypatch):
    monkeypatch.setattr(usage, "settle", fail_to_settle)
    response = read(boss)
    assert (response.status_code, response.json()["kcal"]) == (200, 135)
    assert [saved[2:] for saved in rows(pg)] == [(1_200, "reserved")]


@pytest.mark.parametrize("failure", ["respuesta rota", "error inesperado", "ajuste"])
def test_ningun_registro_lleva_la_foto_ni_lo_leido(boss, reader, monkeypatch, caplog, failure):
    caplog.set_level(logging.DEBUG)
    name = "Nombre leído de ejemplo"
    reader.reply = ModelReply("end_turn", label_text(name=name), 3200, 200)
    if failure == "respuesta rota":
        reader.reply = ModelReply("end_turn", label_text(name=name, portion_size="SECRETO-"), 3200, 200)
    elif failure == "error inesperado":
        reader.error = RuntimeError("SECRETO-" + PHOTO)
    else:
        monkeypatch.setattr(usage, "settle", fail_to_settle)
    response = read(boss)
    for secret in (PHOTO, "SECRETO-", name):
        assert secret not in caplog.text
    assert PHOTO not in response.text and "SECRETO-" not in response.text
    if failure != "ajuste":  # con el ajuste fallado la lectura sale bien y trae el nombre
        assert name not in response.text
    if failure != "respuesta rota":
        assert "RuntimeError" in caplog.text
