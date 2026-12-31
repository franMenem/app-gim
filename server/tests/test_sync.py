import threading
import time

import psycopg
import pytest

from server.sync.tables import TABLES

from .rows import T0, delete, exercise_alias, exercise_max, put, routine, routine_day, routine_item, session, set_log, stamp


def post(api, cursor=0, changes=(), schema=1):
    return api.post("/api/sync", json={"schema": schema, "cursor": cursor, "changes": list(changes)})


def sync(api, cursor=0, changes=()):
    response = post(api, cursor, changes)
    assert response.status_code == 200, response.text
    return response.json()


class Device:
    """A minimal client: keeps the rows it receives and its cursor."""

    def __init__(self, api):
        self.api, self.cursor, self.rows = api, 0, {}

    def sync(self, changes=()):
        pending = list(changes)
        for change in pending:
            self.apply(change)
        while True:
            body = sync(self.api, self.cursor, pending[:200])
            pending = pending[200:]
            for change in body["changes"]:
                self.apply(change)
            self.cursor = body["cursor"]
            if not pending and not body["hasMore"]:
                return body

    def apply(self, change):
        if change["op"] == "put":
            self.rows[change["table"], change["row"]["id"]] = change["row"]
        else:
            self.rows.pop((change["table"], change["id"]), None)


def everything(api):
    device = Device(api)
    device.sync()
    return device.rows


def table_state(url):
    """All the rows with their rev, to check that nothing changed."""
    with psycopg.connect(url) as conn:
        return {
            table: conn.execute(f"select * from {table} order by owner_id, id").fetchall()
            for table in [t.sql_name for t in TABLES.values()]
        }


FULL = [
    put("routines", routine(durationWeeks=6, activatedAt=T0, currentWeek=2, weekCutAt=stamp(30, 5))),
    put("routineDays", routine_day(title="Pierna", notice="Cuidá la rodilla")),
    put(
        "routineItems",
        routine_item(
            tempo="3-1-1", targetLoad="72,5 kg", restSeconds=90, groupKey="A", notes="Ñandú",
            alternatives=[{"name": "Prensa", "note": "sin trabar"}, {"name": "Zancada"}],
        ),
    ),
    put(
        "sessions",
        session(finishedAt=stamp(60), week=2, heelPain=0, kneePain=3, notes="bien", overrides={"swaps": {"i1": "Prensa"}, "joins": [["i1", "i2"]]}),
    ),
    put("setLogs", set_log(itemId="i1", weightKg=72.5, reps=8, durationSeconds=30)),
    put("exerciseMaxes", exercise_max(weightKg=82.5, source="estimated", setAt=stamp(45, 1))),
]


def test_two_devices_end_up_the_same(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync(FULL[:3])
    computer.sync([put("sessions", session("s2", finishedAt=stamp(1)))])
    iphone.sync(FULL[3:])
    computer.sync()
    iphone.sync()
    assert iphone.rows == computer.rows
    assert len(iphone.rows) == 7
    for change in FULL:
        assert iphone.rows[change["table"], change["row"]["id"]] == change["row"]


def test_resending_the_same_request_changes_neither_rows_nor_rev(api, pg):
    changes = [*FULL, delete("setLogs", "l1", stamp(5))]
    first = sync(api, 0, changes)
    before = table_state(pg)
    again = sync(api, first["cursor"], changes)
    assert table_state(pg) == before
    assert again["cursor"] == first["cursor"]
    assert again["rejected"] == []
    # the set's put is now older than its deletion: the server's version comes back, only once
    assert again["changes"] == [delete("setLogs", "l1", stamp(5))]


def test_the_newest_wins_and_the_old_one_receives_the_server_version(api, pg):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("routines", routine(name="original", updated=stamp(1)))])
    computer.sync()
    computer.sync([put("routines", routine(name="compu", updated=stamp(10)))])
    iphone.sync()
    # the iPhone's cursor is already past that row's rev
    cursor = iphone.cursor
    before = table_state(pg)

    body = sync(api, cursor, [put("routines", routine(name="iphone viejo", updated=stamp(5)))])

    assert body["changes"] == [put("routines", routine(name="compu", updated=stamp(10)))]
    assert body["cursor"] == cursor
    assert body["hasMore"] is False
    assert body["rejected"] == []
    assert table_state(pg) == before


