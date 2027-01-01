"""Checks on what the model read from a label.

The model can misread, so before the numbers are shown the impossible is discarded, a basis is chosen (per portion
or per 100) and a warning is given if the data contradict each other. These are pure rules: no database, no network
and no model.
"""

from server.food_ai.models import Column, LabelReading, LabelResult

KJ_PER_KCAL = 4.184

# limits of what is possible; those for calories and protein are per 100 g or 100 ml
KCAL_MAX = 902
PROTEIN_MAX = 100
PORTION_MAX = 2000
NAME_MAX = 80

# two numbers "do not add up" if they differ by more than the percentage and also by more than the floor
KCAL_KJ_PERCENT = 10
KCAL_KJ_FLOOR = 5
MACROS_PERCENT = 25
MACROS_FLOOR = 20
COLUMNS_PERCENT = 15
COLUMNS_KCAL_FLOOR = 5
COLUMNS_PROTEIN_FLOOR = 1

KCAL_PER_GRAM_OF_PROTEIN = 4
KCAL_PER_GRAM_OF_CARBS = 4
KCAL_PER_GRAM_OF_FAT = 9

LIQUID_UNITS = {"ml", "cc", "cm3", "mililitros"}
SOLID_UNITS = {"g", "gr", "grs", "gramos"}


def check_label(reading: LabelReading) -> LabelResult | None:
    """What can be used from a reading, or `None` if there is nothing to show."""
    if not reading.is_nutrition_table:
        return None

    portion = _valid_portion(reading.portion_size, reading.portion_unit)
    per_portion = _clean_column(reading.per_portion, size=portion)
    per_100 = _clean_column(reading.per_100, size=100)

    basis = _choose_basis(portion, per_portion, per_100)
    chosen = per_portion if basis == "portion" else per_100
    if chosen.kcal is None and chosen.protein is None and portion is None:
        return None

    measure = _choose_measure(reading, basis)
    is_liquid = measure == "ml"
    mismatch = (
        _kcal_and_kj_disagree(per_portion)
        or _kcal_and_kj_disagree(per_100)
        or _kcal_and_macros_disagree(per_portion, is_liquid)
        or _kcal_and_macros_disagree(per_100, is_liquid)
        or _columns_disagree(portion, per_portion, per_100)
    )

    return LabelResult(
        name=_clean_name(reading.name),
        basis=basis,
        measure=measure,
        portion=portion,
        kcal=chosen.kcal,
        protein=chosen.protein,
        mismatch=mismatch,
    )


def _normalize_unit(unit: str | None) -> str:
    """The unit without spaces, capitals or a final period. Empty if it did not come."""
    return (unit or "").strip().lower().removesuffix(".").strip()


def _valid_portion(size: float | None, unit: str | None) -> float | None:
    """The portion size, if it is believable and in grams or milliliters (or does not say in what)."""
    if size is None or not 0 < size <= PORTION_MAX:
        return None
    normalized = _normalize_unit(unit)
    if normalized and normalized not in LIQUID_UNITS | SOLID_UNITS:
        return None  # "1 unidad" or "0,2 l" are not 1 g or 0.2 g
    return size


def _clean_column(column: Column, size: float | None) -> Column:
    """The column with the calories filled in, without impossible values and rounded.

    `size` is how many grams or milliliters its values correspond to, or `None` if unknown.
    """
    values = column.model_dump()
    if values["kcal"] is None and values["kj"] is not None:
        values["kcal"] = values["kj"] / KJ_PER_KCAL

    for field, value in values.items():
        if value is not None and value < 0:
            values[field] = None

    values["kcal"] = _possible_and_rounded(values["kcal"], size, KCAL_MAX)
    values["protein"] = _possible_and_rounded(values["protein"], size, PROTEIN_MAX)
    return Column(**values)


def _possible_and_rounded(value: float | None, size: float | None, maximum_per_100: float) -> float | None:
    """The value with one decimal, or `None` if per 100 it exceeds the maximum. Without a size it cannot be checked."""
    if value is None:
        return None
    if size is not None and value * 100 / size > maximum_per_100:
        return None
    return round(value, 1)


def _choose_basis(portion: float | None, per_portion: Column, per_100: Column) -> str:
    """Per portion if possible; otherwise per 100 if that column has calories."""
    if portion is not None and per_portion.kcal is not None:
        return "portion"
    if per_100.kcal is not None:
        return "hundred"
    return "portion"


def _choose_measure(reading: LabelReading, basis: str) -> str:
    """Grams or milliliters. The unit of the chosen basis wins; if it says nothing known, the other one."""
    units = [reading.portion_unit, reading.hundred_unit]
    if basis == "hundred":
        units.reverse()

    for unit in units:
        normalized = _normalize_unit(unit)
        if normalized in LIQUID_UNITS:
            return "ml"
        if normalized in SOLID_UNITS:
            return "g"
    return "g"


def _too_different(value: float, reference: float, percent: float, floor: float) -> bool:
    """Whether the difference exceeds the percentage of the reference and also the floor."""
    difference = abs(value - reference)
    return difference > floor and difference > reference * percent / 100


def _kcal_and_kj_disagree(column: Column) -> bool:
    """The calories and the kilojoules of a column say different things."""
    if column.kcal is None or column.kj is None:
        return False
    return _too_different(column.kcal, column.kj / KJ_PER_KCAL, KCAL_KJ_PERCENT, KCAL_KJ_FLOOR)


def _kcal_and_macros_disagree(column: Column, is_liquid: bool) -> bool:
    """The calories are not explained by the protein, the carbohydrates and the fat."""
    if column.kcal is None or column.protein is None or column.carbs is None or column.fat is None:
        return False
    from_macros = (
        column.protein * KCAL_PER_GRAM_OF_PROTEIN
        + column.carbs * KCAL_PER_GRAM_OF_CARBS
        + column.fat * KCAL_PER_GRAM_OF_FAT
    )
    # a drink with alcohol has more calories than its macros give: it is only odd if it has fewer
    if is_liquid and column.kcal > from_macros:
        return False
    return _too_different(column.kcal, from_macros, MACROS_PERCENT, MACROS_FLOOR)


def _columns_disagree(portion: float | None, per_portion: Column, per_100: Column) -> bool:
    """The per-portion column does not match the per-100 one scaled to the portion size."""
    if portion is None:
        return False
    checks = [
        (per_portion.kcal, per_100.kcal, COLUMNS_KCAL_FLOOR),
        (per_portion.protein, per_100.protein, COLUMNS_PROTEIN_FLOOR),
    ]
    for in_portion, in_100, floor in checks:
        if in_portion is None or in_100 is None:
            continue
        expected = in_100 * portion / 100
        if _too_different(in_portion, expected, COLUMNS_PERCENT, floor):
            return True
    return False


def _clean_name(name: str | None) -> str | None:
    """The name on a single line, without null characters and trimmed."""
    if name is None:
        return None
    words = name.replace("\x00", "").split()
    return " ".join(words)[:NAME_MAX].rstrip() or None
