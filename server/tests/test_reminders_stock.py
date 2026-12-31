"""Several times and the stock notice, against Postgres. The queue and the send to Apple are replaced."""

import logging
from datetime import timedelta

import pytest
from psycopg.types.json import Jsonb

from server.reminders import push, service, stock_notices
from server.sync.models import format_stamp, parse_stamp

from .rows import put, reminder, reminder_log, reminder_plan, stock_event
from .test_reminders_service import EVERY_DAY, MONDAY, World, at, gates, world  # noqa: F401

BEFORE = "2026-12-20"


def plan_row(w, id="a1", main_time="09:00", more=(), unit="g", dose=5.0, warn=3, main_slot=""):
    w.run(
        "insert into reminder_plans (owner_id, id, main_slot, main_time, more_times, unit, dose, warn_days, created_at, "
        "updated_at, rev) values (%s, %s, %s, %s, %s, %s, %s, %s, now(), now(), nextval('sync_rev')) "
        "on conflict (owner_id, id) do update set more_times = excluded.more_times, unit = excluded.unit, "
        "dose = excluded.dose, updated_at = now()",
        [w.owner, id, main_slot, main_time, Jsonb([{"slot": s, "time": t} for s, t in more]), unit, dose if unit else None,
         warn if unit else None],
    )


def event(w, name, amount, kind="count", day=BEFORE, when=None, id="a1", unit="g"):
    w.run(
        "insert into stock_events (owner_id, id, reminder_id, kind, amount, unit, day, happened_at, created_at, "
        "updated_at, rev) values (%s, %s, %s, %s, %s, %s, %s, %s, now(), now(), nextval('sync_rev'))",
        [w.owner, f"{id}:{name}", id, kind, amount, unit, day, when or at("07:00", day)],
    )


def take(w, day=MONDAY, slot="", when=None, amount=5.0, id="a1"):
    log_id = f"{id}:{day}" + (f":{slot}" if slot else "")
    w.run(
        "insert into reminder_logs (owner_id, id, reminder_id, name, day, taken_at, amount, created_at, updated_at, rev) "
        "values (%s, %s, %s, 'Creatina', %s, %s, %s, now(), now(), nextval('sync_rev'))",
        [w.owner, log_id, id, day, when or at("07:30", day), amount],
    )


def notices(w):
    return w.run("select container, state from stock_notices order by due_at, container")


@pytest.fixture
def low(world):
    """A phone and a reminder at 9 with 20 g and a dose of 5: little is left after the first dose."""
    world.device()
    world.reminder()
    plan_row(world)
    event(world, "c1", 20.0)
    take(world)
    world.plan()
    return world


def stock_deliver(w, moment=at("08:00"), now=None):
    return w.deliver(moment, now)


# --- several times -------------------------------------------------------------------------------


@pytest.fixture
def three(world):
    world.device()
    world.reminder()
    plan_row(world, more=[("b", "09:30"), ("c", "10:00")], unit=None)
    world.plan()
    return world


def test_se_planea_un_envio_por_hora(three):
    assert [(r[1], r[3]) for r in three.rows()] == [("09:00", "pending"), ("09:30", "pending"), ("10:00", "pending")]


def test_una_hora_marcada_no_frena_las_otras(three, gates):
    take(three, amount=None)
    for time in ("09:00", "09:30", "10:00"):
        three.deliver(at(time))
    assert [detail[0] for detail in gates.details] == ["09:30", "10:00"]
    assert three.states()[("a1", MONDAY, "09:00")] == "skipped"


def test_una_hora_extra_marcada_se_saltea(three, gates):
    take(three, slot="b", amount=None)
    three.deliver(at("09:30"))
    assert [detail[0] for detail in gates.details] == ["09:00"]


def test_una_hora_borrada_o_cambiada_no_se_manda(three, gates):
    plan_row(three, more=[("c", "22:00")], unit=None)
    three.deliver(at("10:00"))
    assert [detail[0] for detail in gates.details] == ["09:00"]