def test_with_the_same_timestamp_nothing_happens(api, pg):
    first = sync(api, 0, [put("routines", routine(name="primera", updated=stamp(1)))])
    before = table_state(pg)
    body = sync(api, first["cursor"], [put("routines", routine(name="segunda", updated=stamp(1)))])
    assert body["changes"] == [] and body["rejected"] == []
    body = sync(api, first["cursor"], [delete("routines", "r1", stamp(1))])
    assert body["changes"] == [] and body["rejected"] == []
    assert table_state(pg) == before


def test_timestamps_are_compared_as_dates_and_not_as_text(api):
    sync(api, 0, [put("routines", routine(name="vieja", updated="2026-12-21T10:00:00Z"))])
    # as text, "…00.001Z" is less than "…00Z"
    sync(api, 0, [put("routines", routine(name="nueva", updated="2026-12-21T10:00:00.001Z"))])
    sync(api, 0, [put("routines", routine(name="otro huso", updated="2026-12-21T12:00:00.000+03:00"))])
    assert everything(api)["routines", "r1"]["name"] == "nueva"


def test_deletion_reaches_the_other_device_and_an_older_put_does_not_revive_it(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("routines", routine(updated=stamp(1)))])
    computer.sync()
    computer.sync([delete("routines", "r1", stamp(10))])
    body = iphone.sync()
    assert body["changes"] == [delete("routines", "r1", stamp(10))]
    assert iphone.rows == {}

    body = sync(api, iphone.cursor, [put("routines", routine(name="tarde", updated=stamp(5)))])
    assert body["changes"] == [delete("routines", "r1", stamp(10))]
    assert everything(api) == {}


def test_older_deletion_does_not_delete_and_the_server_version_comes_back(api):
    first = sync(api, 0, [put("routines", routine(updated=stamp(10)))])
    body = sync(api, first["cursor"], [delete("routines", "r1", stamp(5))])
    assert body["changes"] == [put("routines", routine(updated=stamp(10)))]
    assert list(everything(api)) == [("routines", "r1")]


def test_newer_put_revives_a_deletion(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("routines", routine(updated=stamp(1))), delete("routines", "r1", stamp(2))])
    computer.sync()
    iphone.sync([put("routines", routine(name="de vuelta", updated=stamp(3)))])
    computer.sync()
    assert computer.rows == {("routines", "r1"): routine(name="de vuelta", updated=stamp(3))}


def test_newer_deletion_of_a_deleted_row_takes_another_rev(api):
    first = sync(api, 0, [put("routines", routine(updated=stamp(1))), delete("routines", "r1", stamp(2))])
    body = sync(api, first["cursor"], [delete("routines", "r1", stamp(3))])
    assert body["changes"] == [delete("routines", "r1", stamp(3))]
    assert body["cursor"] > first["cursor"]


def test_deleting_an_unknown_id_does_nothing(api, pg):
    before = table_state(pg)
    body = sync(api, 0, [delete("routines", "no-existe", stamp(1))])
    assert body == {"serverId": body["serverId"], "cursor": 0, "changes": [], "hasMore": False, "rejected": []}
    assert table_state(pg) == before


def test_the_same_id_several_times_in_a_request_is_applied_in_order(api):
    body = sync(
        api, 0,
        [
            put("routines", routine(name="uno", updated=stamp(1))),
            delete("routines", "r1", stamp(2)),
            put("routines", routine(name="tres", updated=stamp(3))),
            put("routines", routine(name="viejo", updated=stamp(2))),
        ],
    )
    assert body["changes"] == [put("routines", routine(name="tres", updated=stamp(3)))]


def test_routine_without_a_chosen_week_comes_back_without_those_fields(api):
    sync(api, 0, [put("routines", routine())])
    row = everything(api)["routines", "r1"]
    assert "currentWeek" not in row and "weekCutAt" not in row


def bad_row(**fields):
    return {**routine("mala"), **fields}


@pytest.mark.parametrize(
    "row",
    [
        bad_row(name=None),
        bad_row(name=5),
        bad_row(durationWeeks=None),
        bad_row(durationWeeks=1.5),
        bad_row(durationWeeks=10**12),
        bad_row(currentWeek=None),
        bad_row(currentWeek=2.5),
        bad_row(weekCutAt="2026-12-21"),
        bad_row(formatVersion="1"),
        bad_row(isActive=1),
        bad_row(updatedAt="ayer"),
        bad_row(updatedAt=1700000000),
        bad_row(updatedAt="2026-12-21T10:00:00"),
        bad_row(updatedAt="9999-12-31T23:59:59-23:00"),
        bad_row(name="con\x00nulo"),
        bad_row(name="x" * 20_000),
        {k: v for k, v in bad_row().items() if k != "name"},
    ],
)
def test_invalid_row_is_rejected_and_the_rest_go_in(api, row):
    body = sync(api, 0, [put("routines", routine("r0")), put("routines", row), put("routineDays", routine_day())])
    assert [(r["table"], r["id"]) for r in body["rejected"]] == [("routines", "mala")]
    assert body["rejected"][0]["reason"]
    assert sorted(everything(api)) == [("routineDays", "d1"), ("routines", "r0")]


