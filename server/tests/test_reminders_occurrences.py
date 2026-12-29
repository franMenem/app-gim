"""Cuándo cae cada aviso: cálculo puro, con la hora local del teléfono."""

import json
from datetime import UTC, datetime
from pathlib import Path
from zoneinfo import ZoneInfoNotFoundError

import pytest

from server.reminders.occurrences import Plan, Reminder, due_at, reminder_times, upcoming

HOURS = json.loads((Path(__file__).resolve().parents[2] / "src" / "domain" / "fixtures" / "horas.json").read_text(encoding="utf-8"))
BA = "America/Argentina/Buenos_Aires"
NY = "America/New_York"
EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]


def at(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=UTC)


def found(reminders, zone, now):
    return [(o.reminder_id, o.day, o.time_of_day, o.due_at) for o in upcoming(reminders, zone, now)]


@pytest.mark.parametrize(
    "day, time, zone, expected",
    [
        ("2026-12-21", "09:00", BA, "2026-12-21T12:00"),
        ("2026-12-21", "09:00", "Asia/Tokyo", "2026-12-21T00:00"),
        ("2026-12-21", "00:30", "Pacific/Auckland", "2026-12-20T11:30"),
        # en Nueva York el reloj salta de 2 a 3 el 14/3/2027: las 2:30 no existen y suenan a las 3:30
        ("2027-03-14", "02:30", NY, "2027-03-14T07:30"),
        # y el 7/11/2027 la 1:30 pasa dos veces: vale la primera
        ("2027-11-07", "01:30", NY, "2027-11-07T05:30"),
    ],
)
def test_la_hora_de_un_dia_en_una_zona(day, time, zone, expected):
    assert due_at(day, time, zone) == at(expected)


def test_solo_entran_las_horas_futuras_de_las_proximas_14_horas():
    now = at("2026-12-21T12:00")  # 9:00 en Buenos Aires
    reminders = [
        Reminder("ya", "09:00", EVERY_DAY),  # es ahora mismo: no es futura
        Reminder("antes", "08:59", EVERY_DAY),  # la de hoy pasó y la de mañana queda a casi 24 horas
        Reminder("justo", "23:00", EVERY_DAY),  # a 14 horas exactas
        Reminder("lejos", "23:01", EVERY_DAY),
        Reminder("pronto", "09:01", EVERY_DAY),
    ]
    assert found(reminders, BA, now) == [
        ("pronto", "2026-12-21", "09:01", at("2026-12-21T12:01")),
        ("justo", "2026-12-21", "23:00", at("2026-12-22T02:00")),
    ]


def test_el_dia_de_la_semana_es_el_del_telefono():
    now = at("2026-12-21T01:00")  # lunes en UTC, domingo 22:00 en Buenos Aires
    assert found([Reminder("domingo", "23:00", [7])], BA, now) == [
        ("domingo", "2026-12-20", "23:00", at("2026-12-21T02:00"))
    ]
    assert found([Reminder("lunes", "23:00", [1])], BA, now) == []
    assert [o[1] for o in found([Reminder("lunes", "08:00", [1])], BA, now)] == ["2026-12-21"]


@pytest.mark.parametrize(
    "now, time, expected",
    [
        ("2027-03-14T05:00", "02:30", [("2027-03-14", "2027-03-14T07:30")]),
        ("2027-03-14T05:00", "03:00", [("2027-03-14", "2027-03-14T07:00")]),
        ("2027-11-07T04:00", "01:30", [("2027-11-07", "2027-11-07T05:30")]),
        # entre las dos 1:30 la primera ya pasó: la repetida no vuelve a sonar
        ("2027-11-07T06:00", "01:30", []),
    ],
)
def test_el_cambio_de_hora_en_los_dos_sentidos(now, time, expected):
    assert [(o[1], o[3]) for o in found([Reminder("a", time, EVERY_DAY)], NY, at(now))] == [
        (day, at(moment)) for day, moment in expected
    ]


def test_una_zona_que_no_existe_falla():
    with pytest.raises(ZoneInfoNotFoundError):
        upcoming([Reminder("a", "09:00", EVERY_DAY)], "Marte/Olympus", at("2026-12-21T12:00"))


@pytest.mark.parametrize("case", HOURS, ids=[case["nombre"] for case in HOURS])
def test_las_horas_de_un_aviso_son_las_mismas_que_en_la_app(case):
    row, plan = case["aviso"], case["plan"]
    stamp = datetime.fromisoformat
    found = reminder_times(
        row["timeOfDay"],
        stamp(row["updatedAt"]),
        plan and Plan(
            plan["mainSlot"], plan["mainTime"], plan["moreTimes"], stamp(plan["updatedAt"]), plan.get("removedTimes")
        ),
    )
    assert [{"slot": slot, "time": time} for slot, time in found] == case["horas"]


def test_un_aviso_con_tres_horas_cae_tres_veces():
    reminders = [Reminder("a", time, EVERY_DAY) for time in ("10:00", "15:00", "21:00")]
    assert [o[2] for o in found(reminders, BA, at("2026-12-21T12:00"))] == ["10:00", "15:00", "21:00"]


def test_dos_horas_distintas_que_el_cambio_oficial_junta_siguen_siendo_dos():
    # en Nueva York las 2:30 del 14/3/2027 no existen y caen a la misma hora que las 3:30
    reminders = [Reminder("a", time, EVERY_DAY) for time in ("02:30", "03:30")]
    assert [o[2] for o in found(reminders, NY, at("2027-03-14T05:00"))] == ["02:30", "03:30"]
