"""The label checks: pure rules, no database, no network and no model. Made-up data."""

import pytest

from server.food_ai.checks import check_label
from server.food_ai.models import Column, LabelReading, LabelResult


def reading(per_portion=None, per_100=None, **fields):
    return LabelReading(
        is_nutrition_table=True, per_portion=Column(**(per_portion or {})), per_100=Column(**(per_100 or {})), **fields
    )


def check(**fields) -> LabelResult:
    result = check_label(reading(**fields))
    assert result is not None
    return result


def test_both_complete_columns_give_per_portion():
    result = check(
        name="Galletitas de ejemplo", portion_size=30, portion_unit="g", hundred_unit="g",
        per_portion={"kcal": 135, "protein": 2}, per_100={"kcal": 450, "protein": 7},
    )
    assert result == LabelResult(
        name="Galletitas de ejemplo", basis="portion", measure="g", portion=30, kcal=135, protein=2, mismatch=False
    )


@pytest.mark.parametrize("kj, kcal", [(418.4, 100), (500, 119.5), (0, 0)])
def test_without_kcal_the_kj_are_converted(kj, kcal):
    assert check(per_100={"kj": kj}).kcal == kcal


def test_the_portion_kj_are_enough_to_choose_it():
    result = check(portion_size=30, per_portion={"kj": 418.4}, per_100={"kcal": 333})
    assert (result.basis, result.kcal) == ("portion", 100)


def test_the_written_kcal_win_over_the_kj():
    assert check(per_100={"kcal": 100, "kj": 420}).kcal == 100


@pytest.mark.parametrize(
    "fields, basis, portion, kcal",
    [
        ({"per_100": {"kcal": 450}}, "hundred", None, 450),
        ({"portion_size": 30, "per_100": {"kcal": 450}}, "hundred", 30, 450),  # the portion stays as optional
        ({"per_portion": {"kcal": 135}, "per_100": {"kcal": 450}}, "hundred", None, 450),  # useless without a size
        ({"per_portion": {"kcal": 135}}, "portion", None, 135),  # neither is complete
        ({"portion_size": 30, "per_portion": {"protein": 2}}, "portion", 30, None),
        ({"portion_size": 30}, "portion", 30, None),
    ],
)
def test_choice_of_basis(fields, basis, portion, kcal):
    result = check(**fields)
    assert (result.basis, result.portion, result.kcal) == (basis, portion, kcal)


def test_the_values_come_from_a_single_basis():
    result = check(per_portion={"protein": 2}, per_100={"kcal": 450})
    assert (result.basis, result.kcal, result.protein) == ("hundred", 450, None)


@pytest.mark.parametrize(
    "column, kcal, protein",
    [
        ({"kcal": 902, "protein": 100}, 902, 100),
        ({"kcal": 450, "protein": 101}, 450, None),
        ({"kcal": 450, "protein": -1}, 450, None),
    ],
)
def test_what_is_impossible_per_100_is_left_empty(column, kcal, protein):
    result = check(per_100=column)
    assert (result.kcal, result.protein) == (kcal, protein)


@pytest.mark.parametrize("column", [{"kcal": 903}, {"kcal": -1}, {"kj": 3800}])  # 3800 kJ are 908 kcal
def test_impossible_calories_do_not_complete_the_per_100_column(column):
    result = check(per_portion={"protein": 2}, per_100=column)
    assert (result.basis, result.kcal, result.protein) == ("portion", None, 2)


@pytest.mark.parametrize(
    "column, kcal, protein",
    [
        ({"kcal": 270, "protein": 30}, 270, 30),  # 900 kcal and 100 g per 100
        ({"kcal": 271, "protein": 3}, None, 3),
        ({"kcal": 135, "protein": 31}, 135, None),
    ],
)
def test_in_the_portion_the_limit_is_checked_per_100(column, kcal, protein):
    result = check(portion_size=30, per_portion=column)
    assert (result.kcal, result.protein) == (kcal, protein)


@pytest.mark.parametrize("size, portion", [(2000, 2000), (0, None), (-5, None), (2001, None)])
def test_portions_out_of_range(size, portion):
    assert check(portion_size=size, per_100={"kcal": 45}).portion == portion


def test_with_the_portion_discarded_the_per_100_column_is_used():
    result = check(portion_size=2001, per_portion={"kcal": 135}, per_100={"kcal": 450})
    assert (result.basis, result.portion, result.kcal) == ("hundred", None, 450)


def test_a_portion_in_units_is_not_taken_as_grams():
    result = check(portion_size=1, portion_unit="unidad", per_portion={"kcal": 135}, per_100={"kcal": 450})
    assert (result.basis, result.portion, result.kcal) == ("hundred", None, 450)


@pytest.mark.parametrize(
    "size, unit, portion",
    [
        (0.2, "l", None),
        (30, None, 30),
        (30, "", 30),
        (30, "  ", 30),
        (30, " G. ", 30),
        (30, "gramos", 30),
        (200, "mililitros", 200),
    ],
)
def test_the_portion_counts_only_with_a_known_unit_or_none(size, unit, portion):
    assert check(portion_size=size, portion_unit=unit, per_100={"kcal": 45}).portion == portion


