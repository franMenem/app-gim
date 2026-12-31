"""Lesiones, peso corporal y ejercicios con peso corporal. Todos los datos son inventados."""

from pathlib import Path

import psycopg

from server.migrate import migrate

from .rows import body_weight, bodyweight_exercise, delete, exercise_max, injury, put, session, set_log, stamp
from .test_migrate import MIGRATIONS, ROOT
from .test_sync import Device, everything, sync


def fetch(url: str, query: str):
    with psycopg.connect(url) as conn:
        return conn.execute(query).fetchall()


def test_el_perfil_va_y_vuelve(api):
    iphone, computer = Device(api), Device(api)
    changes = [
        put("injuries", injury()),
        put("bodyWeights", body_weight()),
        put("bodyweightExercises", bodyweight_exercise()),
        put("exerciseMaxes", exercise_max(countsBody=True, weightKg=0.0)),
        put("sessions", session(pains={"x1": 4, "x2": 0})),
    ]
    iphone.sync(changes)
    computer.sync()
    assert computer.rows == everything(api) == iphone.rows
    assert computer.rows[("sessions", "s1")]["pains"] == {"x1": 4, "x2": 0}
    assert computer.rows[("exerciseMaxes", "m1")]["countsBody"] is True


def test_una_lesion_con_nombre_largo_o_repetido_no_se_rechaza(api):
    body = sync(api, 0, [put("injuries", injury(name="a" * 500)), put("injuries", injury("x2", name="a" * 500))])
    assert body["rejected"] == []


def test_borrar_vacia_el_contenido_en_la_base_y_un_alta_mas_nueva_lo_recupera(api, pg):
    sync(api, 0, [put("injuries", injury()), put("bodyWeights", body_weight())])
    sync(api, 0, [delete("injuries", "x1", stamp(2)), delete("bodyWeights", "2026-12-21", stamp(2))])
    assert fetch(pg, "select name, deleted_at is not null from injuries") == [("", True)]
    assert fetch(pg, "select kg, deleted_at is not null from body_weights") == [(0, True)]
    again = [put("injuries", injury(updated=stamp(3))), put("bodyWeights", body_weight(updated=stamp(3)))]
    sync(api, 0, again)
    assert fetch(pg, "select name from injuries") == [("Hombro",)]
    assert fetch(pg, "select kg from body_weights") == [(80,)]


def test_borrar_una_sesion_vacia_sus_puntajes_y_si_revive_vuelve_sin_ellos(api, pg):
    sync(api, 0, [put("sessions", session(heelPain=3, kneePain=1, pains={"x1": 4}))])
    sync(api, 0, [delete("sessions", "s1", stamp(2))])
    assert fetch(pg, "select heel_pain, knee_pain, pains from sessions") == [(None, None, None)]
    body = sync(api, 0, [put("setLogs", set_log(updated=stamp(3)))])
    revived = next(c["row"] for c in body["changes"] if c["table"] == "sessions")
    assert not {"heelPain", "kneePain", "pains"} & revived.keys()


def test_la_migracion_vacia_las_sesiones_ya_borradas_y_no_toca_las_vivas(empty_pg, monkeypatch, tmp_path):
    before = [name for name in MIGRATIONS if name < "011"]
    for name in before:
        (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        migrate(empty_pg)
    with psycopg.connect(empty_pg) as conn:
        for id, gone in (("viva", None), ("borrada", "2026-12-21T10:00:00Z")):
            conn.execute(
                "insert into sessions (owner_id, id, routine_id, day_id, started_at, heel_pain, knee_pain, overrides, "
                "created_at, updated_at, rev, deleted_at) "
                "values ('ana', %s, 'r1', 'd1', now(), 2, 3, '{}', now(), now(), nextval('sync_rev'), %s)",
                [id, gone],
            )
    assert "011_profile.sql" in migrate(empty_pg)
    assert fetch(empty_pg, "select id, heel_pain, knee_pain from sessions order by id") == [("borrada", None, None), ("viva", 2, 3)]


def test_un_puntaje_que_no_es_un_entero_se_rechaza(api):
    body = sync(api, 0, [put("sessions", session(pains={"x1": 1.5}))])
    assert [r["reason"] for r in body["rejected"]] == ["campo inválido: pains"]
