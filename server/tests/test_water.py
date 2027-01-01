"""The two water tables: they round-trip like the others."""

import pytest

from .rows import delete, put, stamp, water_goal, water_log
from .test_sync import Device, everything, post, sync

SIZES = "0001-01-01"
MINIMAL = [put("waterLogs", water_log()), put("waterGoals", water_goal())]
COMPLETE = [
    put("waterLogs", water_log(ml=500.0)),
    put("waterGoals", water_goal(ml=2000.0)),
    put("waterGoals", water_goal(SIZES, glassMl=300.0, bottleMl=750.0)),
]


def by_key(changes):
    return {(change["table"], change["row"]["id"]): change["row"] for change in changes}


@pytest.mark.parametrize("changes", [MINIMAL, COMPLETE], ids=["without optionals", "with optionals"])
def test_round_trip(api, changes):
    assert sync(api, 0, changes)["rejected"] == []
    response = post(api)
    assert "null" not in response.text
    assert by_key(response.json()["changes"]) == by_key(changes)


def test_goal_without_ml_overwrites_one_with_ml_and_leaves_the_sizes(api):
    iphone, computer = Device(api), Device(api)
    sizes = water_goal(SIZES, updated=stamp(1), glassMl=300.0, bottleMl=750.0)
    iphone.sync([put("waterGoals", water_goal(updated=stamp(1), ml=2000.0)), put("waterGoals", sizes)])
    computer.sync()
    computer.sync([put("waterGoals", water_goal(updated=stamp(2)))])
    iphone.sync()
    assert iphone.rows == everything(api) == {
        ("waterGoals", "2026-12-21"): water_goal(updated=stamp(2)), ("waterGoals", SIZES): sizes,
    }


def test_one_glass_per_device_keeps_both_and_deleting_removes_one(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("waterLogs", water_log("w1"))])
    computer.sync([put("waterLogs", water_log("w2"))])
    iphone.sync()
    computer.sync()
    assert set(iphone.rows) == set(computer.rows) == {("waterLogs", "w1"), ("waterLogs", "w2")}
    computer.sync([delete("waterLogs", "w1", stamp(10))])
    iphone.sync()
    assert set(iphone.rows) == set(everything(api)) == {("waterLogs", "w2")}


def test_two_accounts_do_not_see_each_others_water(api, api_for):
    other = api_for("beto")
    sync(api, 0, MINIMAL)
    assert sync(other)["changes"] == []
    sync(other, 0, [delete("waterLogs", "w1", stamp(9))])
    assert len(sync(api)["changes"]) == len(MINIMAL)


def without(row, field):
    return {key: value for key, value in row.items() if key != field}


@pytest.mark.parametrize(
    ("table", "row", "field"),
    [
        ("waterLogs", water_log("mala", day="2026-02-29"), "day"),
        ("waterLogs", without(water_log("mala"), "ml"), "ml"),
        ("waterLogs", water_log("mala", ml=0.0), "ml"),
        ("waterGoals", water_goal(glassMl=0.0) | {"id": "mala"}, "glassMl"),
        ("waterGoals", without(water_goal() | {"id": "mala"}, "day"), "day"),
    ],
)
def test_invalid_row_is_rejected(api, table, row, field):
    body = sync(api, 0, [put(table, row)])
    assert body["rejected"] == [{"table": table, "id": "mala", "reason": f"campo inválido: {field}"}]
    assert everything(api) == {}