@pytest.mark.parametrize(
    "change, expected",
    [
        (put("figures", {"id": "fig:x"}), {"table": "figures", "id": "fig:x", "reason": "tabla desconocida"}),
        (delete("figures", "fig:x", T0), {"table": "figures", "id": "fig:x", "reason": "tabla desconocida"}),
        (put("routines; drop table routines", {"id": "a"}), {"table": "routines; drop table routines", "id": "a", "reason": "tabla desconocida"}),
        ({"table": "routines", "op": "upsert", "id": "a"}, {"table": "routines", "id": "a", "reason": "operación desconocida"}),
        ({"table": "routines", "op": "put"}, {"table": "routines", "id": "", "reason": "falta la fila"}),
        ({"table": "routines", "op": "delete", "id": "a"}, {"table": "routines", "id": "a", "reason": "campo inválido: updatedAt"}),
        ({"table": "routines", "op": "delete", "updatedAt": T0}, {"table": "routines", "id": "", "reason": "campo inválido: id"}),
        ("basura", {"table": "", "id": "", "reason": "cambio mal formado"}),
        (put("routines", routine("")), {"table": "routines", "id": "", "reason": "campo inválido: id"}),
        (put("setLogs", set_log(exerciseKey="k" * 600)), {"table": "setLogs", "id": "l1", "reason": "campo inválido: exerciseKey"}),
    ],
)
def test_rejection_format(api, change, expected):
    body = sync(api, 0, [change, put("routines", routine("sigue"))])
    assert body["rejected"] == [expected]
    assert list(everything(api)) == [("routines", "sigue")]


def test_unstorable_text_is_rejected_without_breaking_the_response(api):
    # JSON allows a lone surrogate; UTF-8 and Postgres do not
    raw = (
        '{"schema":1,"cursor":0,"changes":[{"table":"routines","op":"delete","id":"a\\ud800","updatedAt":"' + T0 + '"},'
        '{"table":"sessions","op":"put","row":{"id":"s9","overrides":{"swaps":{"\\u0000":"x"},"joins":[]}}}]}'
    )
    response = api.post("/api/sync", content=raw, headers={"content-type": "application/json"})
    assert response.status_code == 200, response.text
    assert len(response.json()["rejected"]) == 2


@pytest.mark.parametrize(
    "table, row",
    [
        ("routineItems", routine_item("mala", alternatives=[{"name": "Pren\x00sa"}])),
        ("routineItems", routine_item("mala", alternatives=[{"name": "Prensa"}, {"name": "Zancada", "note": "\x00"}])),
        ("sessions", session("mala", overrides={"swaps": {"i1": "Pren\x00sa"}, "joins": []})),
        ("sessions", session("mala", overrides={"swaps": {"i\x001": "Prensa"}, "joins": []})),
        ("sessions", session("mala", overrides={"swaps": {}, "joins": [["i1", "i\x002"]]})),
    ],
)
def test_nested_null_character_is_rejected_without_blocking_the_rest(api, table, row):
    body = sync(api, 0, [put("routines", routine("r0")), put(table, row), put("routineDays", routine_day())])
    assert [(r["table"], r["id"]) for r in body["rejected"]] == [(table, "mala")]
    assert sorted(everything(api)) == [("routineDays", "d1"), ("routines", "r0")]


def test_deletion_with_a_null_character_in_the_id_is_rejected(api):
    body = sync(api, 0, [delete("routines", "ma\x00la", stamp(1)), put("routines", routine("r0"))])
    assert [r["reason"] for r in body["rejected"]] == ["campo inválido: id"]
    assert list(everything(api)) == [("routines", "r0")]


def test_extra_fields_are_ignored(api):
    body = sync(api, 0, [put("routines", {**routine(), "color": "rojo"})])
    assert body["rejected"] == []
    assert everything(api)["routines", "r1"] == routine()


