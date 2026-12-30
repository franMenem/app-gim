"""Los controles de la etiqueta: reglas puras, sin base, sin red y sin modelo. Datos inventados."""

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


def test_las_dos_columnas_completas_dan_por_porcion():
    result = check(
        name="Galletitas de ejemplo", portion_size=30, portion_unit="g", hundred_unit="g",
        per_portion={"kcal": 135, "protein": 2}, per_100={"kcal": 450, "protein": 7},
    )
    assert result == LabelResult(
        name="Galletitas de ejemplo", basis="portion", measure="g", portion=30, kcal=135, protein=2, mismatch=False
    )


@pytest.mark.parametrize("kj, kcal", [(418.4, 100), (500, 119.5), (0, 0)])
def test_sin_kcal_se_convierten_los_kj(kj, kcal):
    assert check(per_100={"kj": kj}).kcal == kcal


def test_los_kj_de_la_porcion_alcanzan_para_elegirla():
    result = check(portion_size=30, per_portion={"kj": 418.4}, per_100={"kcal": 333})
    assert (result.basis, result.kcal) == ("portion", 100)


def test_las_kcal_escritas_ganan_a_los_kj():
    assert check(per_100={"kcal": 100, "kj": 420}).kcal == 100


@pytest.mark.parametrize(
    "fields, basis, portion, kcal",
    [
        ({"per_100": {"kcal": 450}}, "hundred", None, 450),
        ({"portion_size": 30, "per_100": {"kcal": 450}}, "hundred", 30, 450),  # la porción queda como opcional
        ({"per_portion": {"kcal": 135}, "per_100": {"kcal": 450}}, "hundred", None, 450),  # sin tamaño no sirve
        ({"per_portion": {"kcal": 135}}, "portion", None, 135),  # ninguna completa
        ({"portion_size": 30, "per_portion": {"protein": 2}}, "portion", 30, None),
        ({"portion_size": 30}, "portion", 30, None),
    ],
)
def test_eleccion_de_base(fields, basis, portion, kcal):
    result = check(**fields)
    assert (result.basis, result.portion, result.kcal) == (basis, portion, kcal)


def test_los_valores_salen_de_una_sola_base():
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
def test_lo_imposible_cada_100_queda_vacio(column, kcal, protein):
    result = check(per_100=column)
    assert (result.kcal, result.protein) == (kcal, protein)


@pytest.mark.parametrize("column", [{"kcal": 903}, {"kcal": -1}, {"kj": 3800}])  # 3800 kJ son 908 kcal
def test_unas_calorias_imposibles_no_completan_la_columna_de_100(column):
    result = check(per_portion={"protein": 2}, per_100=column)
    assert (result.basis, result.kcal, result.protein) == ("portion", None, 2)


@pytest.mark.parametrize(
    "column, kcal, protein",
    [
        ({"kcal": 270, "protein": 30}, 270, 30),  # 900 kcal y 100 g cada 100
        ({"kcal": 271, "protein": 3}, None, 3),
        ({"kcal": 135, "protein": 31}, 135, None),
    ],
)
def test_en_la_porcion_el_limite_se_mira_cada_100(column, kcal, protein):
    result = check(portion_size=30, per_portion=column)
    assert (result.kcal, result.protein) == (kcal, protein)


@pytest.mark.parametrize("size, portion", [(2000, 2000), (0, None), (-5, None), (2001, None)])
def test_porciones_fuera_de_rango(size, portion):
    assert check(portion_size=size, per_100={"kcal": 45}).portion == portion


def test_con_la_porcion_descartada_se_usa_la_columna_de_100():
    result = check(portion_size=2001, per_portion={"kcal": 135}, per_100={"kcal": 450})
    assert (result.basis, result.portion, result.kcal) == ("hundred", None, 450)


def test_una_porcion_en_unidades_no_se_toma_como_gramos():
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
def test_la_porcion_vale_solo_con_una_unidad_conocida_o_sin_unidad(size, unit, portion):
    assert check(portion_size=size, portion_unit=unit, per_100={"kcal": 45}).portion == portion


def test_un_valor_descartado_no_completa_la_columna():
    result = check(portion_size=30, per_portion={"kcal": 500}, per_100={"kcal": 450})
    assert (result.basis, result.kcal) == ("hundred", 450)


def test_los_ceros_valen():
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
def test_sin_calorias_proteinas_ni_porcion_no_hay_lectura(fields):
    assert check_label(reading(**fields)) is None


def test_si_no_es_una_tabla_no_hay_lectura():
    assert check_label(LabelReading(is_nutrition_table=False, per_100=Column(kcal=450))) is None


@pytest.mark.parametrize(
    "kcal, kj, mismatch",
    [(120, 251, True), (500, 1882.8, True), (490, 1882.8, False), (10, 58.6, False)],
)
def test_no_cierran_kcal_y_kj(kcal, kj, mismatch):
    assert check(per_100={"kcal": kcal, "kj": kj}).mismatch is mismatch


def test_no_cierran_kcal_y_kj_tambien_en_la_columna_no_elegida():
    result = check(portion_size=30, per_portion={"kcal": 36}, per_100={"kcal": 120, "kj": 251})
    assert (result.basis, result.mismatch) == ("portion", True)


@pytest.mark.parametrize(
    "size, per_portion, per_100, mismatch",
    [
        (30, {"kcal": 135}, {"kcal": 450}, False),
        (30, {"kcal": 135}, {"kcal": 500}, False),  # 10 %
        (30, {"kcal": 135}, {"kcal": 600}, True),  # 25 %
        (30, {"kcal": 135, "protein": 2}, {"kcal": 450, "protein": 20}, True),
        (5, {"kcal": 20}, {"kcal": 330}, False),  # redondeo: menos de 5 kcal
        (5, {"kcal": 20, "protein": 0}, {"kcal": 400, "protein": 8}, False),  # redondeo: menos de 1 g
        (None, {"kcal": 135}, {"kcal": 600}, False),  # sin tamaño no se comparan
    ],
)
def test_no_cierran_las_dos_columnas(size, per_portion, per_100, mismatch):
    assert check(portion_size=size, per_portion=per_portion, per_100=per_100).mismatch is mismatch


@pytest.mark.parametrize(
    "kcal, protein, carbs, fat, unit, mismatch",
    [
        (330, 10, 60, 20, "g", True),  # los macros dan 460
        (360, 10, 60, 20, "g", False),
        (30, 1, 3, 0, "g", False),  # diferencia chica
        (43, 0.5, 3.6, 0, "g", True),
        (43, 0.5, 3.6, 0, "ml", False),  # el alcohol suma calorías
        (20, 0, 12, 0, "ml", True),  # en líquidos, menos sí es raro
        (330, 10, 60, None, "g", False),  # faltan macros
    ],
)
def test_no_cierran_las_kcal_y_los_macros(kcal, protein, carbs, fat, unit, mismatch):
    column = {"kcal": kcal, "protein": protein, "carbs": carbs, "fat": fat}
    assert check(per_100=column, hundred_unit=unit).mismatch is mismatch


def test_los_macros_tambien_se_miran_en_la_porcion():
    column = {"kcal": 60, "protein": 3, "carbs": 18, "fat": 6}  # los macros dan 138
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
def test_solido_o_liquido(fields, measure):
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
def test_el_nombre_queda_limpio_y_hasta_80(name, expected):
    assert check(name=name, per_100={"kcal": 45}).name == expected
