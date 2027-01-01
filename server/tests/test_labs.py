"""Lab reports: owner account only, emptied on deletion, and their values never reach the logs.

All data is made up.
"""

import logging

import psycopg
import pytest

from .conftest import enter
from .rows import delete, lab_report, lab_result, put, run, stamp
from .test_sync import Device, everything, post, sync

FULL_RESULT = lab_result(
    "res2", name="Zafiro inventado", sample="orina", valueText="<0,77", unit="mg/dL", refText="1 a 2",
    labMark="MARCA-RARA", labAlert=True,
)
SECRETS = ["Zafiro inventado", "<0,77", "MARCA-RARA", "Laboratorio Ficticio", "nota muy privada", "Glucosa"]


def full_report(**fields):
    base = {"lab": "Laboratorio Ficticio", "note": "nota muy privada", "results": [lab_result(), FULL_RESULT]}
    return lab_report(**{**base, **fields})


def fetch(url: str, query: str):
    with psycopg.connect(url) as conn:
        return conn.execute(query).fetchall()


@pytest.fixture
def boss(client, make_account):
    return enter(client, make_account("duena", owner=True))


def test_lab_report_round_trips_in_camel_case_without_null(boss):
    changes = [put("labReports", full_report()), put("labReports", lab_report("lab2", source="ia")),
               put("labReports", lab_report("lab3", source="pdf"))]
    assert sync(boss, 0, changes)["rejected"] == []
    response = post(boss)
    assert "null" not in response.text
    assert "value_text" not in response.text and "lab_alert" not in response.text
    found = {change["row"]["id"]: change["row"] for change in response.json()["changes"]}
    assert found == {change["row"]["id"]: change["row"] for change in changes}


def test_editing_replaces_the_whole_row(boss, pg):
    sync(boss, 0, [put("labReports", full_report())])
    sync(boss, 0, [put("labReports", lab_report(updated=stamp(1)))])
    assert fetch(pg, "select lab, note, jsonb_array_length(results) from lab_reports") == [(None, None, 1)]


def test_deleting_leaves_no_value_in_the_database_and_a_newer_put_restores_it(boss, pg):
    sync(boss, 0, [put("labReports", full_report())])
    sync(boss, 0, [delete("labReports", "lab1", stamp(2))])
    query = "select day, lab, note, source, results, deleted_at is not null from lab_reports"
    assert fetch(pg, query) == [(None, None, None, None, None, True)]
    text = str(fetch(pg, "select to_jsonb(t) from lab_reports t"))
    assert not [secret for secret in SECRETS if secret in text]
    other = Device(boss)
    other.sync()
    assert other.rows == {}
    sync(boss, 0, [put("labReports", full_report(updated=stamp(3)))])
    assert everything(boss)["labReports", "lab1"]["lab"] == "Laboratorio Ficticio"


def test_values_exactly_at_the_limits_are_accepted(boss):
    result = lab_result(
        name="n" * 120, valueText="v" * 60, unit="u" * 30, refText="r" * 300, labMark="m" * 80, labAlert=False,
    )
    many = [lab_result(f"r{i}") for i in range(150)]
    changes = [
        put("labReports", lab_report(lab="l" * 80, note="n" * 1000, results=[result])),
        put("labReports", lab_report("lab2", results=many)),
    ]
    assert sync(boss, 0, changes)["rejected"] == []


def _without(row: dict, key: str) -> dict:
    return {k: v for k, v in row.items() if k != key}


