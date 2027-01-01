"""What only the owner account can do: see people, invite, give out password links and suspend."""

from datetime import UTC, datetime, timedelta

import psycopg
import pytest

from .conftest import PASSWORD, enter, forbid_database, while_queued
from .rows import (
    injury, body_weight, bodyweight_exercise,
    calorie_goal, custom_food, exercise_alias, exercise_max, food_entry, put, reminder, reminder_log, routine, routine_day, routine_item, session,
    set_log, water_goal, water_log, reminder_plan, stock_event,
    diet_day, diet_note, food_mark, run,
)

OWNER_ROUTES = [
    ("GET", "/api/people"),
    ("POST", "/api/people/invite"),
    ("POST", "/api/people/cancel-invites"),
    ("POST", "/api/people/{id}/reset"),
    ("POST", "/api/people/{id}/access"),
]
SYNCED = [
    "routines", "routine_days", "routine_items", "sessions", "set_logs", "exercise_maxes", "reminders", "reminder_logs",
    "food_entries", "custom_foods", "calorie_goals", "exercise_aliases",
    "water_logs", "water_goals", "reminder_plans", "stock_events",
    "injuries", "body_weights", "bodyweight_exercises",
    "diet_days", "diet_notes", "food_marks",
    "runs",
    "lab_reports",  # only the owner account stores it: it is not in `ALL_ROWS`
]
ALL_ROWS = [
    put("routines", routine()),
    put("routineDays", routine_day()),
    put("routineItems", routine_item()),
    put("sessions", session()),
    put("setLogs", set_log()),
    put("exerciseMaxes", exercise_max()),
    put("reminders", reminder()),
    put("reminderLogs", reminder_log()),
    put("foodEntries", food_entry()),
    put("customFoods", custom_food()),
    put("calorieGoals", calorie_goal()),
    put("exerciseAliases", exercise_alias()),
    put("waterLogs", water_log()),
    put("waterGoals", water_goal()),
    put("reminderPlans", reminder_plan()),
    put("stockEvents", stock_event()),
    put("injuries", injury()),
    put("bodyWeights", body_weight()),
    put("bodyweightExercises", bodyweight_exercise()),
    put("dietDays", diet_day()),
    put("dietNotes", diet_note()),
    put("foodMarks", food_mark()),
    put("runs", run()),
]
SYNC = {"schema": 1, "cursor": 0, "changes": []}


@pytest.fixture
def boss(client, make_account):
    return enter(client, make_account("duena", owner=True))


def snapshot(url):
    with psycopg.connect(url) as conn:
        return {
            table: sorted(map(str, conn.execute(f"select * from {table}").fetchall()))
            for table in ["accounts", "account_links", *SYNCED]
        }


def owners_of_rows(url):
    with psycopg.connect(url) as conn:
        return {
            table: sorted(owner for (owner,) in conn.execute(f"select owner_id from {table}").fetchall())
            for table in SYNCED
        }


def send(client, method, path, target, **kwargs):
    body = {"/api/password": {"current": PASSWORD, "next": "otra clave bien larga"}}.get(path, {"enabled": False})
    if method == "GET":
        return client.get(path.format(id=target), **kwargs)
    return client.post(path.format(id=target), json=body, **kwargs)


def set_access(client, account_id, enabled):
    return client.post(f"/api/people/{account_id}/access", json={"enabled": enabled})


@pytest.mark.parametrize("method, path", OWNER_ROUTES)
def test_non_owner_gets_403_and_without_cookie_401(api, make_account, pg, method, path):
    from server.accounts import links
    from server.db import connect

    other = make_account("beto")
    with connect(pg) as conn:
        links.create_link(conn, "invite")
    before = snapshot(pg)
    response = send(api, method, path, other.id)
    assert (response.status_code, response.json()["code"]) == (403, "not_owner")
    api.cookies.clear()
    response = send(api, method, path, other.id)
    assert (response.status_code, response.json()["code"]) == (401, "no_access")
    assert snapshot(pg) == before


