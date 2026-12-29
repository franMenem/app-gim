"""Planear, encolar y mandar, contra Postgres. La cola y el envío a Apple se reemplazan."""

import logging
import threading
import time
from datetime import UTC, datetime, timedelta

import psycopg
import pytest
from psycopg.types.json import Jsonb

from server.accounts import store
from server.db import connect
from server.reminders import push, queue, service

from .conftest import while_queued
from .rows import T0, put, reminder, routine, stamp

BA = "America/Argentina/Buenos_Aires"
MONDAY = "2026-12-21"
EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]


def at(time_of_day: str, day: str = MONDAY) -> datetime:
    """Una hora de Buenos Aires (UTC-3)."""
    return datetime.fromisoformat(f"{day}T{time_of_day}:00-03:00").astimezone(UTC)


class Gates:
    """La cola y Apple de mentira."""

    def __init__(self):
        self.published = []  # (cuenta, hora)
        self.sent = []  # (endpoint, aviso, día, ttl)
        self.details = []  # (hora, dosis) de cada uno
        self.bought = []  # avisos de compra: (endpoint, aviso, nombre, días, vacío)
        self.results = {}  # endpoint -> resultado
        self.queue_error = None
        self.queue_delay = 0.0
        self.timeouts = []
        self.on_send = None

    def publish(self, owner_id, moment, now, *, timeout):
        self.timeouts.append(timeout)
        time.sleep(self.queue_delay)
        if self.queue_error:
            raise self.queue_error
        self.published.append((owner_id, moment))

    def send(self, endpoint, p256dh, auth, origin, *, name, reminder_id, day, time_of_day, ttl, dose=None):
        self.details.append((time_of_day, dose))
        self.sent.append((endpoint, reminder_id, day, ttl))
        if self.on_send:
            self.on_send()
        return self.results.get(endpoint, push.Result.SENT)


    def send_stock(self, endpoint, p256dh, auth, origin, *, name, reminder_id, days, empty, ttl):
        self.bought.append((endpoint, reminder_id, name, days, empty))
        if self.on_send:
            self.on_send()
        return self.results.get(endpoint, push.Result.SENT)


@pytest.fixture
def gates(env):
    env.setenv("VAPID_PRIVATE_KEY", "clave de mentira: acá no se firma nada")
    fake = Gates()
    env.setattr(queue, "publish", fake.publish)
    env.setattr(push, "send", fake.send)
    env.setattr(push, "send_stock", fake.send_stock)
    return fake


class World:
    def __init__(self, url, account):
        self.url = url
        self.account = account
        self.owner = account.id

    def run(self, query, params=()):
        with connect(self.url) as conn:
            cursor = conn.execute(query, params)
            return cursor.fetchall() if cursor.description else []

    def device(self, endpoint="e1", zone=BA, owner=None, session_version=1):
        self.run(
            "insert into push_devices (owner_id, endpoint, p256dh, auth, timezone, origin, session_version) "
            "values (%s, %s, 'p', 'a', %s, 'https://gimnasio.example', %s)",
            [owner or self.owner, endpoint, zone, session_version],
        )

    def reminder(self, id="a1", time_of_day="09:00", days=EVERY_DAY, active=True, owner=None):
        self.run(
            "insert into reminders (owner_id, id, name, time_of_day, days, is_active, created_at, updated_at, rev) "
            "values (%s, %s, 'Creatina', %s, %s, %s, now(), now(), nextval('sync_rev')) "
            "on conflict (owner_id, id) do update set time_of_day = excluded.time_of_day, days = excluded.days, "
            "is_active = excluded.is_active, deleted_at = null",
            [owner or self.owner, id, time_of_day, Jsonb(days), active],
        )

    def taken(self, id="a1", day=MONDAY):
        self.run(
            "insert into reminder_logs (owner_id, id, reminder_id, name, day, taken_at, created_at, updated_at, rev) "
            "values (%s, %s, %s, 'Creatina', %s, now(), now(), now(), nextval('sync_rev'))",
            [self.owner, f"{id}:{day}", id, day],
        )

    def plan(self, now=at("08:00"), owner=None):
        with connect(self.url) as conn:
            conn.autocommit = True
            with conn.transaction():
                store.lock(conn, owner or self.owner)
                service.plan_rows(conn, owner or self.owner, now)

    def enqueue(self, now=at("08:00"), budget=3.0):
        with connect(self.url) as conn:
            conn.autocommit = True
            service.enqueue(conn, self.owner, now, budget)

    def deliver(self, moment=at("09:00"), now=None, **options):
        options.setdefault("clock", lambda: 0.0)  # el reloj quieto: así los límites son exactos
        with connect(self.url) as conn:
            conn.autocommit = True
            return service.deliver(conn, self.owner, moment, now or moment, **options)

    def run_all(self, now):
        with connect(self.url) as conn:
            conn.autocommit = True
            service.run_all(conn, now)

    def states(self):
        """(aviso, día, hora) -> estado, de todos los dispositivos."""
        rows = self.run("select reminder_id, day, time_of_day, state from reminder_sends order by device_id")
        return {(r, d, t): state for r, d, t, state in rows}

    def rows(self):
        return self.run(
            "select reminder_id, time_of_day, due_at, state, queued_at is not null from reminder_sends "
            "order by due_at, device_id, reminder_id"
        )