def test_empty_fields_do_not_travel_as_null(api):
    changes = [
        put("routines", routine()),
        put("routineDays", routine_day()),
        put("routineItems", routine_item(alternatives=[{"name": "Prensa"}])),
        put("sessions", session()),
        put("setLogs", set_log()),
    ]
    sync(api, 0, changes)
    response = post(api)
    assert "null" not in response.text
    assert {(c["table"], c["row"]["id"]): c["row"] for c in response.json()["changes"]} == {
        (c["table"], c["row"]["id"]): c["row"] for c in changes
    }


@pytest.mark.parametrize("sent", ["2026-12-26T14:03:05.123Z", "2026-12-26T14:03:05.000Z", "2026-12-26T00:00:00.007Z"])
def test_timestamps_come_back_identical_with_milliseconds_and_Z(api, pg, sent):
    with psycopg.connect(pg, autocommit=True) as conn:
        conn.execute(f"alter database {conn.info.dbname} set timezone = 'America/Argentina/Buenos_Aires'")
    row = session(updated=sent, createdAt=sent, startedAt=sent, finishedAt=sent)
    sync(api, 0, [put("sessions", row)])
    assert everything(api)["sessions", "s1"] == row
    sync(api, 0, [delete("sessions", "s1", "2027-01-01T00:00:00.500Z")])
    assert sync(api)["changes"] == [delete("sessions", "s1", "2027-01-01T00:00:00.500Z")]


def series(count):
    return [put("setLogs", set_log(f"l{n:04d}", setNumber=n)) for n in range(count)]


def test_paginates_with_hasMore_without_skipping_or_repeating(api):
    changes = series(1200)
    for start in range(0, 1200, 200):
        sync(api, 0, changes[start : start + 200])

    cursor, pages, seen = 0, [], []
    while True:
        body = sync(api, cursor)
        pages.append((len(body["changes"]), body["hasMore"]))
        seen += [c["row"]["id"] for c in body["changes"]]
        assert body["cursor"] > cursor
        cursor = body["cursor"]
        if not body["hasMore"]:
            break

    assert pages == [(500, True), (500, True), (200, False)]
    assert seen == [f"l{n:04d}" for n in range(1200)]
    last = sync(api, cursor)
    assert last == {"serverId": last["serverId"], "cursor": cursor, "changes": [], "hasMore": False, "rejected": []}


def test_changes_interleave_the_tables_in_rev_order(api):
    for change in FULL:
        sync(api, 0, [change])
    assert [c["table"] for c in sync(api)["changes"]] == [c["table"] for c in FULL]


def test_with_exactly_500_there_is_no_more(api):
    changes = series(500)
    for start in range(0, 500, 200):
        sync(api, 0, changes[start : start + 200])
    body = sync(api)
    assert (len(body["changes"]), body["hasMore"]) == (500, False)


def test_200_changes_go_in_with_few_queries(api, monkeypatch):
    statements = []
    original = psycopg.Cursor.execute

    def counting(self, query, *args, **kwargs):
        statements.append(query)
        return original(self, query, *args, **kwargs)

    monkeypatch.setattr(psycopg.Cursor, "execute", counting)
    monkeypatch.setattr(psycopg.Cursor, "executemany", lambda *a, **k: pytest.fail("row by row"))
    changes = series(196) + FULL[:4]
    assert sync(api, 0, changes)["rejected"] == []
    assert len(statements) <= 15, len(statements)


def test_more_than_200_changes_422(api):
    response = post(api, 0, series(201))
    assert (response.status_code, response.json()["code"]) == (422, "invalid_request")


@pytest.mark.parametrize(
    "body",
    [
        {"schema": 1, "cursor": -1, "changes": []},
        {"schema": 1, "cursor": "0", "changes": []},
        {"schema": 1, "cursor": 2**63, "changes": []},
        {"schema": 1, "cursor": 0, "changes": {}},
        {"schema": 1, "cursor": 0},
        [],
    ],
)
def test_malformed_request_422(api, body):
    response = api.post("/api/sync", json=body)
    assert (response.status_code, response.json()["code"]) == (422, "invalid_request")


@pytest.mark.parametrize(
    "body",
    [
        {"schema": 2, "cursor": 0, "changes": []},
        {"schema": 2, "algo": "de otra forma"},
        {"schema": "1", "cursor": 0, "changes": []},
        {"schema": True, "cursor": 0, "changes": []},
        {"cursor": 0, "changes": []},
    ],
)
def test_unknown_schema_version_409(api, body):
    response = api.post("/api/sync", json=body)
    assert (response.status_code, response.json()["code"]) == (409, "update_required")