def test_cambiar_la_hora_de_una_ya_marcada_no_la_hace_sonar(three, gates):
    take(three, slot="b", amount=None)
    plan_row(three, more=[("b", "22:00"), ("c", "10:00")], unit=None)
    three.plan(at("09:45"))
    three.deliver(at("22:00"))
    assert "22:00" not in [detail[0] for detail in gates.details]


def test_el_envio_lleva_la_dosis(low, gates):
    low.run("delete from reminder_logs")
    low.deliver()
    assert gates.details == [("09:00", "5 g")]


def test_una_principal_borrada_que_reescribe_un_aparato_atrasado_no_se_planea(world, gates):
    world.device()
    world.reminder()
    plan_row(world, main_slot="b", main_time="09:30", unit=None)
    world.run("update reminder_plans set removed_times = %s", [Jsonb(["09:00"])])
    world.run("update reminders set updated_at = now() + interval '1 minute'")  # paused, reactivated: change unseen
    world.plan()
    assert [(r[1], r[3]) for r in world.rows()] == [("09:30", "pending")]
    world.deliver(at("09:30"))
    assert [detail[0] for detail in gates.details] == ["09:30"]


# --- the stock notice ----------------------------------------------------------------------------


def test_queda_poco_con_una_toma_se_anota_y_se_manda_una_sola_vez(low, gates):
    [(container, state)] = notices(low)
    assert (container, state) == ("a1:c1", "pending")
    assert low.run("select due_at = date_trunc('second', due_at) from stock_notices") == [(True,)]
    stock_deliver(low)
    low.plan()
    stock_deliver(low)
    assert gates.bought == [("e1", "a1", "Creatina", 3, False)]
    assert notices(low) == [("a1:c1", "sent")]


def test_el_mensaje_de_la_cola_entrega_su_propio_renglon(low, gates):
    low.enqueue()
    moments = [moment for _, moment in gates.published]
    assert at("08:00") in moments
    assert low.deliver(at("08:00")) is None
    assert len(gates.bought) == 1


def test_con_microsegundos_el_mensaje_igual_entrega_su_renglon(world, gates):
    world.device()
    world.reminder()
    plan_row(world)
    event(world, "c1", 20.0)
    take(world)
    moment = at("08:00") + timedelta(microseconds=654321)
    world.plan(moment)
    world.enqueue(moment)
    # the queue returns the time as it travels in the message, with fewer decimals than the database
    sent_at = [parse_stamp(format_stamp(published)) for _, published in gates.published if published < at("09:00")]
    assert len(sent_at) == 1
    assert world.deliver(sent_at[0]) is None
    assert len(gates.bought) == 1


@pytest.mark.parametrize("kind", ["count", "add"])
def test_cargar_o_comprar_y_quedar_bajo_no_avisa_hasta_la_primera_toma(world, gates, kind):
    world.device()
    world.reminder()
    plan_row(world)
    event(world, "c0", 0.0, day="2026-12-19")
    event(world, "x1", 10.0, kind=kind)
    world.plan()
    assert notices(world) == []
    take(world)
    world.plan()
    assert [state for _, state in notices(world)] == ["pending"]


def test_corregir_estando_bajo_no_repite_y_una_compra_habilita_otro(low, gates):
    stock_deliver(low)
    event(low, "c2", 8.0, when=at("07:40"), day=MONDAY)
    take(low, day="2026-12-22", when=at("07:50"))
    low.plan()
    assert notices(low) == [("a1:c1", "sent")]
    event(low, "a9", 5.0, kind="add", when=at("07:55"), day=MONDAY)
    take(low, day="2026-12-23", when=at("07:58"))
    low.plan(at("08:01"))
    assert notices(low) == [("a1:c1", "sent"), ("a1:a9", "pending")]


