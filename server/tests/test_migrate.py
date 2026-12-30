import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import psycopg
import pytest

from server.migrate import BUSY, main, migrate
from server.sync.tables import TABLES

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted(path.name for path in (ROOT / "db" / "migrations").glob("*.sql"))


def applied(url):
    with psycopg.connect(url) as conn:
        return conn.execute("select name, applied_at from schema_migrations order by name").fetchall()


def test_migrar_dos_veces_no_hace_nada_la_segunda(empty_pg):
    assert migrate(empty_pg) == MIGRATIONS
    before = applied(empty_pg)
    assert [name for name, _ in before] == MIGRATIONS
    assert migrate(empty_pg) == []
    assert applied(empty_pg) == before


def test_una_base_que_ya_tiene_hasta_la_005_suma_comida_y_conserva_lo_suyo(empty_pg, monkeypatch, tmp_path):
    before = [name for name in MIGRATIONS if name < "006"]
    assert [name[:3] for name in before] == ["001", "002", "003", "004", "005"]
    for name in before:
        (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        assert migrate(empty_pg) == before
    with psycopg.connect(empty_pg) as conn:
        conn.execute("insert into accounts (id, username, username_key, password_hash) values ('ana', 'ana', 'ana', 'x')")
        conn.execute(
            "insert into exercise_maxes (owner_id, id, exercise_name, exercise_key, weight_kg, source, set_at, created_at, updated_at, rev) "
            "values ('ana', 'm1', 'Remo', 'remo', 61, 'manual', now(), now(), now(), 1)"
        )
        conn.execute(
            "insert into reminders (owner_id, id, name, time_of_day, days, is_active, created_at, updated_at, rev) "
            "values ('ana', 'a1', 'Creatina', '09:00', '[1]', true, now(), now(), 2)"
        )
        device = add_device(conn)
        add_send(conn, device)
    tables = ["accounts", "exercise_maxes", "reminders", "push_devices", "reminder_sends"]

    def rows():
        with psycopg.connect(empty_pg) as conn:
            # sin los vacíos: una migración posterior puede sumar columnas, que entran sin valor
            return {table: conn.execute(f"select jsonb_strip_nulls(to_jsonb(t)) from {table} t").fetchall() for table in tables}

    saved = rows()
    assert all(len(found) == 1 for found in saved.values())
    assert migrate(empty_pg) == [name for name in MIGRATIONS if name not in before]
    assert "006_food.sql" in [name for name, _ in applied(empty_pg)]
    assert rows() == saved
    with psycopg.connect(empty_pg) as conn:
        for table in ["food_entries", "custom_foods", "calorie_goals", "water_logs", "water_goals", "diet_days", "diet_notes", "food_marks", "runs", "lab_reports"]:
            assert conn.execute(f"select count(*) from {table}").fetchone() == (0,)


def test_una_base_que_ya_tiene_hasta_la_007_suma_los_nombres_anteriores(empty_pg, monkeypatch, tmp_path):
    before = [name for name in MIGRATIONS if name < "008"]
    for name in before:
        (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        assert migrate(empty_pg) == before
    assert migrate(empty_pg) == [name for name in MIGRATIONS if name not in before]
    assert "008_exercise_aliases.sql" in [name for name, _ in applied(empty_pg)]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select count(*) from exercise_aliases").fetchone() == (0,)


def test_con_la_tabla_en_uso_la_migracion_corta_sola_y_se_puede_repetir(empty_pg, monkeypatch, tmp_path):
    (tmp_path / "001_base.sql").write_text("create table en_uso (id int)", encoding="utf-8")
    # la primera sentencia entra y la segunda queda esperando: no puede quedar ni una ni la otra
    (tmp_path / "002_cambio.sql").write_text("create table nueva (id int); alter table en_uso add column x int", encoding="utf-8")
    monkeypatch.setattr("server.migrate.MIGRATIONS", tmp_path)
    monkeypatch.setenv("DATABASE_URL_UNPOOLED", empty_pg)
    with psycopg.connect(empty_pg, autocommit=True) as conn:
        conn.execute("create table schema_migrations (name text primary key, applied_at timestamptz not null default now())")
        conn.execute("create table en_uso (id int)")
        conn.execute("insert into schema_migrations (name) values ('001_base.sql')")

    with psycopg.connect(empty_pg) as app:
        app.execute("select * from en_uso")  # la transacción queda abierta, como un pedido en curso
        # si no cortara sola se quedaría esperando: así la prueba falla en vez de colgarse
        release = threading.Timer(15, app.rollback)
        release.start()
        try:
            started = time.monotonic()
            with pytest.raises(SystemExit) as stopped:
                main(["--si"])
            waited = time.monotonic() - started
        finally:
            release.cancel()
            release.join()

    assert stopped.value.code == BUSY
    assert 4 < waited < 12
    assert [name for name, _ in applied(empty_pg)] == ["001_base.sql"]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select to_regclass('nueva')").fetchone() == (None,)
    assert migrate(empty_pg) == ["002_cambio.sql"]


def test_las_columnas_coinciden_con_los_modelos(pg):
    common = {"owner_id", "rev", "deleted_at"}
    with psycopg.connect(pg) as conn:
        for table in TABLES.values():
            query = "select column_name from information_schema.columns where table_schema = 'public' and table_name = %s"
            rows = conn.execute(query, [table.sql_name])
            assert {name for (name,) in rows} == set(table.columns) | common, table.sql_name


def test_no_hay_claves_foraneas_y_estan_los_indices(pg):
    with psycopg.connect(pg) as conn:
        # las de cuentas sí las tienen; las de entrenamiento no
        query = "select count(*) from pg_constraint where contype = 'f' and conrelid::regclass::text = any(%s)"
        assert conn.execute(query, [[table.sql_name for table in TABLES.values()]]).fetchone() == (0,)
        indexes = " ".join(d for (d,) in conn.execute("select indexdef from pg_indexes where schemaname = 'public'"))
    for table in TABLES.values():
        assert f"ON public.{table.sql_name} USING btree (owner_id, rev)" in indexes
    assert "ON public.set_logs USING btree (owner_id, exercise_key, done_at)" in indexes


def add_device(conn, owner="ana", endpoint="https://push.test/1"):
    query = (
        "insert into push_devices (owner_id, endpoint, p256dh, auth, timezone, origin, session_version) "
        "values (%s, %s, 'p', 'a', 'UTC', 'https://app.test', 1) returning id"
    )
    return conn.execute(query, [owner, endpoint]).fetchone()[0]


def add_send(conn, device, state="pending", due="2026-12-21T12:00:00Z", time_of_day="09:00"):
    conn.execute(
        "insert into reminder_sends (device_id, reminder_id, day, time_of_day, due_at, state) "
        "values (%s, 'a1', '2026-12-21', %s, %s, %s)",
        [device, time_of_day, due, state],
    )


def test_las_tablas_de_envio_cuidan_sus_reglas(pg):
    with psycopg.connect(pg, autocommit=True) as conn:
        conn.execute(
            "insert into accounts (id, username, username_key, password_hash) values ('ana', 'ana', 'ana', 'x')"
        )
        device = add_device(conn)
        with pytest.raises(psycopg.errors.UniqueViolation):
            add_device(conn)
        with pytest.raises(psycopg.errors.ForeignKeyViolation):
            add_device(conn, "nadie", "https://push.test/2")

        for time_of_day, state in enumerate(["pending", "sending", "sent", "skipped"]):
            add_send(conn, device, state, time_of_day=f"0{time_of_day}:00")
        with pytest.raises(psycopg.errors.UniqueViolation):
            add_send(conn, device, time_of_day="00:00")
        with pytest.raises(psycopg.errors.CheckViolation):
            add_send(conn, device, "otro")
        with pytest.raises(psycopg.errors.NotNullViolation):
            add_send(conn, device, due=None)

        index = "select count(*) from pg_indexes where tablename = 'reminder_sends' and indexdef like %s"
        assert conn.execute(index, ["%(due_at) WHERE%"]).fetchone() == (1,)

        conn.execute("delete from push_devices where id = %s", [device])
        assert conn.execute("select count(*) from reminder_sends").fetchone() == (0,)


def run(env_vars, *args, stdin=""):
    env = {k: v for k, v in os.environ.items() if not k.startswith("DATABASE_URL")}
    return subprocess.run(
        [sys.executable, "-m", "server.migrate", *args], cwd=ROOT, env={**env, **env_vars},
        input=stdin, capture_output=True, text=True,
    )


def with_password(url):
    return url.replace("postgres@", "postgres:clave-secreta@")


def test_el_comando_pide_confirmacion_y_muestra_la_base_sin_la_clave(empty_pg):
    result = run({"DATABASE_URL": with_password(empty_pg)}, stdin="n\n")
    assert result.returncode != 0
    dbname = empty_pg.split("?")[0].rsplit("/", 1)[1]
    assert dbname in result.stdout
    assert "clave-secreta" not in result.stdout + result.stderr
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select to_regclass('schema_migrations')").fetchone() == (None,)


def test_el_comando_usa_la_direccion_sin_pool_y_con_si_no_pregunta(empty_pg):
    env_vars = {"DATABASE_URL": "postgresql://nadie@localhost:1/otra", "DATABASE_URL_UNPOOLED": empty_pg}
    result = run(env_vars, "--si")
    assert result.returncode == 0, result.stderr
    assert [name for name, _ in applied(empty_pg)] == MIGRATIONS


def test_el_comando_sin_direccion_avisa():
    result = run({}, "--si")
    assert result.returncode != 0
    assert "DATABASE_URL" in result.stderr


def test_una_base_ya_creada_con_la_primera_migracion_suma_las_nuevas_sin_perder_datos(empty_pg):
    """La carpeta de `npm run probar-nube` puede venir de antes."""
    first = ROOT / "db" / "migrations" / MIGRATIONS[0]
    with psycopg.connect(empty_pg, autocommit=True) as conn:
        conn.execute("create table schema_migrations (name text primary key, applied_at timestamptz not null default now())")
        conn.execute(first.read_text(encoding="utf-8"))
        conn.execute("insert into schema_migrations (name) values (%s)", [first.name])
        conn.execute(
            "insert into routines (owner_id, id, name, format_version, is_active, created_at, updated_at, rev) "
            "values ('fran', 'r1', 'x', 1, true, now(), now(), nextval('sync_rev'))"
        )
    assert migrate(empty_pg) == MIGRATIONS[1:]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select count(*) from routines").fetchone() == (1,)
        assert conn.execute("select count(*) from server_identity").fetchone() == (1,)


def test_la_semana_de_la_rutina_se_suma_sobre_las_rutinas_que_ya_estaban(empty_pg):
    """La 007 va después de publicadas las seis primeras, con rutinas guardadas."""
    with psycopg.connect(empty_pg, autocommit=True) as conn:
        conn.execute("create table schema_migrations (name text primary key, applied_at timestamptz not null default now())")
        for name in MIGRATIONS:
            if name >= "007":
                break
            conn.execute((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"))
            conn.execute("insert into schema_migrations (name) values (%s)", [name])
        conn.execute(
            "insert into routines (owner_id, id, name, format_version, is_active, created_at, updated_at, rev) "
            "values ('fran', 'r1', 'x', 1, true, now(), now(), nextval('sync_rev'))"
        )
        conn.execute(
            "insert into sessions (owner_id, id, routine_id, day_id, started_at, overrides, created_at, updated_at, rev) "
            "values ('fran', 's1', 'r1', 'd1', now(), '{}', now(), now(), nextval('sync_rev'))"
        )
    assert "007_routine_week.sql" in migrate(empty_pg)
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select current_week, week_cut_at from routines").fetchone() == (None, None)
        assert conn.execute("select week from sessions").fetchone() == (None,)


def test_la_009_suma_stock_sin_tocar_lo_tomado(empty_pg, monkeypatch, tmp_path):
    for name in MIGRATIONS:
        if name < "009":
            (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        migrate(empty_pg)
    with psycopg.connect(empty_pg) as conn:
        conn.execute(
            "insert into reminder_logs (owner_id, id, reminder_id, name, day, taken_at, created_at, updated_at, rev) "
            "values ('o', 'a1:2026-12-21', 'a1', 'Creatina', '2026-12-21', now(), now(), now(), 1)"
        )
    assert migrate(empty_pg) == ["009_stock.sql", "010_water.sql", "011_profile.sql", "012_diet.sql", "013_runs.sql", "014_lab_reports.sql", "015_ai_usage.sql"]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select id, amount, day_times from reminder_logs").fetchall() == [("a1:2026-12-21", None, None)]


def test_de_la_008_a_la_013_entran_en_orden_sobre_una_base_con_datos(empty_pg, monkeypatch, tmp_path):
    for name in MIGRATIONS:
        if name < "008":
            (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        migrate(empty_pg)
    stamps = "now(), now()"
    with psycopg.connect(empty_pg) as conn:
        conn.execute(
            "insert into reminders (owner_id, id, name, time_of_day, days, is_active, created_at, updated_at, rev) "
            f"values ('o', 'a1', 'Creatina', '09:00', '[1]', true, {stamps}, 1)"
        )
        conn.execute(
            "insert into reminder_logs (owner_id, id, reminder_id, name, day, taken_at, created_at, updated_at, rev) "
            f"values ('o', 'a1:2026-12-21', 'a1', 'Creatina', '2026-12-21', now(), {stamps}, 2)"
        )
        # una sesión viva y una borrada, las dos con puntajes; y un RM
        for id_, deleted, rev in (("s1", "null", 3), ("s2", "now()", 4)):
            conn.execute(
                "insert into sessions (owner_id, id, routine_id, day_id, started_at, heel_pain, knee_pain, overrides, created_at, updated_at, rev, deleted_at) "
                f"values ('o', '{id_}', 'r1', 'd1', now(), 2, 3, '{{}}', {stamps}, {rev}, {deleted})"
            )
        conn.execute(
            "insert into exercise_maxes (owner_id, id, exercise_name, exercise_key, weight_kg, source, set_at, created_at, updated_at, rev) "
            f"values ('o', 'm1', 'Dominadas', 'dominadas', 20, 'manual', now(), {stamps}, 5)"
        )
    assert migrate(empty_pg) == ["008_exercise_aliases.sql", "009_stock.sql", "010_water.sql", "011_profile.sql", "012_diet.sql", "013_runs.sql", "014_lab_reports.sql", "015_ai_usage.sql"]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select id, name, time_of_day from reminders").fetchall() == [("a1", "Creatina", "09:00")]
        assert conn.execute("select id, amount, day_times from reminder_logs").fetchall() == [("a1:2026-12-21", None, None)]
        assert conn.execute("select id, heel_pain, knee_pain, pains from sessions order by id").fetchall() == [("s1", 2, 3, None), ("s2", None, None, None)]
        assert conn.execute("select weight_kg, counts_body from exercise_maxes").fetchall() == [(20, None)]
        for table in ["exercise_aliases", "reminder_plans", "stock_events", "stock_notices", "water_logs", "water_goals", "injuries", "body_weights", "bodyweight_exercises", "diet_days", "diet_notes", "food_marks", "runs", "lab_reports"]:
            assert conn.execute(f"select count(*) from {table}").fetchone() == (0,), table

def test_las_carreras_se_suman_sin_tocar_lo_que_ya_estaba(empty_pg, monkeypatch, tmp_path):
    before = [name for name in MIGRATIONS if name < "013"]
    for name in before:
        (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        assert migrate(empty_pg) == before
    with psycopg.connect(empty_pg) as conn:
        conn.execute(
            "insert into food_marks (owner_id, id, day, meal, name, item_id, created_at, updated_at, rev) "
            "values ('ana', 'k1', '2026-12-21', 'lunch', 'Fruta', 'x', now(), now(), 1)"
        )
        saved = conn.execute("select * from food_marks").fetchall()
    assert "013_runs.sql" in migrate(empty_pg)
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select * from food_marks").fetchall() == saved
        assert conn.execute("select count(*) from runs").fetchone() == (0,)


def test_los_analisis_se_suman_sin_tocar_lo_que_ya_estaba(empty_pg, monkeypatch, tmp_path):
    before = [name for name in MIGRATIONS if name < "014"]
    assert len(before) == 13
    for name in before:
        (tmp_path / name).write_text((ROOT / "db" / "migrations" / name).read_text(encoding="utf-8"), encoding="utf-8")
    with monkeypatch.context() as patch:
        patch.setattr("server.migrate.MIGRATIONS", tmp_path)
        assert migrate(empty_pg) == before
    with psycopg.connect(empty_pg) as conn:
        conn.execute(
            "insert into runs (owner_id, id, day, name, created_at, updated_at, rev) "
            "values ('ana', 'c1', '2026-12-21', 'Ronda', now(), now(), 1)"
        )
        saved = conn.execute("select * from runs").fetchall()
    assert migrate(empty_pg) == ["014_lab_reports.sql", "015_ai_usage.sql"]
    with psycopg.connect(empty_pg) as conn:
        assert conn.execute("select * from runs").fetchall() == saved
        assert conn.execute("select count(*) from lab_reports").fetchone() == (0,)
