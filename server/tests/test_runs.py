"""Las carreras van y vuelven como las demás tablas, con las pasadas completas."""

import pytest

from .rows import delete, put, run, stamp
from .test_sync import Device, everything, post, sync

INTERVALS = [{"distanceMeters": 400, "durationSeconds": 105}, {"distanceMeters": 200}, {"durationSeconds": 30}]


def by_interval_run(**fields):
    row = run("c2", intervals=INTERVALS, restSeconds=90, notes="Con viento", **fields)
    del row["distanceMeters"], row["durationSeconds"]
    return row


def test_ida_y_vuelta_de_las_dos_formas_con_las_pasadas_en_camel_case(api):
    changes = [put("runs", run()), put("runs", by_interval_run())]
    assert sync(api, 0, changes)["rejected"] == []
    response = post(api)
    assert "null" not in response.text
    assert "distance_meters" not in response.text and "duration_seconds" not in response.text
    found = {change["row"]["id"]: change["row"] for change in response.json()["changes"]}
    assert found == {change["row"]["id"]: change["row"] for change in changes}
    assert found["c2"]["intervals"] == INTERVALS


@pytest.mark.parametrize(
    ("row", "field"),
    [
        (run(day="2026-02-30"), "day"),
        (run(intervals=[{"distanceMeters": 1.5}]), "intervals"),
        (run(intervals=[{"durationSeconds": None}]), "intervals"),
        (run(intervals=[{}] * 101), "intervals"),
        (run(intervals=[]), "intervals"),
    ],
)
def test_una_carrera_mal_formada_se_rechaza(api, row, field):
    assert sync(api, 0, [put("runs", row)])["rejected"] == [{"table": "runs", "id": "c1", "reason": f"campo inválido: {field}"}]
    assert sync(api)["changes"] == []


def test_un_borrado_llega_al_otro(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("runs", run())])
    computer.sync()
    gone = [delete("runs", "c1", stamp(10))]
    computer.sync(gone)
    assert iphone.sync()["changes"] == gone
    assert iphone.rows == everything(api) == {}