@pytest.fixture
def world(pg, make_account, gates):
    return World(pg, make_account())


@pytest.fixture
def ready(world):
    """Un teléfono y un aviso a las 9, planeado a las 8."""
    world.device()
    world.reminder()
    world.plan()
    return world


def one(world):
    [(_, _, _, state, _)] = world.rows()
    return state


# --- planear -------------------------------------------------------------------------------------


def test_planear_deja_un_renglon_por_aviso_dispositivo_y_dia_y_repetir_no_duplica(world):
    world.device()
    world.device("e2", zone="Europe/Madrid")
    world.reminder(time_of_day="13:00")
    world.plan()
    world.enqueue()
    first = world.rows()
    madrid = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)
    assert [(r[1], r[2], r[3]) for r in first] == [("13:00", madrid, "pending"), ("13:00", at("13:00"), "pending")]
    world.plan()
    assert world.rows() == first


def test_solo_se_planean_horas_futuras(world):
    world.device()
    world.reminder(time_of_day="09:00")
    world.plan(at("14:00"))  # creado a las 14 para las 9: hoy no suena
    assert world.rows() == []


def test_un_dispositivo_dado_de_baja_no_se_planea(world):
    world.device()
    world.run("update push_devices set gone_at = now()")
    world.reminder()
    world.plan()
    assert world.rows() == []


def test_se_planean_los_primeros_50_avisos_activos_por_id(world):
    world.device()
    for number in range(52):
        world.reminder(f"a{number:02d}")
    world.reminder("00-pausado", active=False)
    world.plan()
    assert sorted(row[0] for row in world.rows()) == [f"a{n:02d}" for n in range(50)]


@pytest.mark.parametrize(
    "change",
    [
        lambda w: w.reminder(active=False),
        lambda w: w.run("update reminders set deleted_at = now()"),
        lambda w: w.reminder(days=[2]),
    ],
    ids=["pausado", "borrado", "otro día"],
)
def test_planear_saca_los_pendientes_futuros_que_ya_no_van(ready, change):
    change(ready)
    ready.plan()
    assert ready.rows() == []


@pytest.mark.parametrize("state", ["sending", "sent", "skipped"])
def test_planear_no_toca_lo_que_ya_no_esta_pendiente(ready, state):
    ready.run("update reminder_sends set state = %s", [state])
    before = ready.rows()
    ready.reminder(active=False)
    ready.plan()
    assert ready.rows() == before
    ready.reminder()
    ready.run("update push_devices set timezone = 'Europe/Madrid'")
    ready.plan()
    assert ready.rows() == before


def test_un_vencido_pendiente_se_deja_para_el_envio(ready):
    ready.reminder(active=False)
    ready.plan(at("09:30"))
    assert [(r[2], r[3]) for r in ready.rows()] == [(at("09:00"), "pending")]


def test_cambiar_de_zona_corrige_la_hora_y_hay_que_volver_a_encolar(ready, gates):
    ready.enqueue()
    ready.run("update push_devices set timezone = 'America/Bogota'")  # UTC-5: las 9 caen dos horas después
    ready.plan()
    assert [(r[2], r[4]) for r in ready.rows()] == [(at("11:00"), False)]
    ready.enqueue()
    assert gates.published == [(ready.owner, at("09:00")), (ready.owner, at("11:00"))]