@pytest.mark.parametrize(
    ("fields", "field"),
    [
        ({"day": "2026-02-30"}, "day"),
        ({"lab": "l" * 81}, "lab"),
        ({"note": "n" * 1001}, "note"),
        ({"source": "foto"}, "source"),
        ({"results": []}, "results"),
        ({"results": [lab_result(f"r{i}") for i in range(151)]}, "results"),
        ({"results": [lab_result(), lab_result()]}, "results"),
        ({"results": [lab_result(name="n" * 121)]}, "results"),
        ({"results": [lab_result(name="")]}, "results"),
        ({"results": [lab_result(valueText="v" * 61)]}, "results"),
        ({"results": [lab_result(valueText="")]}, "results"),
        ({"results": [lab_result(valueText=90)]}, "results"),
        ({"results": [lab_result(unit="u" * 31)]}, "results"),
        ({"results": [lab_result(unit=None)]}, "results"),
        ({"results": [lab_result(refText="r" * 301)]}, "results"),
        ({"results": [lab_result(labMark="m" * 81, labAlert=True)]}, "results"),
        ({"results": [lab_result(sample="saliva")]}, "results"),
        ({"results": [lab_result(labMark="H")]}, "results"),
        ({"results": [lab_result(labAlert=False)]}, "results"),
        ({"results": [_without(lab_result(), "sample")]}, "results"),
        ({"results": [lab_result(note="a\x00")]}, "results"),
    ],
)
def test_malformed_lab_report_is_rejected_without_blocking_the_rest(boss, fields, field):
    body = sync(boss, 0, [put("labReports", lab_report(**fields)), put("runs", run())])
    assert body["rejected"] == [{"table": "labReports", "id": "lab1", "reason": f"campo inválido: {field}"}]
    assert [change["table"] for change in body["changes"]] == ["runs"]


def test_non_owner_account_cannot_save_lab_reports_and_the_rest_goes_through(api, pg):
    changes = [put("labReports", full_report()), put("runs", run()), delete("labReports", "lab9", stamp(1))]
    body = sync(api, 0, changes)
    reason = "solo la cuenta dueña"
    assert body["rejected"] == [
        {"table": "labReports", "id": "lab1", "reason": reason},
        {"table": "labReports", "id": "lab9", "reason": reason},
    ]
    assert [change["table"] for change in body["changes"]] == ["runs"]
    assert fetch(pg, "select count(*) from lab_reports") == [(0,)]
    assert fetch(pg, "select count(*) from runs") == [(1,)]


def _break_table(url: str, table: str) -> None:
    """Every insert fails in the database, with the "Failing row contains (...)" which includes the whole row."""
    with psycopg.connect(url) as conn:
        conn.execute(f"alter table {table} add constraint always_fails check (false) not valid")


def test_if_saving_fails_only_the_type_and_code_are_logged(boss, pg, caplog, capsys):
    _break_table(pg, "lab_reports")
    caplog.set_level(logging.DEBUG)
    # the test client re-raises what would reach the platform logs
    response = post(boss, changes=[put("runs", run()), put("labReports", full_report())])
    assert (response.status_code, response.json()) == (
        500, {"code": "server_error", "message": "Algo falló en el servidor. Probá de nuevo."})
    out = capsys.readouterr()
    logged = caplog.text + out.out + out.err
    assert "CheckViolation" in logged and "23514" in logged
    assert not [secret for secret in SECRETS if secret in logged]
    assert not [record for record in caplog.records if record.exc_info]
    assert fetch(pg, "select count(*) from runs") == [(0,)]  # the whole request is rolled back


def test_non_database_error_does_not_echo_the_values_either(boss, caplog, monkeypatch):
    from server.sync import service

    def explode(state, incoming):
        raise KeyError(incoming[0].record["results"][1]["name"])

    monkeypatch.setattr(service, "_merge", explode)
    caplog.set_level(logging.DEBUG)
    assert post(boss, changes=[put("labReports", full_report())]).status_code == 500
    assert "KeyError" in caplog.text
    assert not [secret for secret in SECRETS if secret in caplog.text]


def test_a_request_with_a_lab_report_logs_the_same_safe_line(boss, pg, caplog):
    _break_table(pg, "lab_reports")
    assert post(boss, changes=[put("labReports", full_report())]).status_code == 500
    assert "table=lab_reports" in caplog.text and "constraint=always_fails" in caplog.text
    assert not [secret for secret in SECRETS if secret in caplog.text]
