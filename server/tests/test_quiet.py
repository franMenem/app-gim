"""Uncaught errors: one safe line in the logs, nothing of the error. All data is made up."""

import asyncio
import logging

import psycopg
import pytest

from server import quiet

from .conftest import enter
from .rows import put, run, session
from .test_reminders_routes import DEVICE, body, key, register  # noqa: F401  (`key` is a fixture)
from .test_sync import post, sync

MARK = "zafiro-inventado"
BODY = {"code": "server_error", "message": "Algo falló en el servidor. Probá de nuevo."}


def execute(url: str, statement: str) -> None:
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(statement)


def always_fails(url: str, table: str) -> None:
    """Every write fails with "Failing row contains (...)", which includes the whole row."""
    execute(url, f"alter table {table} add constraint always_fails check (false) not valid")


@pytest.fixture
def logged(caplog, capsys):
    """Returns the only line of a failed request, after checking that the mark is nowhere."""
    # the test client logs the address it calls; that is not the server
    caplog.set_level(logging.WARNING, logger="httpx2")
    caplog.set_level(logging.DEBUG)

    def check(response, *hidden: str) -> str:
        assert (response.status_code, response.json()) == (500, BODY)
        out = capsys.readouterr()
        everything = caplog.text + out.out + out.err
        assert not [secret for secret in (MARK, *hidden) if secret in everything]
        assert not [record for record in caplog.records if record.exc_info or record.stack_info]
        [line] = [record.getMessage() for record in caplog.records if record.name == "server.quiet"]
        return line

    return check


@pytest.mark.parametrize("table, change", [
    ("runs", lambda: put("runs", run(name=MARK, notes=MARK))),
    ("sessions", lambda: put("sessions", session(dayName=MARK))),
])
def test_check_violation_does_not_log_the_row(api, pg, logged, table, change):
    always_fails(pg, table)
    line = logged(post(api, changes=[change()]))
    assert line.startswith("POST /api/sync CheckViolation sqlstate=23514 ")
    assert f"table={table}" in line and "constraint=always_fails" in line
    assert "server/app.py:" in line and "server/sync/service.py:" in line


def test_invalid_type_does_not_log_the_value(api, pg, logged):
    execute(pg, "alter table runs alter column notes type integer using null")
    line = logged(post(api, changes=[put("runs", run(notes=MARK))]))
    assert "InvalidTextRepresentation sqlstate=22P02" in line


def test_unique_violation_does_not_log_the_key(api, pg, logged):
    execute(pg, "create unique index one_name on runs (name)")
    sync(api, changes=[put("runs", run(name=MARK))])
    line = logged(post(api, changes=[put("runs", run(id="otra", name=MARK))]))
    assert "UniqueViolation sqlstate=23505" in line and "constraint=one_name" in line


def test_account_route_does_not_log_the_password_hash(client, make_account, pg, logged):
    api = enter(client, make_account(MARK.replace("-", "")))
    always_fails(pg, "accounts")
    response = api.post("/api/password", json={"current": "una clave de prueba", "next": "otra clave bien larga"})
    line = logged(response, "scrypt$", "zafiroinventado", "otra clave")
    assert line.startswith("POST /api/password CheckViolation ") and "table=accounts" in line


def test_reminder_route_does_not_log_the_push_keys(api, key, pg, logged):  # noqa: F811
    always_fails(pg, "push_devices")
    sent = body()
    line = logged(register(api), sent["endpoint"], sent["p256dh"], sent["auth"])
    assert line.startswith(f"PUT {DEVICE} CheckViolation ") and "table=push_devices" in line


@pytest.mark.parametrize("error", [KeyError(MARK), ValueError(f"bad value: {MARK}")])
def test_non_database_error_logs_only_its_class(api, monkeypatch, logged, error):
    def explode(*_):
        raise error

    monkeypatch.setattr("server.sync.service.sync", explode)
    line = logged(post(api))
    assert line.startswith(f"POST /api/sync {type(error).__name__} server/app.py:")


@pytest.mark.parametrize("cause", ["explicit", "implicit"])
def test_chained_errors_are_not_logged(api, monkeypatch, logged, cause):
    def explode(*_):
        try:
            raise KeyError(MARK)
        except KeyError as error:
            if cause == "explicit":
                raise RuntimeError(MARK) from error
            raise RuntimeError(MARK)

    monkeypatch.setattr("server.sync.service.sync", explode)
    line = logged(post(api))
    assert "RuntimeError" in line and "KeyError" not in line


def test_the_route_is_logged_as_a_template(client, make_account, monkeypatch, logged):
    api = enter(client, make_account(owner=True))

    def explode(*_):
        raise RuntimeError(MARK)

    monkeypatch.setattr("server.accounts.store.existing", explode)
    line = logged(api.post("/api/people/id-inventado/reset?q=consulta"), "id-inventado", "consulta")
    assert line.startswith("POST /api/people/{account_id}/reset RuntimeError ")


def test_a_new_route_is_covered_without_doing_anything(client, logged):
    from server.app import app

    @app.get("/api/test-only/{item}")
    def explode(item: str):
        raise RuntimeError(item)

    added = app.router.routes[-1]
    try:
        line = logged(client.get(f"/api/test-only/{MARK}"))
    finally:
        app.router.routes.remove(added)
    assert line.startswith("GET /api/test-only/{item} RuntimeError ")


def test_if_the_line_cannot_be_built_it_still_answers_500(api, monkeypatch, logged):
    def explode(*_):
        raise RuntimeError(MARK)

    monkeypatch.setattr("server.sync.service.sync", explode)
    monkeypatch.setattr(quiet, "_describe", explode)
    assert logged(post(api)) == "uncaught error; it could not be described"


def test_expected_errors_are_answered_as_before_and_not_logged(api, caplog):
    assert api.get("/api/nada").json()["code"] == "not_found"
    assert api.get("/api/sync").status_code == 405
    assert api.post("/api/password", json={"current": MARK}).status_code == 422
    assert post(api, changes=[]).status_code == 200
    assert not [record for record in caplog.records if record.name == "server.quiet"]


# --- the middleware on its own -------------------------------------------------------------------


def call(app, scope_type: str = "http") -> list:
    sent = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    asyncio.run(quiet.QuietErrors(app)({"type": scope_type, "method": "GET", "path": f"/{MARK}"}, receive, send))
    return sent


def test_with_the_response_already_started_it_only_logs(caplog):
    async def half(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        raise RuntimeError(MARK)

    assert [message["type"] for message in call(half)] == ["http.response.start"]
    assert "GET unmatched RuntimeError" in caplog.text and MARK not in caplog.text


@pytest.mark.parametrize("scope_type, error", [
    ("lifespan", RuntimeError), ("websocket", RuntimeError),
    ("http", asyncio.CancelledError), ("http", KeyboardInterrupt),
])
def test_what_is_not_an_http_error_passes_through(caplog, scope_type, error):
    async def explode(scope, receive, send):
        raise error()

    with pytest.raises(error):
        call(explode, scope_type)
    assert not caplog.records