def test_si_por_la_zona_la_hora_quedo_atras_va_sin_demora(ready, gates):
    ready.enqueue()
    ready.run("update push_devices set timezone = 'America/Noronha'")  # UTC-2: las 9 fueron a las 8 de acá
    ready.plan(at("08:30"))
    assert [(r[2], r[3], r[4]) for r in ready.rows()] == [(at("08:00"), "pending", False)]
    ready.enqueue(at("08:30"))
    assert gates.published[-1] == (ready.owner, at("08:00"))
    assert ready.deliver(at("08:00"), at("08:30")) is None
    assert [s[1:3] for s in gates.sent] == [("a1", MONDAY)]


def test_un_vencido_al_que_le_cambia_la_zona_tambien_se_corrige(ready):
    ready.run("update push_devices set timezone = 'America/Bogota'")
    ready.plan(at("09:30"))
    assert [(r[2], r[3]) for r in ready.rows()] == [(at("11:00"), "pending")]


# --- encolar -------------------------------------------------------------------------------------


def test_un_mensaje_por_cada_hora_distinta(world, gates):
    world.device()
    world.device("e2")
    world.reminder("a1", "09:00")
    world.reminder("a2", "09:00")
    world.reminder("a3", "10:00")
    world.plan()
    world.enqueue()
    assert gates.published == [(world.owner, at("09:00")), (world.owner, at("10:00"))]
    assert all(row[4] for row in world.rows())
    world.enqueue()
    assert len(gates.published) == 2


def test_la_cola_caida_se_corta_en_la_primera_falla_y_no_lanza(world, gates, caplog):
    world.device()
    world.reminder("a1", "09:00")
    world.reminder("a2", "10:00")
    world.plan()
    gates.queue_error = RuntimeError("sin cola")
    world.enqueue()
    assert len(gates.timeouts) == 1
    assert not any(row[4] for row in world.rows())
    assert "cola" in caplog.text
    gates.queue_error = None
    world.enqueue()
    assert len(gates.published) == 2


def test_una_cola_lenta_se_corta_al_pasar_el_tope_total(world, gates):
    world.device()
    for hour in range(9, 14):
        world.reminder(f"a{hour}", f"{hour:02d}:00")
    world.plan()
    gates.queue_delay = 0.2
    started = time.monotonic()
    world.enqueue(budget=0.3)
    assert time.monotonic() - started < 1
    assert len(gates.published) == 2
    assert 0 < gates.timeouts[1] < gates.timeouts[0] <= 0.3


# --- mandar --------------------------------------------------------------------------------------


def test_a_su_hora_se_manda_una_sola_vez(ready, gates):
    assert ready.deliver() is None
    assert ready.deliver() is None
    assert gates.sent == [("e1", "a1", MONDAY, 7200)]
    assert one(ready) == "sent"


def test_el_mensaje_que_llega_un_segundo_antes_pide_volver(ready, gates):
    assert ready.deliver(now=at("09:00") - timedelta(seconds=1)) == 1
    assert ready.deliver(now=at("09:00") - timedelta(minutes=30)) == 1800
    assert gates.sent == []
    assert one(ready) == "pending"


def test_suena_en_los_dos_telefonos(ready, gates):
    ready.device("e2")
    ready.plan()
    ready.deliver()
    assert sorted(s[0] for s in gates.sent) == ["e1", "e2"]


@pytest.mark.parametrize(
    "change",
    [
        lambda w: w.reminder(active=False),
        lambda w: w.run("update reminders set deleted_at = now()"),
        lambda w: w.run("delete from reminders"),
        lambda w: w.reminder(time_of_day="22:00"),
        lambda w: w.reminder(days=[2, 3]),
        lambda w: w.taken(),
        lambda w: w.run("update accounts set disabled_at = now()"),
        lambda w: w.run("update accounts set session_version = 2"),  # la contraseña se cambió en otro aparato
        lambda w: w.run("update push_devices set gone_at = now()"),
    ],
    ids=["pausado", "borrado", "sin fila", "otra hora", "otro día", "tomado", "suspendida", "sesión", "baja"],
)
def test_lo_que_ya_no_vale_se_saltea(ready, gates, change):
    change(ready)
    assert ready.deliver() is None
    assert gates.sent == []
    assert one(ready) == "skipped"


def test_un_tomado_deshecho_o_de_otro_dia_no_frena(ready, gates):
    ready.taken(day="2026-12-20")
    ready.taken()
    ready.run("update reminder_logs set deleted_at = now() where day = %s", [MONDAY])
    ready.deliver()
    assert len(gates.sent) == 1


