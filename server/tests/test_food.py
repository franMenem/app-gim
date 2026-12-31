"""The three Food tables: they round-trip like the training ones."""

import json

import pytest

from .rows import calorie_goal, custom_food, delete, food_entry, put, routine, stamp
from .test_sync import Device, everything, post, sync

MINIMAL = [
    put("foodEntries", food_entry()),
    put("customFoods", custom_food()),
    put("calorieGoals", calorie_goal()),
]
COMPLETE = [
    put("foodEntries", food_entry(proteinPer100=2.7, units=1.5, unitName="unidad/unidades", measure="ml", meal="snack")),
    put("customFoods", custom_food(basis="portion", protein=0.0, portionGrams=62.5)),
    put("calorieGoals", calorie_goal(kcal=2200.0)),
]


def by_key(changes):
    return {(change["table"], change["row"]["id"]): change["row"] for change in changes}


@pytest.mark.parametrize("changes", [MINIMAL, COMPLETE], ids=["sin opcionales", "con opcionales"])
def test_ida_y_vuelta_de_las_tres_tablas(api, changes):
    assert sync(api, 0, changes)["rejected"] == []
    response = post(api)
    assert "null" not in response.text
    assert by_key(response.json()["changes"]) == by_key(changes)


def test_un_objetivo_sin_kcal_pisa_a_uno_con_kcal(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync([put("calorieGoals", calorie_goal(updated=stamp(1), kcal=2200.0))])
    computer.sync()
    computer.sync([put("calorieGoals", calorie_goal(updated=stamp(2)))])
    iphone.sync()
    assert iphone.rows == everything(api) == {("calorieGoals", "2026-12-21"): calorie_goal(updated=stamp(2))}


@pytest.mark.parametrize("newest_first", [True, False])
def test_el_objetivo_del_mismo_dia_en_dos_dispositivos_deja_el_mas_nuevo(api, newest_first):
    old = put("calorieGoals", calorie_goal(updated=stamp(1), kcal=1800.0))
    new = put("calorieGoals", calorie_goal(updated=stamp(2), kcal=2400.0))
    iphone, computer = Device(api), Device(api)
    for device, change in [(iphone, new), (computer, old)] if newest_first else [(computer, old), (iphone, new)]:
        device.sync([change])
    iphone.sync()
    computer.sync()
    assert iphone.rows == computer.rows == everything(api) == {("calorieGoals", "2026-12-21"): new["row"]}


def test_un_borrado_de_cada_tabla_llega_al_otro(api):
    iphone, computer = Device(api), Device(api)
    iphone.sync(COMPLETE)
    computer.sync()
    gone = [delete(change["table"], change["row"]["id"], stamp(10)) for change in COMPLETE]
    computer.sync(gone)
    assert iphone.sync()["changes"] == gone
    assert iphone.rows == everything(api) == {}


def test_dos_cuentas_no_se_ven_ni_se_pisan_la_comida(api, api_for):
    other = api_for("beto")
    sync(api, 0, COMPLETE)
    assert sync(other)["changes"] == []
    assert sync(other, 0, MINIMAL)["changes"] == MINIMAL
    sync(other, 0, [delete(change["table"], change["row"]["id"], stamp(9)) for change in MINIMAL])
    assert by_key(sync(api)["changes"]) == by_key(COMPLETE)


def without(row, field):
    return {k: v for k, v in row.items() if k != field}


@pytest.mark.parametrize(
    "table, row, field",
    [
        ("foodEntries", food_entry("mala", day="2026-02-29"), "day"),
        ("foodEntries", food_entry("mala", grams=0.0), "grams"),
        ("foodEntries", food_entry("mala", kcalPer100=-1.0), "kcalPer100"),
        ("foodEntries", food_entry("mala", meal=1), "meal"),
        ("foodEntries", without(food_entry("mala"), "foodId"), "foodId"),
        ("customFoods", custom_food("mala", portionGrams=0.0), "portionGrams"),
        ("customFoods", custom_food("mala", basis=None), "basis"),
        ("customFoods", without(custom_food("mala"), "kcal"), "kcal"),
        ("calorieGoals", calorie_goal(kcal=None) | {"id": "mala"}, "kcal"),
        ("calorieGoals", without(calorie_goal() | {"id": "mala"}, "day"), "day"),
    ],
)
def test_una_fila_de_comida_invalida_se_rechaza_y_las_demas_entran(api, table, row, field):
    body = sync(api, 0, [put(table, row), put("routines", routine())])
    assert body["rejected"] == [{"table": table, "id": "mala", "reason": f"campo inválido: {field}"}]
    assert list(everything(api)) == [("routines", "r1")]


# JSON does not have them, but Python's reader accepts them; the last is an integer that does not fit in a float
@pytest.mark.parametrize("number", ["NaN", "Infinity", "-Infinity", "1e400", "1" + "0" * 400])
def test_un_numero_que_no_es_finito_se_rechaza_sin_frenar_a_los_demas(api, number):
    changes = [put("foodEntries", food_entry("mala", grams="NUMERO")), put("routines", routine())]
    raw = json.dumps({"schema": 1, "cursor": 0, "changes": changes}).replace('"NUMERO"', number)
    response = api.post("/api/sync", content=raw, headers={"content-type": "application/json"})
    assert response.status_code == 200, response.text
    assert response.json()["rejected"] == [{"table": "foodEntries", "id": "mala", "reason": "campo inválido: grams"}]
    assert list(everything(api)) == [("routines", "r1")]
