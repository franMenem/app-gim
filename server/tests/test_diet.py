"""The diet, the guidelines and what is logged without an amount: they round-trip like the other tables."""

import pytest

from .rows import T0, delete, diet_day, diet_item, diet_note, food_mark, put, stamp
from .test_sync import Device, everything, post, sync

FULL_ITEM = diet_item(proteinPer100=9.0, units=2.0, unitName="unidad/unidades")
FULL = diet_day(weekdays=[1, 7], meals={
    "breakfast": [{"id": "o1", "name": "Tostadas", "items": [FULL_ITEM]}, {"id": "o2", "items": [{"id": "x2", "name": "Fruta"}]}],
    "una_comida_nueva": [],
})
CHANGES = [put("dietDays", FULL), put("dietNotes", diet_note()), put("foodMarks", food_mark())]


def by_key(changes):
    return {(change["table"], change["row"]["id"]): change["row"] for change in changes}


@pytest.mark.parametrize("changes", [CHANGES, [put("dietDays", diet_day(meals={})), put("dietNotes", diet_note(text=""))]])
def test_round_trip_with_nested_fields_in_camel_case(api, changes):
    assert sync(api, 0, changes)["rejected"] == []
    response = post(api)
    assert "null" not in response.text
    assert "food_id" not in response.text and "kcal_per100" not in response.text
    assert by_key(response.json()["changes"]) == by_key(changes)


@pytest.mark.parametrize(
    ("row", "field"),
    [
        (diet_day(weekdays=[0]), "weekdays"),
        (diet_day(weekdays=[8]), "weekdays"),
        (diet_day(weekdays=[1, 1]), "weekdays"),
        (diet_day(meals={"lunch": [{"id": "o", "items": [{"name": "sin id"}]}]}), "meals"),
        (diet_day(meals={"lunch": [{"items": []}]}), "meals"),
        (diet_day(meals={"lunch": [{"id": "o", "items": [{"id": "x", "name": "Pan", "grams": 60.0}]}]}), "meals"),
        (diet_day(meals={"lunch": [{"id": "o", "items": [{k: v for k, v in diet_item().items() if k != "measure"}]}]}), "meals"),
        (diet_day(meals={"lunch": [{"id": "o", "items": [diet_item(grams=0.0)]}]}), "meals"),
        (diet_day(meals={"lunch": [{"id": "o", "items": [diet_item(kcalPer100=-1.0)]}]}), "meals"),
    ],
)
def test_malformed_diet_is_rejected(api, row, field):
    assert sync(api, 0, [put("dietDays", row)])["rejected"] == [
        {"table": "dietDays", "id": "dd1", "reason": f"campo inválido: {field}"}]
    assert sync(api)["changes"] == []


def test_screen_limits_are_not_validated(api):
    row = diet_day(name="x" * 200, meals={"lunch": [{"id": "o", "items": [{"id": f"i{n}", "name": "y" * 300} for n in range(250)]}]})
    assert sync(api, 0, [put("dietDays", row)])["rejected"] == []


def test_deletion_reaches_the_other_device(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync(CHANGES)
    computer.sync()
    gone = [delete(change["table"], change["row"]["id"], stamp(10)) for change in CHANGES]
    computer.sync(gone)
    assert iphone.sync()["changes"] == gone
    assert iphone.rows == everything(api) == {}


def test_two_accounts_neither_see_nor_overwrite_each_others_diet(api, api_for):
    other = api_for("beto")
    sync(api, 0, CHANGES)
    assert sync(other)["changes"] == []
    theirs = [put("dietNotes", diet_note(updated=T0, text="otras"))]
    assert sync(other, 0, theirs)["changes"] == theirs
    assert by_key(sync(api)["changes"]) == by_key(CHANGES)