@pytest.mark.parametrize("late, sends", [(timedelta(hours=2), 1), (timedelta(hours=2, seconds=1), 0)])
def test_pasadas_2_horas_ya_no_se_manda(ready, gates, late, sends):
    assert ready.deliver(now=at("09:00") + late) is None
    assert len(gates.sent) == sends


def test_el_vencimiento_cuenta_desde_la_hora_del_aviso(ready, gates):
    ready.deliver(now=at("09:30"))
    assert gates.sent[0][3] == 5400


def test_cambiado_a_las_22_despues_de_sonar_vuelve_a_sonar(ready, gates):
    ready.deliver()
    ready.reminder(time_of_day="22:00")
    ready.plan(at("09:05"))
    ready.deliver(at("22:00"))
    assert len(gates.sent) == 2


def test_cambiado_a_las_22_y_ya_tomado_no_vuelve_a_sonar(ready, gates):
    ready.deliver()
    ready.taken()
    ready.reminder(time_of_day="22:00")
    ready.plan(at("09:05"))
    ready.deliver(at("22:00"))
    assert len(gates.sent) == 1


def test_una_suscripcion_vencida_da_de_baja_el_dispositivo(world, gates):
    world.device()
    world.device("e2")
    world.reminder("a1", "09:00")
    world.reminder("a2", "09:00")
    world.reminder("a3", "10:00")
    world.plan()
    gates.results["e1"] = push.Result.GONE
    assert world.deliver() is None
    assert sorted(s[0] for s in gates.sent) == ["e1", "e2", "e2"]  # al vencido no se le insiste
    assert world.run("select endpoint from push_devices where gone_at is not null") == [("e1",)]
    states = world.run(
        "select d.endpoint, s.reminder_id, s.state from reminder_sends s join push_devices d on d.id = s.device_id "
        "order by 1, 2"
    )
    assert states == [
        ("e1", "a1", "skipped"), ("e1", "a2", "skipped"), ("e1", "a3", "skipped"),
        ("e2", "a1", "sent"), ("e2", "a2", "sent"), ("e2", "a3", "pending"),
    ]
    world.plan(at("09:01"))
    assert len(world.rows()) == 6


def test_si_se_registro_de_nuevo_mientras_apple_contestaba_410_no_se_da_de_baja(world, gates):
    world.device()
    world.reminder("a1")
    world.reminder("a2")
    world.plan()
    gates.results["e1"] = push.Result.GONE
    gates.on_send = lambda: world.run("update push_devices set endpoint = 'nuevo'")
    assert world.deliver() == 60
    assert world.run("select gone_at from push_devices") == [(None,)]
    assert set(world.states().values()) == {"pending"}


def test_una_falla_pasajera_vuelve_a_pendiente_y_se_reintenta_hasta_las_2_horas(ready, gates):
    gates.results["e1"] = push.Result.RETRY
    assert ready.deliver() == 60
    assert one(ready) == "pending"
    assert ready.deliver(now=at("09:09")) == 60
    assert ready.deliver(now=at("09:10")) == 600
    assert ready.deliver(now=at("10:59")) == 600
    assert ready.deliver(now=at("11:00") + timedelta(seconds=1)) is None
    assert one(ready) == "skipped"
    assert len(gates.sent) == 4


@pytest.mark.parametrize("result, state", [(push.Result.NO_RESPONSE, "sent"), (push.Result.REJECTED, "skipped")])
def test_sin_respuesta_o_rechazado_no_se_reintenta(ready, gates, caplog, result, state):
    caplog.set_level(logging.INFO)
    gates.results["e1"] = result
    assert ready.deliver() is None
    assert one(ready) == state
    assert caplog.records and "e1" not in caplog.text and "Creatina" not in caplog.text


class Crash(BaseException):
    pass


def test_si_el_servidor_se_cae_entre_tomar_y_mandar_se_retoma_a_los_5_minutos(ready, gates):
    def crash():
        raise Crash

    gates.on_send = crash
    with pytest.raises(Crash):
        ready.deliver()
    assert one(ready) == "sending"
    gates.on_send, gates.sent = None, []
    assert ready.deliver(now=at("09:05")) == 60  # todavía puede ser de una corrida viva
    assert gates.sent == []
    assert ready.deliver(now=at("09:05") + timedelta(seconds=1)) is None
    assert len(gates.sent) == 1
    assert one(ready) == "sent"


