"""El registro del gasto de IA y sus topes. Datos inventados."""

import time
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import psycopg
import pytest

from server.accounts import store
from server.db import connect
from server.errors import ApiError
from server.food_ai import usage

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)


@pytest.fixture
def conn(pg):
    """Como la del pedido: cada transacción confirma al salir."""
    with connect(pg) as connection:
        connection.autocommit = True
        yield connection


def reserve(conn, amount=1_200, feature="label", now=NOW, account_id="una-cuenta") -> int:
    return usage.reserve(conn, account_id, feature, "modelo-de-prueba", amount, now)


def add_rows(conn, count, feature="label", cost=0, state="settled", month="2026-12", owner_id="una-cuenta"):
    conn.execute(
        "insert into ai_usage (owner_id, feature, month, model, cost_micro_usd, state) "
        "select %s, %s, %s, 'modelo-de-prueba', %s, %s from generate_series(1, %s)",
        [owner_id, feature, month, cost, state, count],
    )


def rows(conn) -> list[tuple]:
    return conn.execute("select id, owner_id, feature, month, model, cost_micro_usd, state from ai_usage order by id").fetchall()


def assert_month_cap(call):
    with pytest.raises(ApiError) as raised:
        call()
    assert (raised.value.status, raised.value.code) == (429, "month_cap")
    assert raised.value.message == "Llegaste al tope de este mes. Cargala a mano."


def test_el_mes_va_por_hora_argentina():
    assert usage.month_of(datetime(2027, 1, 1, 2, 59, tzinfo=UTC)) == "2026-12"
    assert usage.month_of(datetime(2027, 1, 1, 3, 0, tzinfo=UTC)) == "2027-01"


def test_reservar_anota_la_fila(conn):
    usage_id = reserve(conn)
    assert rows(conn) == [(usage_id, "una-cuenta", "label", "2026-12", "modelo-de-prueba", 1_200, "reserved")]


def test_ajustar_y_liberar(conn):
    settled, released = reserve(conn), reserve(conn)
    usage.settle(conn, settled, 437)
    usage.release(conn, released)
    assert [row[5:] for row in rows(conn)] == [(437, "settled"), (0, "released")]


def test_el_tope_de_plata_suma_todas_las_funciones_y_entra_justo(conn):
    add_rows(conn, 1, feature="plato", cost=4_998_800, owner_id="otra-cuenta")
    reserve(conn, 1_200)
    assert_month_cap(lambda: reserve(conn, 1))
    assert len(rows(conn)) == 2


def test_cien_fotos_por_mes(conn):
    add_rows(conn, 100, month="2026-11")
    add_rows(conn, 99)
    add_rows(conn, 1, state="released")
    reserve(conn)
    assert_month_cap(lambda: reserve(conn))


def test_una_reserva_huerfana_sigue_contando(conn):
    reserve(conn, 3_000_000)
    assert_month_cap(lambda: reserve(conn, 2_000_001))


def test_dos_a_la_vez_no_pasan_el_tope(pg, conn):
    add_rows(conn, 99)

    def attempt():
        with connect(pg) as other:
            other.autocommit = True
            try:
                return reserve(other)
            except ApiError as error:
                return error.code

    queued = "select count(*) from pg_locks where locktype = 'advisory' and not granted"
    with ThreadPoolExecutor(2) as pool:
        with psycopg.connect(pg) as holder:  # al salir confirma y suelta el candado
            holder.execute("select pg_advisory_xact_lock(3, 0)")
            futures = [pool.submit(attempt) for _ in range(2)]
            deadline = time.monotonic() + 10
            while holder.execute(queued).fetchone()[0] < 2:
                assert not any(future.done() for future in futures), "no esperó el candado"
                assert time.monotonic() < deadline, "nunca llegaron a pedir el candado"
                time.sleep(0.01)
        results = [future.result(timeout=10) for future in futures]
    assert sorted(type(result).__name__ for result in results) == ["int", "str"]
    assert "month_cap" in results
    assert len(rows(conn)) == 100


def test_borrar_la_cuenta_conserva_el_gasto_sin_el_dato_de_la_cuenta(conn, make_account):
    leaving, staying = make_account("ana"), make_account("beto")
    reserve(conn, account_id=leaving.id)
    reserve(conn, account_id=leaving.id, amount=500)
    reserve(conn, account_id=staying.id)
    store.delete(conn, leaving.id)
    assert [(row[1], row[5]) for row in rows(conn)] == [(None, 1_200), (None, 500), (staying.id, 1_200)]
