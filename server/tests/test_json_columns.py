"""Every JSON column with inner objects travels in camelCase; the columns, under their database names."""

from server.sync import models, service
from server.sync.tables import Table

from .rows import T0, put, routine_item, session


class Inner(models.Wire):
    long_name: models.Text | None = None


class Probe(models.Row):
    single_item: Inner
    item_list: list[Inner]
    by_key: dict[str, list[Inner]]


def stored(table: str, row: dict) -> dict:
    return service._parse(put(table, row)).record


def test_nested_objects_stay_in_camel_case_and_dictionary_keys_are_untouched(monkeypatch):
    monkeypatch.setitem(service.TABLES, "probe", Table("probe", "probe", Probe))
    inner = {"longName": "x"}
    row = {"id": "p", "createdAt": T0, "updatedAt": T0, "singleItem": inner, "itemList": [inner, {}],
           "byKey": {"una_clave": [inner], "otraClave": []}}

    record = stored("probe", row)

    assert set(record) == {"id", "created_at", "updated_at", "single_item", "item_list", "by_key"}
    assert record["single_item"] == inner
    assert record["item_list"] == [inner, {}]
    assert record["by_key"] == {"una_clave": [inner], "otraClave": []}


def test_alternatives_and_overrides_stay_as_before_including_underscored_keys():
    alternatives = [{"name": "Prensa", "note": "liviano"}, {"name": "Zancadas"}]
    overrides = {"swaps": {"item_uno": "Prensa", "itemDos": "Remo"}, "joins": [["item_uno", "itemDos"]]}

    assert stored("routineItems", routine_item(alternatives=alternatives))["alternatives"] == alternatives
    assert stored("sessions", session(overrides=overrides))["overrides"] == overrides