def test_without_cookie_401(api):
    api.cookies.clear()
    response = post(api)
    assert (response.status_code, response.json()["code"]) == (401, "no_access")


def test_with_the_database_down_500_without_details(api, env):
    env.setenv("DATABASE_URL", "postgresql://usuario:clave-secreta@localhost:1/nada")
    from fastapi.testclient import TestClient

    from server.app import app

    with TestClient(app, raise_server_exceptions=False, cookies=api.cookies, headers={"X-Account": api.account.id}) as quiet:
        response = post(quiet)
    assert (response.status_code, response.json()["code"]) == (500, "server_error")
    assert "clave-secreta" not in response.text


def test_request_waits_for_the_previous_one_to_finish(api, pg):
    """With the owner's lock held, another request can neither record nor read."""
    done = threading.Event()
    with psycopg.connect(pg) as holder:
        holder.execute("select pg_advisory_xact_lock(hashtext(%s))", [api.account.id])
        thread = threading.Thread(target=lambda: (sync(api, 0, [put("routines", routine())]), done.set()))
        thread.start()
        assert not done.wait(0.5)
        holder.commit()
    assert done.wait(5)
    thread.join()


def test_two_simultaneous_requests_leave_no_gaps_in_the_cursor(api):
    """While two devices write, a third one that only reads ends up with everything."""
    errors = []
    reader = Device(api)

    def write(prefix):
        try:
            for batch in range(20):
                sync(api, 0, [put("setLogs", set_log(f"{prefix}-{batch}-{n}")) for n in range(10)])
        except Exception as error:  # so the thread's failure reaches the test
            errors.append(error)

    threads = [threading.Thread(target=write, args=(prefix,)) for prefix in ["a", "b"]]
    for thread in threads:
        thread.start()
    while any(thread.is_alive() for thread in threads):
        reader.sync()
    for thread in threads:
        thread.join()
    reader.sync()

    assert errors == []
    assert len(reader.rows) == 400


def test_an_owner_does_not_see_anothers_data(service, make_account):
    fran, other_id = make_account("fran").id, make_account("otra").id
    service(fran, changes=[put("routines", routine(name="de Fran", updated=stamp(5)))])
    other = service(other_id)
    assert other["changes"] == [] and other["cursor"] == 0

    # same id: they are two different rows, and what is done to one does not touch the other
    service(other_id, changes=[put("routines", routine(name="de otra", updated=stamp(1)))])
    service(other_id, changes=[delete("routines", "r1", stamp(9))])
    assert service(fran)["changes"] == [put("routines", routine(name="de Fran", updated=stamp(5)))]


def test_deleted_1rm_reaches_the_other_device_and_the_previous_one_applies_again(api):
    iphone, computer = Device(api), Device(api)
    first = exercise_max("m1", stamp(1), setAt=stamp(1))
    second = exercise_max("m2", stamp(2), setAt=stamp(2), weightKg=64.0)
    iphone.sync([put("exerciseMaxes", first), put("exerciseMaxes", second)])
    computer.sync()
    computer.sync([delete("exerciseMaxes", "m2", stamp(10))])
    body = iphone.sync()
    assert body["changes"] == [delete("exerciseMaxes", "m2", stamp(10))]
    assert iphone.rows == everything(api) == {("exerciseMaxes", "m1"): first}


def test_previous_name_round_trips_is_deleted_and_revives(api):
    iphone, computer = Device(api), Device(api)
    first = exercise_alias(updated=stamp(1), renamedAt=stamp(1))
    iphone.sync([put("exerciseAliases", first)])
    assert computer.sync()["changes"] == [put("exerciseAliases", first)]
    computer.sync([delete("exerciseAliases", "sentadila", stamp(2))])
    assert iphone.sync()["changes"] == [delete("exerciseAliases", "sentadila", stamp(2))]
    again = exercise_alias(updated=stamp(3), renamedAt=stamp(3), toName="Sentadilla trasera")
    iphone.sync([put("exerciseAliases", again)])
    computer.sync()
    assert computer.rows == everything(api) == {("exerciseAliases", "sentadila"): again}


