import os
import subprocess
import sys
from pathlib import Path

import psycopg

from server.migrate import migrate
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
    """La 007 va después de publicadas las cuatro primeras, con rutinas guardadas."""
    with psycopg.connect(empty_pg, autocommit=True) as conn:
        conn.execute("create table schema_migrations (name text primary key, applied_at timestamptz not null default now())")
        for name in MIGRATIONS:
            if name >= "005":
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