@pytest.mark.parametrize(
    "change",
    [
        lambda w: w.run("delete from reminder_logs"),
        lambda w: event(w, "a1", 100.0, kind="add", when=at("07:45"), day=MONDAY),
        lambda w: w.reminder(active=False),
        lambda w: w.run("update reminders set deleted_at = now()"),
        lambda w: plan_row(w, unit=None),
        lambda w: w.run("update accounts set disabled_at = now()"),
        lambda w: w.run("update push_devices set gone_at = now()"),
        lambda w: w.run("update push_devices set session_version = 0"),
    ],
    ids=["desmarcada", "compra", "pausado", "borrado", "sin cuenta", "suspendida", "baja", "sesión vieja"],
)
def test_lo_que_deja_de_valer_antes_de_mandar_se_borra(low, gates, change):
    change(low)
    stock_deliver(low)
    assert gates.bought == []
    assert notices(low) == []


def test_solo_reciben_los_telefonos_validos(low, gates):
    low.device("e2", session_version=0)
    low.device("e3")
    low.run("update push_devices set gone_at = now() where endpoint = 'e3'")
    stock_deliver(low)
    assert [sent[0] for sent in gates.bought] == ["e1"]


def test_un_renglon_de_un_envase_viejo_no_se_manda_y_sale_uno_solo(low, gates):
    event(low, "a9", 1.0, kind="add", when=at("07:45"), day=MONDAY)
    take(low, day="2026-12-22", when=at("07:50"))
    low.plan(at("08:00"))
    stock_deliver(low, at("08:00"))
    assert len(gates.bought) == 1
    assert notices(low) == [("a1:a9", "sent")]


def test_si_no_sale_lo_reintenta_la_corrida_y_a_las_24_horas_se_saltea(low, gates):
    gates.results["e1"] = push.Result.RETRY
    assert stock_deliver(low) == 60
    assert notices(low) == [("a1:c1", "pending")]
    low.run_all(at("14:00"))
    assert notices(low) == [("a1:c1", "pending")]
    assert len(gates.bought) == 2
    low.run_all(at("08:00", "2026-12-22") + timedelta(seconds=1))
    assert notices(low) == [("a1:c1", "skipped")]
    assert len(gates.bought) == 2


def test_alcanza_con_que_llegue_a_uno(low, gates):
    low.device("e2")
    gates.results["e1"] = push.Result.RETRY
    stock_deliver(low)
    assert notices(low) == [("a1:c1", "sent")]


def test_sin_telefono_no_se_anota_y_al_registrarlo_si(world, gates):
    world.reminder()
    plan_row(world)
    event(world, "c1", 20.0)
    take(world)
    world.plan()
    assert notices(world) == []
    world.device()
    world.plan()
    assert [state for _, state in notices(world)] == ["pending"]


def test_dos_entregas_a_la_vez_mandan_una_sola(low, gates):
    gates.on_send = lambda: stock_deliver(low)
    stock_deliver(low)
    assert len(gates.bought) == 1


def test_si_el_plan_de_compra_falla_los_avisos_se_planean_igual(world, gates, monkeypatch, caplog):
    def broken(*_):
        raise RuntimeError("Creatina")

    monkeypatch.setattr(stock_notices, "plan", broken)
    world.device()
    world.reminder()
    world.plan()
    assert len(world.rows()) == 1
    assert "compra" in caplog.text and "Creatina" not in caplog.text


# --- on sync -------------------------------------------------------------------------------------


def sync(api, *changes):
    response = api.post("/api/sync", json={"schema": 1, "cursor": 0, "changes": list(changes)})
    assert response.status_code == 200, response.text
    assert response.json()["rejected"] == []


@pytest.mark.parametrize(
    "table, row",
    [
        ("reminders", reminder()),
        ("reminderPlans", reminder_plan()),
        ("reminderLogs", reminder_log()),
        ("stockEvents", stock_event()),
    ],
)
def test_un_cambio_en_cualquiera_de_las_cuatro_tablas_vuelve_a_planear(api, monkeypatch, table, row):
    planned = []
    monkeypatch.setattr(service, "plan_after_sync", lambda conn, owner: planned.append(owner))
    sync(api, put(table, row))
    assert len(planned) == 1