def test_two_accounts_do_not_see_each_others_previous_names(api, api_for):
    other = api_for("beto")
    mine = [put("exerciseAliases", exercise_alias(updated=stamp(5), toName="Prensa"))]
    theirs = [put("exerciseAliases", exercise_alias(updated=stamp(1)))]
    sync(api, 0, mine)
    assert sync(other)["changes"] == []
    assert sync(other, 0, theirs)["changes"] == theirs
    sync(other, 0, [delete("exerciseAliases", "sentadila", stamp(9))])
    assert sync(api)["changes"] == mine


def test_two_accounts_do_not_see_each_others_1rms(api, api_for):
    other = api_for("beto")
    mine = [put("exerciseMaxes", exercise_max(updated=stamp(5), weightKg=100.0))]
    theirs = [put("exerciseMaxes", exercise_max(updated=stamp(1), weightKg=40.0))]
    sync(api, 0, mine)
    assert sync(other)["changes"] == []
    assert sync(other, 0, theirs)["changes"] == theirs
    sync(other, 0, [delete("exerciseMaxes", "m1", stamp(9))])
    assert sync(api)["changes"] == mine


def test_two_accounts_with_the_same_ids_neither_see_nor_overwrite_each_other(api, api_for):
    other = api_for("beto")
    mine = [put("routines", routine(name="de Ana", updated=stamp(5))), put("sessions", session(updated=stamp(5)))]
    theirs = [put("routines", routine(name="de Beto", updated=stamp(1))), put("sessions", session(updated=stamp(1)))]
    sync(api, 0, mine)
    assert sync(other)["changes"] == []
    assert sync(other, 0, theirs)["changes"] == theirs
    sync(other, 0, [delete("routines", "r1", stamp(9)), delete("sessions", "s1", stamp(9))])
    assert sync(api)["changes"] == mine


def test_synced_data_is_committed_before_responding(api, pg, monkeypatch):
    """The response says "saved": it cannot go out with the transaction still open."""
    from server import db
    from server.sync import service as sync_service

    original, original_connect = sync_service.sync, psycopg.connect
    seen, opened = [], []

    def checked(conn, *args):
        result = original(conn, *args)
        with original_connect(pg) as other:
            seen.append((other.execute("select count(*) from routines").fetchone()[0], conn.closed))
        return result

    def counting(*args, **kwargs):
        opened.append(args)
        return original_connect(*args, **kwargs)

    monkeypatch.setattr(sync_service, "sync", checked)
    monkeypatch.setattr(db.psycopg, "connect", counting)
    response = post(api, 0, [put("routines", routine())])
    assert response.status_code == 200, response.text
    assert seen == [(1, False)]
    assert len(opened) == 1  # only one per request, shared between the access check and the route


@pytest.mark.parametrize(
    "change", ["delete from accounts where id = %s", "update accounts set disabled_at = now() where id = %s"]
)
def test_sync_of_account_deleted_or_disabled_while_awaiting_the_lock_gets_401_and_writes_nothing(api, pg, change):
    before = table_state(pg)
    responses = []
    with psycopg.connect(pg) as holder:
        holder.execute("select pg_advisory_xact_lock(hashtext(%s))", [api.account.id])
        thread = threading.Thread(target=lambda: responses.append(post(api, 0, [put("routines", routine())])))
        thread.start()
        # only once it is waiting for the lock: it has already passed the access check
        with psycopg.connect(pg, autocommit=True) as watcher:
            waiting = "select count(*) from pg_locks where locktype = 'advisory' and not granted"
            for _ in range(500):
                if watcher.execute(waiting).fetchone()[0]:
                    break
                time.sleep(0.01)
            else:
                pytest.fail("the request never reached the lock")
        holder.execute(change, [api.account.id])
        holder.commit()
    thread.join(5)
    assert (responses[0].status_code, responses[0].json()["code"]) == (401, "no_access")
    assert "set-cookie" not in responses[0].headers
    assert table_state(pg) == before


def server_id(api):
    return sync(api)["serverId"]


