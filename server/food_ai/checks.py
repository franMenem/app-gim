"""Controles de lo que el modelo leyó en una etiqueta.

El modelo puede leer mal, así que antes de mostrar los números se descarta lo imposible, se elige una base
(por porción o cada 100) y se avisa si los datos se contradicen. Son reglas puras: sin base, sin red y sin modelo.
"""

from server.food_ai.models import Column, LabelReading, LabelResult

KJ_PER_KCAL = 4.184

# límites de lo posible; los de calorías y proteínas son cada 100 g o 100 ml
KCAL_MAX = 902
PROTEIN_MAX = 100
PORTION_MAX = 2000
NAME_MAX = 80

# dos números "no cierran" si difieren en más del porcentaje y, además, en más del piso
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
    """Lo que se puede usar de una lectura, o `None` si no hay nada que mostrar."""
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
    """La unidad sin espacios, mayúsculas ni punto final. Vacía si no vino."""
    return (unit or "").strip().lower().removesuffix(".").strip()


def _valid_portion(size: float | None, unit: str | None) -> float | None:
    """El tamaño de la porción, si es creíble y está en gramos o mililitros (o no dice en qué)."""
    if size is None or not 0 < size <= PORTION_MAX:
        return None
    normalized = _normalize_unit(unit)
    if normalized and normalized not in LIQUID_UNITS | SOLID_UNITS:
        return None  # "1 unidad" o "0,2 l" no son 1 g ni 0,2 g
    return size


def _clean_column(column: Column, size: float | None) -> Column:
    """La columna con las calorías completas, sin valores imposibles y redondeada.

    `size` es a cuántos gramos o mililitros corresponden sus valores, o `None` si no se sabe.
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
    """El valor con un decimal, o `None` si cada 100 pasa del máximo. Sin tamaño no se puede mirar."""
    if value is None:
        return None
    if size is not None and value * 100 / size > maximum_per_100:
        return None
    return round(value, 1)


def _choose_basis(portion: float | None, per_portion: Column, per_100: Column) -> str:
    """Por porción si se puede; si no, cada 100 si esa columna tiene calorías."""
    if portion is not None and per_portion.kcal is not None:
        return "portion"
    if per_100.kcal is not None:
        return "hundred"
    return "portion"


def _choose_measure(reading: LabelReading, basis: str) -> str:
    """Gramos o mililitros. Manda la unidad de la base elegida; si no dice nada conocido, la otra."""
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
    """Si la diferencia pasa el porcentaje de la referencia y también el piso."""
    difference = abs(value - reference)
    return difference > floor and difference > reference * percent / 100


def _kcal_and_kj_disagree(column: Column) -> bool:
    """Las calorías y los kilojulios de una columna dicen cosas distintas."""
    if column.kcal is None or column.kj is None:
        return False
    return _too_different(column.kcal, column.kj / KJ_PER_KCAL, KCAL_KJ_PERCENT, KCAL_KJ_FLOOR)


def _kcal_and_macros_disagree(column: Column, is_liquid: bool) -> bool:
    """Las calorías no se explican con las proteínas, los carbohidratos y las grasas."""
    if column.kcal is None or column.protein is None or column.carbs is None or column.fat is None:
        return False
    from_macros = (
        column.protein * KCAL_PER_GRAM_OF_PROTEIN
        + column.carbs * KCAL_PER_GRAM_OF_CARBS
        + column.fat * KCAL_PER_GRAM_OF_FAT
    )
    # una bebida con alcohol tiene más calorías que las de sus macros: solo es raro que tenga menos
    if is_liquid and column.kcal > from_macros:
        return False
    return _too_different(column.kcal, from_macros, MACROS_PERCENT, MACROS_FLOOR)


def _columns_disagree(portion: float | None, per_portion: Column, per_100: Column) -> bool:
    """La columna por porción no coincide con la de cada 100 llevada al tamaño de la porción."""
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
    """El nombre en una sola línea, sin caracteres nulos y recortado."""
    if name is None:
        return None
    words = name.replace("\x00", "").split()
    return " ".join(words)[:NAME_MAX].rstrip() or None
