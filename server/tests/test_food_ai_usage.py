"""The AI spend record and its caps. Made-up data."""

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
    """Like the request's one: each transaction commits on exit."""
    with connect(pg) as connection:
        connection.autocommit = True
        yield connection


def reserve(conn, amount=1_200, feature="label", now=NOW, account_id="an-account") -> int:
    return usage.reserve(conn, account_id, feature, "test-model", amount, now)


def add_rows(conn, count, feature="label", cost=0, state="settled", month="2026-12", owner_id="an-account"):
    conn.execute(
        "insert into ai_usage (owner_id, feature, month, model, cost_micro_usd, state) "
        "select %s, %s, %s, 'test-model', %s, %s from generate_series(1, %s)",
        [owner_id, feature, month, cost, state, count],
    )


def rows(conn) -> list[tuple]:
    return conn.execute("select id, owner_id, feature, month, model, cost_micro_usd, state from ai_usage order by id").fetchall()


def assert_month_cap(call):
    with pytest.raises(ApiError) as raised:
        call()
    assert (raised.value.status, raised.value.code) == (429, "month_cap")
    assert raised.value.message == "Llegaste al tope de este mes. Cargala a mano."


def test_the_month_follows_argentina_time():
    assert usage.month_of(datetime(2027, 1, 1, 2, 59, tzinfo=UTC)) == "2026-12"
    assert usage.month_of(datetime(2027, 1, 1, 3, 0, tzinfo=UTC)) == "2027-01"


def test_reserving_records_the_row(conn):
    usage_id = reserve(conn)
    assert rows(conn) == [(usage_id, "an-account", "label", "2026-12", "test-model", 1_200, "reserved")]


def test_settle_and_release(conn):
    settled, released = reserve(conn), reserve(conn)
    usage.settle(conn, settled, 437)
    usage.release(conn, released)
    assert [row[5:] for row in rows(conn)] == [(437, "settled"), (0, "released")]


def test_the_money_cap_adds_every_feature_and_an_exact_fit_gets_in(conn):
    add_rows(conn, 1, feature="plate", cost=4_998_800, owner_id="another-account")
    reserve(conn, 1_200)
    assert_month_cap(lambda: reserve(conn, 1))
    assert len(rows(conn)) == 2


def test_a_hundred_photos_a_month(conn):
    add_rows(conn, 100, month="2026-11")
    add_rows(conn, 99)
    add_rows(conn, 1, state="released")
    reserve(conn)
    assert_month_cap(lambda: reserve(conn))


def test_an_orphan_reservation_keeps_counting(conn):
    reserve(conn, 3_000_000)
    assert_month_cap(lambda: reserve(conn, 2_000_001))


def test_two_at_once_do_not_get_past_the_cap(pg, conn):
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
        with psycopg.connect(pg) as holder:  # on exit it commits and releases the lock
            holder.execute("select pg_advisory_xact_lock(3, 0)")
            futures = [pool.submit(attempt) for _ in range(2)]
            deadline = time.monotonic() + 10
            while holder.execute(queued).fetchone()[0] < 2:
                assert not any(future.done() for future in futures), "did not wait for the lock"
                assert time.monotonic() < deadline, "they never asked for the lock"
                time.sleep(0.01)
        results = [future.result(timeout=10) for future in futures]
    assert sorted(type(result).__name__ for result in results) == ["int", "str"]
    assert "month_cap" in results
    assert len(rows(conn)) == 100


def test_deleting_the_account_keeps_the_spend_without_the_account(conn, make_account):
    leaving, staying = make_account("ana"), make_account("beto")
    reserve(conn, account_id=leaving.id)
    reserve(conn, account_id=leaving.id, amount=500)
    reserve(conn, account_id=staying.id)
    store.delete(conn, leaving.id)
    assert [(row[1], row[5]) for row in rows(conn)] == [(None, 1_200), (None, 500), (staying.id, 1_200)]
