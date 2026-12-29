"""El script de la tabla de alimentos, con archivos de USDA chicos e inventados."""

import csv
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from scripts.alimentos import build

COLUMNS = ["id", "nombre", "sinonimos", "origen", "fuente", "unidad", "gramos_unidad", "medida", "nota"]

# FDC ID: (descripción, kcal, proteína, carbohidratos, grasa). `None` es un nutriente que no está.
SR = {
    1: ("Bananas, raw", 89, 1.09, 22.84, 0.33),
    2: ("Fish | whiting", 116, 23.48, 0, 1.69),
    3: ("Sin grasa medida", 100, 5, 20, None),
    4: ("Más que el aceite", 903, 0, 0, 100),
    5: ("Distilled spirit", 231, 0, 0, 0),
    6: ("Justo el 25 %", 125, 0, 25, 0),
    7: ("Pocas calorías", 30, 0, 2.5, 0),
}
FNDDS = {
    10: ("Coffee, brewed", 1, 0.12, 0, 0.02),
    11: ("Milk, whole", 61, 3.15, 4.8, 3.25),
    12: ("Sin energía", None, 1, 1, 1),
}


def sr_zip(path: Path) -> Path:
    foods = io.StringIO()
    nutrients = io.StringIO()
    food_writer, nutrient_writer = csv.writer(foods), csv.writer(nutrients)
    food_writer.writerow(["fdc_id", "description"])
    nutrient_writer.writerow(["id", "fdc_id", "nutrient_id", "amount"])
    for fdc_id, (description, *values) in SR.items():
        food_writer.writerow([fdc_id, description])
        nutrient_writer.writerow([0, fdc_id, 1062, 9999])  # la energía en kJ no cuenta
        for nutrient_id, value in zip((1008, 1003, 1005, 1004), values):
            if value is not None:
                nutrient_writer.writerow([0, fdc_id, nutrient_id, value])
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("carpeta/food.csv", foods.getvalue())
        archive.writestr("carpeta/food_nutrient.csv", nutrients.getvalue())
    return path


def fndds_zip(path: Path) -> Path:
    foods = [
        {
            "fdcId": fdc_id,
            "description": description,
            "foodNutrients": [{"nutrient": {"number": "268"}, "amount": 9999}]
            + [
                {"nutrient": {"number": number}, "amount": value}
                for number, value in zip(("208", "203", "205", "204"), values)
                if value is not None
            ],
        }
        for fdc_id, (description, *values) in FNDDS.items()
    ]
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("surveyDownload.json", json.dumps({"SurveyFoods": foods}))
    return path


def row(**changes) -> dict:
    return {
        "id": "banana", "nombre": "Banana", "sinonimos": "", "origen": "directo", "fuente": "1",
        "unidad": "", "gramos_unidad": "", "medida": "g", "nota": "", **changes,
    }


@pytest.fixture
def run(tmp_path):
    """Corre el script sobre las filas dadas. Devuelve los errores y las dos salidas."""
    archives = (sr_zip(tmp_path / "sr.zip"), fndds_zip(tmp_path / "fndds.zip"))
    real_shas = tuple(hashlib.sha256(a.read_bytes()).hexdigest() for a in archives)

    def call(*rows, columns=COLUMNS, shas=real_shas, text=None):
        source = tmp_path / "alimentos.csv"
        with source.open("w", newline="", encoding="utf-8") as file:
            if text is None:
                writer = csv.DictWriter(file, columns, extrasaction="ignore")
                writer.writeheader()
                writer.writerows(rows)
            else:
                file.write(text)
        out, review = tmp_path / "foods.json", tmp_path / "revision.md"
        return build(source, *archives, out, review, shas), out, review

    return call


def test_the_three_origins(run):
    errors, out, review = run(
        row(id="merluza", nombre="Merluza, cocida", origen="parecido", fuente="2", nota="no se ve"),
        row(sinonimos="plátano| banano ", unidad="banana/bananas", gramos_unidad="118"),
        row(id="cafe-con-leche", nombre="Café con leche", origen="receta", fuente="10:150;11:50=200", medida="ml"),
    )
    assert errors == []
    assert out.read_text(encoding="utf-8").splitlines() == [
        "[",
        '{"id":"banana","name":"Banana","synonyms":["plátano","banano"],"origin":"direct",'
        '"unitName":"banana/bananas","unitGrams":118,"kcal":89,"protein":1.1,"measure":"g"},',
        # (150 × 1 + 50 × 61) / 200 = 16; proteína (150 × 0,12 + 50 × 3,15) / 200 = 0,9
        '{"id":"cafe-con-leche","name":"Café con leche","origin":"recipe","kcal":16,"protein":0.9,"measure":"ml"},',
        '{"id":"merluza","name":"Merluza, cocida","origin":"similar","kcal":116,"protein":23.5,"measure":"g"}',
        "]",
    ]
    table = [line for line in review.read_text(encoding="utf-8").splitlines() if line.startswith("|")]
    assert table[2:] == [
        "| Banana | Bananas, raw | directo | 89 | 1,1 | banana/bananas | 118 |",
        "| Café con leche | 150 g Coffee, brewed + 50 g Milk, whole = 200 g | receta | 16 | 0,9 |  |  |",
        "| Merluza, cocida | Fish \\| whiting | parecido | 116 | 23,5 |  |  |",
    ]