@pytest.mark.parametrize("method, path", [("POST", "/api/password"), *OWNER_ROUTES])
def test_X_Account_of_another_account_gets_401_and_changes_nothing(boss, make_account, pg, monkeypatch, method, path):
    from server import db
    from server.accounts import links

    other = make_account("beto")
    with db.connect(pg) as conn:
        links.create_link(conn, "invite")
    before = snapshot(pg)
    with monkeypatch.context() as patch:
        forbid_database(patch)
        response = send(boss, method, path, other.id, headers={"X-Account": other.id})
    assert (response.status_code, response.json()["code"]) == (401, "no_access")
    assert "set-cookie" not in response.headers
    assert snapshot(pg) == before


def test_inviting_gives_a_link_that_creates_a_regular_account(boss):
    response = boss.post("/api/people/invite")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"token", "expiresAt"} and body["expiresAt"].endswith("Z")
    lifetime = datetime.fromisoformat(body["expiresAt"]) - datetime.now(UTC)
    assert abs(lifetime - timedelta(days=7)) < timedelta(minutes=1)
    used = boss.post("/api/links/use", json={"token": body["token"], "username": "beto", "password": PASSWORD})
    assert used.status_code == 204
    people = boss.get("/api/people").json()["people"]
    assert [(p["username"], p["isOwner"]) for p in people] == [("duena", True), ("beto", False)]


def test_pending_invites_are_counted_and_cancelled(boss, make_account, pg):
    tokens = [boss.post("/api/people/invite").json()["token"] for _ in range(3)]
    with psycopg.connect(pg, autocommit=True) as conn:
        one = "(select min(token_hash) from account_links)"
        conn.execute(f"update account_links set expires_at = now() where token_hash = {one}")
    assert boss.get("/api/people").json()["pendingInvites"] == 2  # the expired one does not count
    reset = boss.post(f"/api/people/{make_account('beto').id}/reset").json()["token"]
    assert boss.post("/api/people/cancel-invites").status_code == 204
    assert boss.get("/api/people").json()["pendingInvites"] == 0
    for token in tokens:
        assert boss.post("/api/links/check", json={"token": token}).status_code == 410
    assert boss.post("/api/links/check", json={"token": reset}).status_code == 200


def test_the_password_link_belongs_to_that_person(boss, make_account):
    beto = make_account("beto")
    response = boss.post(f"/api/people/{beto.id}/reset")
    assert response.status_code == 200
    token = response.json()["token"]
    assert boss.post("/api/links/check", json={"token": token}).json() == {"kind": "reset", "username": "beto"}


def test_the_owner_cannot_request_a_password_link_for_herself(boss, pg):
    """With the owner's session open, someone could change the password without knowing the current one."""
    before = snapshot(pg)
    response = boss.post(f"/api/people/{boss.account.id}/reset")
    assert (response.status_code, response.json()["code"]) == (422, "is_owner")
    assert "reset-link" in response.json()["message"]
    assert snapshot(pg) == before


@pytest.mark.parametrize("path", ["/api/people/no-existe/reset", "/api/people/no-existe/access"])
def test_unknown_account_404(boss, pg, path):
    before = snapshot(pg)
    response = boss.post(path, json={"enabled": False})
    assert (response.status_code, response.json()["code"]) == (404, "not_found")
    assert snapshot(pg) == before


def test_suspending_and_reactivating_keeps_the_data(boss, api_for, pg):
    beto = api_for("beto")
    assert beto.post("/api/sync", json={**SYNC, "changes": ALL_ROWS}).status_code == 200
    rows = owners_of_rows(pg)
    assert set_access(boss, beto.account.id, False).status_code == 204
    assert beto.post("/api/sync", json=SYNC).status_code == 401
    assert [p["disabled"] for p in boss.get("/api/people").json()["people"]] == [False, True]
    assert owners_of_rows(pg) == rows
    assert set_access(boss, beto.account.id, True).status_code == 204
    again = beto.post("/api/sync", json=SYNC)
    assert again.status_code == 200
    assert len(again.json()["changes"]) == len(ALL_ROWS)