def ask(api, cursor, known, changes=()):
    body = {"schema": 1, "cursor": cursor, "changes": list(changes), "serverId": known}
    response = api.post("/api/sync", json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_response_carries_the_server_id_and_it_does_not_change(api):
    known = server_id(api)
    assert known
    body = ask(api, 0, known, [put("routines", routine())])
    assert body["serverId"] == known and "reset" not in body
    # with the cursor exactly at the last rev there is no reset
    again = ask(api, body["cursor"], known)
    assert again["serverId"] == known and "reset" not in again


def test_with_another_id_it_asks_to_start_over_without_applying_anything(api, pg):
    known = server_id(api)
    body = ask(api, 0, "otro-servidor", [put("routines", routine())])
    assert body == {"serverId": known, "reset": True, "cursor": 0, "changes": [], "hasMore": False, "rejected": []}
    assert table_state(pg)["routines"] == []
    assert server_id(api) == known


def test_cursor_past_the_last_rev_resets_and_changes_the_id(api, pg):
    """The database went back to an earlier point: the other devices have to find out too."""
    known = server_id(api)
    cursor = ask(api, 0, known, [put("routines", routine())])["cursor"]
    body = ask(api, cursor + 1000, known, [put("routines", routine("r2"))])
    assert body["reset"] is True and body["cursor"] == 0 and body["serverId"] != known
    assert len(table_state(pg)["routines"]) == 1
    # another device, with a cursor that reveals nothing, finds out from the identifier
    assert ask(api, cursor, known)["reset"] is True
    assert "reset" not in ask(api, 0, body["serverId"])


def test_greater_cursor_without_an_id_also_resets(api):
    assert sync(api, 7)["reset"] is True


def test_new_database_has_another_id(pg, empty_pg, api, env):
    from server.migrate import migrate

    first = server_id(api)
    migrate(empty_pg)
    with psycopg.connect(pg) as old, psycopg.connect(empty_pg) as new:  # the same account, in the new database
        row = old.execute("select id, username, username_key, password_hash from accounts").fetchone()
        new.execute("insert into accounts (id, username, username_key, password_hash) values (%s, %s, %s, %s)", row)
    env.setenv("DATABASE_URL", empty_pg)
    assert server_id(api) != first


def test_session_with_sets_is_never_left_deleted(api):
    """Whoever deletes it had not seen the sets: the session comes back, with a date just after."""
    cursor = sync(api, 0, [put("sessions", session(updated=stamp(1))), put("setLogs", set_log(updated=stamp(2)))])["cursor"]
    body = sync(api, cursor, [delete("sessions", "s1", stamp(10))])
    assert [(c["op"], c["row"]["updatedAt"]) for c in body["changes"]] == [("put", stamp(10, 1))]
    assert everything(api)["sessions", "s1"]


def test_set_arriving_after_the_deletion_revives_the_session(api):
    cursor = sync(api, 0, [put("sessions", session(updated=stamp(1))), delete("sessions", "s1", stamp(5))])["cursor"]
    sync(api, cursor, [put("setLogs", set_log(updated=stamp(3)))])
    rows = everything(api)
    assert rows["sessions", "s1"]["updatedAt"] == stamp(5, 1)
    assert rows["setLogs", "l1"]


def test_deleting_the_session_and_its_sets_in_the_same_request_does_not_revive_it(api):
    sync(api, 0, [put("sessions", session(updated=stamp(1))), put("setLogs", set_log(updated=stamp(1)))])
    sync(api, 0, [delete("sessions", "s1", stamp(5)), delete("setLogs", "l1", stamp(5))])
    assert everything(api) == {}


@pytest.mark.parametrize("delete_first", [True, False])
def test_with_the_same_timestamp_the_put_beats_the_deletion(api, delete_first):
    """Unticking on one device and ticking on another can fall on the same millisecond: better one too many than one
    missing."""
    sync(api, 0, [put("setLogs", set_log(updated=stamp(1)))])
    changes = [delete("setLogs", "l1", stamp(5)), put("setLogs", set_log(updated=stamp(5), reps=9))]
    for change in changes if delete_first else reversed(changes):
        sync(api, 0, [change])
    assert everything(api)["setLogs", "l1"]["reps"] == 9


# --- a live routine is never left without its days -------------------------------------------------------------------

PARTS = {"d1": ["i1", "i2"], "d2": ["i3", "i4"]}


def upload_routine():
    return [
        *[put("routineItems", routine_item(i, dayId=d)) for d, items in PARTS.items() for i in items],
        *[put("routineDays", routine_day(d)) for d in PARTS],
        put("routines", routine()),
    ]


def remove_routine(at, items=("i1", "i2", "i3", "i4")):
    return [
        delete("routines", "r1", at),
        *[delete("routineDays", d, at) for d in PARTS],
        *[delete("routineItems", i, at) for i in items],
    ]


def edit_routine(at):
    return [put("routines", routine(updated=at, currentWeek=2))]


def alive(api):
    return sorted(id for table, id in everything(api) if table in ("routines", "routineDays", "routineItems"))


WHOLE = ["d1", "d2", "i1", "i2", "i3", "i4", "r1"]


def test_deleting_a_routine_nobody_edited_still_deletes_it(api):
    sync(api, 0, upload_routine())
    sync(api, 0, remove_routine(stamp(10)))
    assert alive(api) == []


def test_editing_the_routine_after_the_deletion_restores_its_days_and_exercises(api):
    sync(api, 0, upload_routine())
    cursor = sync(api, 0, remove_routine(stamp(10)))["cursor"]
    body = sync(api, cursor, edit_routine(stamp(20)))
    # with the deletion's date + 1 ms, and in the same response
    assert sorted((c["op"], c["row"]["id"], c["row"]["updatedAt"]) for c in body["changes"] if c["table"] != "routines") == [
        ("put", id, stamp(10, 1)) for id in ("d1", "d2", "i1", "i2", "i3", "i4")
    ]
    assert alive(api) == WHOLE


def test_deletion_arriving_after_the_edit_does_not_leave_it_without_days(api):
    sync(api, 0, upload_routine())
    sync(api, 0, edit_routine(stamp(20)))
    sync(api, 0, remove_routine(stamp(10)))
    assert alive(api) == WHOLE


@pytest.mark.parametrize(
    "first, second",
    [
        (
            remove_routine(stamp(10), items=("i1",)),
            [delete("routineItems", i, stamp(10)) for i in ("i2", "i3", "i4")],
        ),
        (
            [delete("routines", "r1", stamp(10)), delete("routineDays", "d1", stamp(10))],
            [delete("routineDays", "d2", stamp(10)), *[delete("routineItems", i, stamp(10)) for i in ("i1", "i2", "i3", "i4")]],
        ),
    ],
    ids=["days-and-one-exercise", "between-the-days"],
)
def test_deletion_split_across_two_requests_restores_everything(api, first, second):
    sync(api, 0, upload_routine())
    sync(api, 0, edit_routine(stamp(20)))
    sync(api, 0, first)
    sync(api, 0, second)
    assert alive(api) == WHOLE


def test_exercise_removed_earlier_stays_deleted(api):
    sync(api, 0, upload_routine())
    sync(api, 0, [delete("routineItems", "i2", stamp(5))])
    sync(api, 0, remove_routine(stamp(10), items=("i1", "i3", "i4")))
    sync(api, 0, edit_routine(stamp(20)))
    assert alive(api) == [id for id in WHOLE if id != "i2"]


def test_after_being_restored_it_can_be_deleted_again(api):
    sync(api, 0, upload_routine())
    sync(api, 0, remove_routine(stamp(10)))
    sync(api, 0, edit_routine(stamp(20)))
    sync(api, 0, remove_routine(stamp(30)))
    sync(api, 0, [put("routineDays", routine_day("d1", updated=stamp(25)))])  # a stale send does not revive it
    assert alive(api) == []


def break_routine(pg, owner_id):
    """As the previous server left it: the routine live and its days and exercises deleted."""
    with psycopg.connect(pg) as conn:
        conn.execute(
            "update routines set deleted_at = null, updated_at = %s, rev = nextval('sync_rev') where owner_id = %s",
            [stamp(20), owner_id],
        )


def test_already_broken_routine_is_repaired_in_a_request_without_changes(api, pg):
    sync(api, 0, upload_routine())
    cursor = sync(api, 0, remove_routine(stamp(10)))["cursor"]
    break_routine(pg, api.account.id)
    body = sync(api, cursor)
    assert sorted(c["row"]["id"] for c in body["changes"]) == WHOLE
    assert alive(api) == WHOLE


def test_restoring_does_not_touch_another_accounts_routines(service, make_account, pg):
    ana, beto = make_account("ana").id, make_account("beto").id
    for owner in (ana, beto):
        service(owner, changes=upload_routine())
        service(owner, changes=remove_routine(stamp(10)))
    break_routine(pg, ana)

    # the same ids, broken in one account and properly deleted in the other
    before = table_state(pg)
    assert [c for c in service(beto)["changes"] if c["op"] == "put"] == []
    assert table_state(pg) == before

    break_routine(pg, beto)
    before = table_state(pg)
    service(ana)
    after = table_state(pg)
    for table, rows in before.items():
        assert [r for r in after[table] if r[0] == beto] == [r for r in rows if r[0] == beto], table