def test_running_twice_gives_the_same_bytes(run):
    _, out, review = run(row())
    first = out.read_bytes(), review.read_bytes()
    run(row())
    assert (out.read_bytes(), review.read_bytes()) == first


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"fuente": "999"}, "no existe el FDC ID 999"),
        ({"fuente": "3"}, "al FDC ID 3 le falta: grasa"),
        ({"fuente": "12"}, "al FDC ID 12 le falta: energía"),
        ({"fuente": "4", "nota": "sin-control: prueba"}, "fuera de 0 a 902"),
        ({"fuente": "5"}, "no cierran con los macros"),
        ({"origen": "casero"}, "origen desconocido"),
        ({"medida": "kg"}, "medida desconocida"),
        ({"id": "Banana"}, "id mal formado"),
        ({"id": "plátano"}, "id mal formado"),
        ({"id": ""}, "id mal formado"),
        ({"nombre": " "}, "falta el nombre"),
        ({"fuente": "uno"}, "fuente mal escrita"),
        ({"unidad": "banana/bananas"}, "van las dos o ninguna"),
        ({"gramos_unidad": "118"}, "van las dos o ninguna"),
        ({"unidad": "banana", "gramos_unidad": "118"}, "unidad mal escrita"),
        ({"unidad": "banana/bananas", "gramos_unidad": "1,5"}, "número inválido"),
        ({"unidad": "banana/bananas", "gramos_unidad": "0"}, "número inválido"),
        ({"unidad": "banana/bananas", "gramos_unidad": "nan"}, "número inválido"),
        ({"origen": "receta", "fuente": "1:100"}, "receta mal escrita"),
        ({"origen": "receta", "fuente": "1:100;=100"}, "receta mal escrita"),
        ({"origen": "receta", "fuente": "1:1,5=100"}, "receta mal escrita"),
        ({"origen": "receta", "fuente": "1:0=100"}, "número inválido"),
        ({"origen": "receta", "fuente": "1:100=0"}, "peso final 0"),
        ({"origen": "receta", "fuente": "999:100=100"}, "no existe el FDC ID 999"),
        ({"origen": "receta", "fuente": "1:100;3:100=200"}, "al FDC ID 3 le falta: grasa"),
    ],
)
def test_each_reason_to_fail_writes_nothing(run, changes, message):
    errors, out, review = run(row(id="buena", nombre="Buena"), row(**changes))
    assert len(errors) == 1, errors
    assert errors[0].startswith("fila 3: ") and message in errors[0], errors
    assert not out.exists() and not review.exists()


def test_the_macro_check_needs_both_margins_and_can_be_skipped(run):
    errors, _, _ = run(
        row(id="a", nombre="A", fuente="6"),  # 25 kcal de más, pero justo 25 %
        row(id="b", nombre="B", fuente="7"),  # 200 % de más, pero solo 20 kcal
        row(id="c", nombre="C", fuente="5", nota="Alcohol. sin-control: el alcohol aporta calorías"),
    )
    assert errors == []


def test_repeated_id_and_name_ignoring_accents_and_case(run):
    errors, out, _ = run(row(nombre="Café"), row(nombre="Otra"), row(id="b", nombre="CAFE"))
    assert errors == ["fila 3: id repetido: banana", "fila 4: nombre repetido: CAFE"]
    assert not out.exists()


def test_all_errors_are_listed_and_old_files_stay(run):
    _, out, review = run(row())
    before = out.read_bytes(), review.read_bytes()
    errors, _, _ = run(row(medida="kg", origen="x"), row(id="b", nombre="B", fuente="999"))
    assert [e.split(":")[0] for e in errors] == ["fila 2", "fila 2", "fila 3"]
    assert (out.read_bytes(), review.read_bytes()) == before


def test_missing_column(run):
    errors, out, _ = run(row(), columns=[c for c in COLUMNS if c != "nota"])
    assert errors == ["fila 1: falta la columna nota"]
    assert not out.exists()


def test_extra_cells_from_an_unquoted_comma(run):
    errors, out, _ = run(text=",".join(COLUMNS) + "\nb,Arroz, cocido,,directo,1,,,g,\n")
    assert errors == ["fila 2: tiene columnas de más (¿una coma sin comillas?)"]
    assert not out.exists()


def test_another_file_is_rejected(run):
    errors, out, _ = run(row(), shas=("0" * 64, "0" * 64))
    assert len(errors) == 2 and all("SHA-256" in e for e in errors)
    assert not out.exists()


def test_command_line_exits_with_an_error(tmp_path):
    """Con los SHA reales, un archivo cualquiera no pasa y no se escribe nada."""
    root = Path(__file__).resolve().parents[2]
    before = (root / "src/data/foods.json").read_bytes()
    archive = sr_zip(tmp_path / "sr.zip")
    result = subprocess.run(
        [sys.executable, "-I", str(root / "scripts/alimentos.py"), str(archive), str(archive)],
        capture_output=True,
        text=True,
    )
    assert result.returncode == 1 and "SHA-256" in result.stderr
    assert (root / "src/data/foods.json").read_bytes() == before