@pytest.mark.parametrize("enabled", [False, True])
def test_the_owner_cannot_be_suspended(boss, enabled):
    response = set_access(boss, boss.account.id, enabled)
    assert (response.status_code, response.json()["code"]) == (422, "is_owner")
    assert boss.get("/api/people").status_code == 200


def test_people_returns_no_hashes_or_workouts(boss, api_for):
    beto = api_for("beto")
    beto.post("/api/sync", json={**SYNC, "changes": ALL_ROWS})
    body = boss.get("/api/people").json()
    assert set(body) == {"people", "pendingInvites"}
    assert [set(person) for person in body["people"]] == [{"id", "username", "isOwner", "disabled"}] * 2
    assert body["people"][1] == {"id": beto.account.id, "username": "beto", "isOwner": False, "disabled": False}


def test_delete_removes_the_account_and_its_rows_and_not_another_accounts(api, api_for, pg):
    from server.accounts import links, store
    from server.db import connect

    beto = api_for("beto")
    for who in [api, beto]:  # the same row identifiers in both
        assert who.post("/api/sync", json={**SYNC, "changes": ALL_ROWS}).status_code == 200
    with psycopg.connect(pg) as conn:  # neither of the two is the owner: lab reports are inserted directly
        for who in [api, beto]:
            conn.execute(
                "insert into lab_reports (owner_id, id, created_at, updated_at, rev) values (%s, 'lab1', now(), now(), 1)",
                [who.account.id],
            )
    with connect(pg) as conn:
        links.create_link(conn, "reset", beto.account.id)
        store.delete(conn, beto.account.id)
    with connect(pg) as conn:
        assert [account.id for account in store.all_accounts(conn)] == [api.account.id]
        assert conn.execute("select count(*) from account_links").fetchone() == (0,)
    assert owners_of_rows(pg) == {table: [api.account.id] for table in SYNCED}


def test_delete_removes_its_devices_and_sends_and_not_another_accounts(api, api_for, pg):
    from server.accounts import store
    from server.db import connect

    beto = api_for("beto")
    with connect(pg) as conn:
        for who in [api, beto]:
            (device,) = conn.execute(
                "insert into push_devices (owner_id, endpoint, p256dh, auth, timezone, origin, session_version) "
                "values (%s, %s, 'p', 'a', 'UTC', 'https://app.test', 1) returning id",
                [who.account.id, f"https://push.test/{who.account.id}"],
            ).fetchone()
            conn.execute(
                "insert into reminder_sends (device_id, reminder_id, day, time_of_day, due_at, state) "
                "values (%s, 'a1', '2026-12-21', '09:00', now(), 'pending')",
                [device],
            )
            conn.execute(
                "insert into stock_notices (owner_id, reminder_id, container, due_at, state) "
                "values (%s, 'a1', 'a1:e1', now(), 'pending')",
                [who.account.id],
            )
    with connect(pg) as conn:
        store.delete(conn, beto.account.id)
    with connect(pg) as conn:
        assert conn.execute("select owner_id from push_devices").fetchall() == [(api.account.id,)]
        query = "select d.owner_id from reminder_sends s join push_devices d on d.id = s.device_id"
        assert conn.execute(query).fetchall() == [(api.account.id,)]
        assert conn.execute("select count(*) from reminder_sends").fetchone() == (1,)
        assert conn.execute("select owner_id from stock_notices").fetchall() == [(api.account.id,)]


def test_delete_waits_for_the_sync_in_progress(api, pg):
    from server.accounts import store
    from server.db import connect

    def delete():
        with connect(pg) as conn:
            store.delete(conn, api.account.id)

    def still_there(conn):
        assert conn.execute("select count(*) from accounts").fetchone() == (1,)

    while_queued(pg, api.account.id, delete, still_there)
    with connect(pg) as conn:
        assert store.all_accounts(conn) == []


@pytest.mark.parametrize("path", ["/api/people/{id}/reset", "/api/people/{id}/access"])
@pytest.mark.parametrize("account_id", ["%00", "abc%00def"])
def test_id_with_a_null_character_404(boss, path, account_id):
    response = send(boss, "POST", path, account_id)
    assert (response.status_code, response.json()) == (404, {"code": "not_found", "message": "Esa cuenta no existe."})