def test_otro_envio_en_el_medio_no_manda_dos_veces(ready, gates):
    second = []

    def meanwhile():
        gates.on_send = None
        second.append(ready.deliver())

    gates.on_send = meanwhile
    assert ready.deliver() is None
    assert second == [60]  # lo ve tomado y vuelve a mirar en un minuto
    assert len(gates.sent) == 1


def test_el_envio_espera_el_candado_y_no_toma_lo_que_otro_ya_tomo(ready, gates):
    claimed = "update reminder_sends set state = 'sending', claimed_at = %s"
    result = while_queued(ready.url, ready.owner, ready.deliver, lambda conn: conn.execute(claimed, [at("09:00")]))
    assert result == 60
    assert gates.sent == []


def test_dos_envios_a_la_vez_no_mandan_dos_veces(world, gates):
    world.device()
    for number in range(25):
        world.reminder(f"a{number:02d}")
    world.plan()
    gates.on_send = lambda: time.sleep(0.005)
    threads = [threading.Thread(target=world.deliver) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(s[1] for s in gates.sent) == [f"a{n:02d}" for n in range(25)]


class Clock:
    def __init__(self):
        self.seconds = 0.0

    def __call__(self):
        return self.seconds


def test_a_los_40_segundos_deja_el_resto_pendiente(world, gates):
    world.device()
    for number in range(25):
        world.reminder(f"a{number:02d}")
    world.plan()
    clock = Clock()

    def slow():
        clock.seconds += 8

    gates.on_send = slow
    assert world.deliver(clock=clock) == 60
    assert len(gates.sent) == 5
    assert sorted(world.states().values()) == ["pending"] * 20 + ["sent"] * 5


def test_toma_todas_las_tandas(world, gates):
    world.device()
    for number in range(25):
        world.reminder(f"a{number:02d}")
    world.plan()
    gates.results["e1"] = push.Result.RETRY
    assert world.deliver() == 60
    assert len(gates.sent) == 25  # cada uno una vez por corrida


def test_sin_clave_no_se_toca_nada(ready, gates, env):
    env.delenv("VAPID_PRIVATE_KEY")
    before = ready.rows()
    ready.reminder("a2", "10:00")
    ready.plan()
    ready.enqueue()
    assert ready.deliver() is None
    assert ready.deliver(now=at("08:00")) is None
    ready.run_all(at("09:00"))
    assert ready.rows() == before
    assert (gates.published, gates.sent) == ([], [])


# --- cada 6 horas --------------------------------------------------------------------------------


def test_la_corrida_planea_encola_manda_lo_atrasado_y_limpia(world, gates, make_account):
    other = make_account("beto")
    world.device()
    world.device("e-beto", owner=other.id)
    world.reminder("a1", "09:00")
    world.reminder("a2", "12:00", owner=other.id)
    world.plan(at("08:00"))  # nunca se encoló: quedó atrasado
    world.device("viejo")
    world.device("reciente")
    world.run("update push_devices set gone_at = %s where endpoint = 'viejo'", [at("09:00") - timedelta(days=31)])
    world.run("update push_devices set gone_at = %s where endpoint = 'reciente'", [at("09:00") - timedelta(days=29)])
    world.run(
        "insert into reminder_sends (device_id, reminder_id, day, time_of_day, due_at, state) "
        "select id, 'x', d, '09:00', d::timestamptz, 'sent' from push_devices, "
        "unnest(array['2026-12-13', '2026-12-15']) d where endpoint = 'e1'"
    )
    world.run_all(at("09:30"))
    assert [s[:2] for s in gates.sent] == [("e1", "a1")]
    assert (other.id, at("12:00")) in gates.published
    assert sorted(e for (e,) in world.run("select endpoint from push_devices")) == ["e-beto", "e1", "reciente"]
    assert world.run("select day from reminder_sends where reminder_id = 'x'") == [("2026-12-15",)]


def test_la_falla_de_una_cuenta_no_frena_a_las_demas(world, gates, make_account, caplog):
    other = make_account("beto")
    world.device("roto", zone="Marte/Olympus")
    world.device("sano", owner=other.id)
    world.reminder()
    world.reminder(owner=other.id)
    original = service.plan_rows

    def fail_first(conn, owner_id, now):
        if owner_id == world.owner:
            raise RuntimeError("esta cuenta falla")
        original(conn, owner_id, now)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(service, "plan_rows", fail_first)
        world.run_all(at("08:00"))
    assert gates.published == [(other.id, at("09:00"))]
    assert "falla" in caplog.text or "RuntimeError" in caplog.text


def test_el_tope_de_la_cola_en_la_corrida_es_uno_solo_para_todas_las_cuentas(world, gates, make_account, monkeypatch):
    monkeypatch.setattr(service, "RUN_BUDGET", 0.3)
    world.device()
    world.reminder()
    for number in range(5):
        other = make_account(f"cuenta{number}")
        world.device(f"otro{number}", owner=other.id)
        world.reminder(owner=other.id)
    gates.queue_delay = 0.2
    world.run_all(at("08:00"))
    assert len(gates.published) == 2
    assert gates.timeouts[1] < gates.timeouts[0] <= 0.3


def test_en_la_corrida_el_tiempo_de_planear_se_descuenta_del_de_mandar(ready, gates, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(service.time, "monotonic", clock)

    def slow(*args, **options):
        clock.seconds += service.CLAIM_FOR  # encolar se llevó todo el tiempo

    ready.reminder("a2", "12:00")
    monkeypatch.setattr(queue, "publish", slow)
    ready.run_all(at("09:00"))
    assert gates.sent == []
    assert ("a1", MONDAY, "09:00") in ready.states()


def test_un_dispositivo_con_zona_rota_no_frena_a_los_demas(world, gates):
    world.device("roto", zone="Marte/Olympus")
    world.device("sano")
    world.reminder()
    world.plan()
    assert [row[2] for row in world.rows()] == [at("09:00")]


# --- el enganche en la sincronización -------------------------------------------------------------


@pytest.fixture
def phone(api, pg, gates, monkeypatch):
    monkeypatch.setattr(service, "utcnow", lambda: at("08:00"))
    world = World(pg, api.account)
    world.device()

    def sync(*changes):
        response = api.post("/api/sync", json={"schema": 1, "cursor": 0, "changes": list(changes)})
        assert response.status_code == 200, response.text
        return response.json()

    world.sync = sync
    return world


def test_sincronizar_un_aviso_lo_planea_y_lo_encola(phone, gates):
    phone.sync(put("reminders", reminder()))
    assert [(r[2], r[3], r[4]) for r in phone.rows()] == [(at("09:00"), "pending", True)]
    assert gates.published == [(phone.owner, at("09:00"))]
    phone.sync(put("reminders", reminder(updated=stamp(1), isActive=False)))
    assert phone.rows() == []


def test_lo_que_no_es_un_aviso_no_planea_pero_igual_repone_lo_que_falta_encolar(phone, gates, monkeypatch):
    gates.queue_error = RuntimeError("sin cola")
    assert phone.sync(put("reminders", reminder()))["rejected"] == []
    assert [r[4] for r in phone.rows()] == [False]
    gates.queue_error = None
    monkeypatch.setattr(service, "plan_rows", lambda *_: pytest.fail("no había avisos en el lote"))
    phone.sync(put("routines", routine()))
    assert [r[4] for r in phone.rows()] == [True]
    assert len(gates.published) == 1


def test_una_cola_lenta_no_frena_la_sincronizacion(phone, gates, monkeypatch):
    monkeypatch.setattr(service, "REQUEST_BUDGET", 0.1)
    gates.queue_delay = 0.2
    phone.sync(put("reminders", reminder()), put("reminders", reminder("a2", timeOfDay="10:00")))
    assert [r[4] for r in phone.rows()] == [True, False]
    gates.queue_delay = 0
    phone.sync()
    assert [r[4] for r in phone.rows()] == [True, True]


def test_si_planear_falla_la_sincronizacion_igual_guarda(phone, monkeypatch):
    def broken(conn, owner_id, now):
        conn.execute("select 1 / 0")

    monkeypatch.setattr(service, "plan_rows", broken)
    assert phone.sync(put("reminders", reminder()))["rejected"] == []
    assert phone.run("select id from reminders") == [("a1",)]


def test_si_encolar_falla_por_la_base_la_sincronizacion_igual_contesta(phone, monkeypatch):
    def broken(*_):
        raise psycopg.OperationalError("se cortó")

    monkeypatch.setattr(service, "_unqueued", broken)
    assert phone.sync(put("reminders", reminder()))["rejected"] == []