def test_a_discarded_value_does_not_complete_the_column():
    result = check(portion_size=30, per_portion={"kcal": 500}, per_100={"kcal": 450})
    assert (result.basis, result.kcal) == ("hundred", 450)


def test_zeros_count():
    result = check(per_100={"kcal": 0, "protein": 0, "carbs": 0, "fat": 0}, hundred_unit="ml")
    assert (result.kcal, result.protein, result.measure, result.mismatch) == (0, 0, "ml", False)


@pytest.mark.parametrize(
    "fields",
    [
        {},
        {"name": "Galletitas de ejemplo"},
        {"per_100": {"kcal": 903}},
        {"per_100": {"carbs": 10, "fat": 3}},
    ],
)
def test_without_calories_protein_or_portion_there_is_no_reading(fields):
    assert check_label(reading(**fields)) is None


def test_if_it_is_not_a_table_there_is_no_reading():
    assert check_label(LabelReading(is_nutrition_table=False, per_100=Column(kcal=450))) is None


@pytest.mark.parametrize(
    "kcal, kj, mismatch",
    [(120, 251, True), (500, 1882.8, True), (490, 1882.8, False), (10, 58.6, False)],
)
def test_kcal_and_kj_do_not_add_up(kcal, kj, mismatch):
    assert check(per_100={"kcal": kcal, "kj": kj}).mismatch is mismatch


def test_kcal_and_kj_do_not_add_up_in_the_column_not_chosen_either():
    result = check(portion_size=30, per_portion={"kcal": 36}, per_100={"kcal": 120, "kj": 251})
    assert (result.basis, result.mismatch) == ("portion", True)


@pytest.mark.parametrize(
    "size, per_portion, per_100, mismatch",
    [
        (30, {"kcal": 135}, {"kcal": 450}, False),
        (30, {"kcal": 135}, {"kcal": 500}, False),  # 10 %
        (30, {"kcal": 135}, {"kcal": 600}, True),  # 25 %
        (30, {"kcal": 135, "protein": 2}, {"kcal": 450, "protein": 20}, True),
        (5, {"kcal": 20}, {"kcal": 330}, False),  # rounding: less than 5 kcal
        (5, {"kcal": 20, "protein": 0}, {"kcal": 400, "protein": 8}, False),  # rounding: less than 1 g
        (None, {"kcal": 135}, {"kcal": 600}, False),  # not compared without a size
    ],
)
def test_the_two_columns_do_not_add_up(size, per_portion, per_100, mismatch):
    assert check(portion_size=size, per_portion=per_portion, per_100=per_100).mismatch is mismatch


@pytest.mark.parametrize(
    "kcal, protein, carbs, fat, unit, mismatch",
    [
        (330, 10, 60, 20, "g", True),  # the macros give 460
        (360, 10, 60, 20, "g", False),
        (30, 1, 3, 0, "g", False),  # small difference
        (43, 0.5, 3.6, 0, "g", True),
        (43, 0.5, 3.6, 0, "ml", False),  # alcohol adds calories
        (20, 0, 12, 0, "ml", True),  # in liquids, fewer is odd
        (330, 10, 60, None, "g", False),  # macros are missing
    ],
)
def test_the_kcal_and_the_macros_do_not_add_up(kcal, protein, carbs, fat, unit, mismatch):
    column = {"kcal": kcal, "protein": protein, "carbs": carbs, "fat": fat}
    assert check(per_100=column, hundred_unit=unit).mismatch is mismatch


def test_the_macros_are_checked_in_the_portion_too():
    column = {"kcal": 60, "protein": 3, "carbs": 18, "fat": 6}  # the macros give 138
    assert check(portion_size=30, per_portion=column).mismatch is True


@pytest.mark.parametrize(
    "fields, measure",
    [
        ({"per_100": {"kcal": 45}}, "g"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "ml"}, "ml"),
        ({"per_100": {"kcal": 45}, "hundred_unit": " ML "}, "ml"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "cc"}, "ml"),
        ({"per_100": {"kcal": 45}, "portion_unit": "ml"}, "ml"),
        ({"per_100": {"kcal": 45}, "portion_unit": "g", "hundred_unit": "ml"}, "ml"),
        ({"portion_size": 200, "per_portion": {"kcal": 90}, "portion_unit": "ml", "hundred_unit": "g"}, "ml"),
        ({"portion_size": 30, "per_portion": {"kcal": 90}, "hundred_unit": "ml"}, "ml"),
        ({"per_100": {"kcal": 45}, "portion_unit": "taza"}, "g"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "ml."}, "ml"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "Mililitros"}, "ml"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "gr.", "portion_unit": "ml"}, "g"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "gramos", "portion_unit": "ml"}, "g"),
        ({"per_100": {"kcal": 45}, "hundred_unit": "gr", "portion_unit": "ml"}, "g"),
    ],
)
def test_solid_or_liquid(fields, measure):
    assert check(**fields).measure == measure


@pytest.mark.parametrize(
    "name, expected",
    [
        (None, None),
        ("   ", None),
        ("  Yogur de ejemplo  ", "Yogur de ejemplo"),
        ("Pan\u0000\nlactal", "Pan lactal"),
        ("a" * 81, "a" * 80),
    ],
)
def test_the_name_is_cleaned_and_at_most_80(name, expected):
    assert check(name=name, per_100={"kcal": 45}).name == expected
