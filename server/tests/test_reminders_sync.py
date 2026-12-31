"""Reminders and the taken log travel through the same sync as everything else."""

import psycopg
import pytest

from .rows import T0, delete, put, reminder, reminder_log, reminder_plan, stamp, stock_event


def sync(api, changes=(), cursor=0):
    response = api.post("/api/sync", json={"schema": 1, "cursor": cursor, "changes": list(changes)})
    assert response.status_code == 200, response.text
    return response.json()


def everything(api):
    return {(c["table"], c["row"]["id"]): c["row"] for c in sync(api)["changes"] if c["op"] == "put"}


def test_un_aviso_y_un_registro_van_y_vuelven_iguales(api):
    changes = [
        put("reminders", reminder(name="x" * 80, timeOfDay="00:00", days=[7, 1], isActive=False)),
        put("reminders", reminder("a2", name="Ñandú", timeOfDay="23:59", days=[3])),
        put("reminderLogs", reminder_log(day="2028-02-29")),
    ]
    assert sync(api, changes)["rejected"] == []
    assert sync(api)["changes"] == changes


def without(row, field):
    return {k: v for k, v in row.items() if k != field}


BAD_REMINDERS = [
    *[("timeOfDay", value) for value in ["24:00", "9:00", "09:60", "09:00:00", "09:00\n", "٠٩:00", 900]],
    *[("days", value) for value in [[0], [8], [1, 1], [], [True], [1.0], ["1"], "1", None]],
    *[("name", value) for value in ["", "   ", "\t\n", "x" * 81, 5]],
    *[("isActive", value) for value in [1, "true", None]],
]
BAD_LOGS = [
    *[("day", value) for value in ["2026-02-30", "2027-02-29", "2026-13-01", "2026-1-01", "20261221", "0000-01-01", T0]],
    *[("name", value) for value in ["", "   ", "x" * 81]],
    *[("reminderId", value) for value in [5, None]],
    ("takenAt", "2026-12-21"),
]


@pytest.mark.parametrize(
    "table, row, field",
    [("reminders", reminder("mala", **{f: v}), f) for f, v in BAD_REMINDERS]
    + [("reminderLogs", reminder_log("mala", **{f: v}), f) for f, v in BAD_LOGS]
    + [("reminders", without(reminder("mala"), f), f) for f in ["name", "timeOfDay", "days", "isActive"]]
    + [("reminderLogs", without(reminder_log("mala"), f), f) for f in ["reminderId", "name", "day", "takenAt"]],
)
def test_una_forma_invalida_se_rechaza_y_las_demas_del_lote_entran(api, table, row, field):
    body = sync(api, [put("reminders", reminder()), put(table, row), put("reminderLogs", reminder_log())])
    assert body["rejected"] == [{"table": table, "id": "mala", "reason": f"campo inválido: {field}"}]
    assert sorted(everything(api)) == [("reminderLogs", "a1:2026-12-21"), ("reminders", "a1")]


def test_marcar_dos_veces_el_mismo_dia_deja_un_solo_registro(api, pg):
    sync(api, [put("reminderLogs", reminder_log(updated=stamp(1), takenAt=stamp(1)))])
    later = reminder_log(updated=stamp(2), takenAt=stamp(2))
    sync(api, [put("reminderLogs", later)])
    with psycopg.connect(pg) as conn:
        assert conn.execute("select count(*) from reminder_logs").fetchone() == (1,)
    assert everything(api) == {("reminderLogs", "a1:2026-12-21"): later}


def test_borrar_un_aviso_no_borra_lo_tomado(api):
    sync(api, [put("reminders", reminder()), put("reminderLogs", reminder_log())])
    sync(api, [delete("reminders", "a1", stamp(1))])
    assert everything(api) == {("reminderLogs", "a1:2026-12-21"): reminder_log()}


def test_una_cuenta_no_ve_los_avisos_de_otra(api, api_for):
    sync(api, [put("reminders", reminder()), put("reminderLogs", reminder_log())])
    beto = api_for("beto")
    assert sync(beto)["changes"] == []
    sync(beto, [delete("reminders", "a1", stamp(1))])  # the same id, on another account, touches nothing
    assert len(everything(api)) == 2


def test_el_plan_los_movimientos_y_los_campos_nuevos_de_la_toma_van_y_vuelven_iguales(api):
    untracked = {k: v for k, v in reminder_plan("a2", mainSlot="k", moreTimes=[]).items() if k not in ("unit", "dose", "warnDays")}
    changes = [
        put("reminderPlans", reminder_plan(dose=0.25)),
        put("reminderPlans", untracked),
        put("stockEvents", stock_event(amount=0.0, unit="cápsulas")),
        put("reminderLogs", reminder_log("a1:2026-12-21:b", amount=2.25, dayTimes=3)),
        put("reminderLogs", reminder_log()),
    ]
    assert sync(api, changes)["rejected"] == []
    assert sync(api)["changes"] == changes


def test_un_plan_y_un_movimiento_se_borran(api):
    sync(api, [put("reminderPlans", reminder_plan()), put("stockEvents", stock_event())])
    gone = [delete("reminderPlans", "a1", stamp(1)), delete("stockEvents", "a1:e1", stamp(1))]
    assert sync(api, gone)["rejected"] == []
    assert sync(api)["changes"] == gone
