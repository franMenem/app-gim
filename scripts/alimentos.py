"""Cruza `data/alimentos.csv` con USDA FoodData Central y escribe la tabla de la app y la lista para revisar.

Uso: `python3 -I scripts/alimentos.py <zip de SR Legacy> <zip de FNDDS>`. Solo biblioteca estándar. Los ZIP no van al
repo: se leen sin extraer y se comprueba su SHA-256. Si hay algún error se listan todos y no se escribe nada.
"""

import csv
import hashlib
import io
import json
import math
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# SR Legacy (abril 2018, CSV) y FNDDS (octubre 2024, JSON).
SHAS = (
    "b80817294b8850530aaedf2e515c02593b1824f763a0ff356e5c2081643e6fd0",
    "dfb06ae7ddc397ccd570b91c14b75438ab2ba39f64f22d321f61d4a52a77f3eb",
)

COLUMNS = ("id", "nombre", "sinonimos", "origen", "fuente", "unidad", "gramos_unidad", "medida", "nota")
ORIGINS = {"directo": "direct", "parecido": "similar", "receta": "recipe"}

# Energía en kcal, proteína, carbohidratos y grasa: `nutrient_id` en SR Legacy, `number` en FNDDS.
NUTRIENTS = ("energía", "proteína", "carbohidratos", "grasa")
SR_IDS = ("1008", "1003", "1005", "1004")
FNDDS_NUMBERS = ("208", "203", "205", "204")

NUMBER = r"\d+(?:\.\d+)?"
INGREDIENT = rf"\d+:{NUMBER}"
RECIPE = re.compile(rf"({INGREDIENT}(?:;{INGREDIENT})*)=({NUMBER})")


def _member(archive: zipfile.ZipFile, name: str) -> io.TextIOWrapper:
    path = next(p for p in archive.namelist() if p.rsplit("/", 1)[-1] == name)
    return io.TextIOWrapper(archive.open(path), encoding="utf-8-sig", newline="")


def _read_usda(sr_zip: Path, fndds_zip: Path) -> dict[str, tuple[str, dict[str, float]]]:
    """FDC ID -> (descripción, nutrientes que trae, cada 100 g)."""
    foods = {}
    with zipfile.ZipFile(sr_zip) as archive:
        with _member(archive, "food.csv") as file:
            for line in csv.DictReader(file):
                foods[line["fdc_id"]] = (line["description"], {})
        wanted = dict(zip(SR_IDS, NUTRIENTS))
        with _member(archive, "food_nutrient.csv") as file:
            for line in csv.DictReader(file):
                name = wanted.get(line["nutrient_id"])
                if name and line["amount"]:
                    foods[line["fdc_id"]][1][name] = float(line["amount"])
    wanted = dict(zip(FNDDS_NUMBERS, NUTRIENTS))
    with zipfile.ZipFile(fndds_zip) as archive, _member(archive, "surveyDownload.json") as file:
        for food in json.load(file)["SurveyFoods"]:
            values = {
                wanted[n["nutrient"]["number"]]: n["amount"]
                for n in food["foodNutrients"]
                if n["nutrient"]["number"] in wanted and n.get("amount") is not None
            }
            foods[str(food["fdcId"])] = (food["description"], values)
    return foods


def _fold(text: str) -> str:
    """Sin tildes ni mayúsculas, para comparar y ordenar nombres."""
    return "".join(c for c in unicodedata.normalize("NFD", text.casefold()) if not unicodedata.combining(c))


def _ingredients(row: dict, errors: list[str]) -> tuple[list[tuple[str, float]], float] | None:
    """Los (FDC ID, gramos) de la fila y el peso final. Un alimento solo es 100 g de sí mismo."""
    source = row["fuente"]
    if row["origen"] != "receta":
        if re.fullmatch(r"\d+", source):
            return [(source, 100.0)], 100.0
        errors.append("fuente mal escrita: va un FDC ID")
        return None
    match = RECIPE.fullmatch(source)
    if not match:
        errors.append("receta mal escrita: va <FDC ID>:<gramos>;<FDC ID>:<gramos>=<peso final>")
        return None
    parts = [(fdc_id, float(grams)) for fdc_id, grams in (p.split(":") for p in match[1].split(";"))]
    total = float(match[2])
    if any(grams == 0 for _, grams in parts):
        errors.append("número inválido: un ingrediente tiene 0 g")
        return None
    if total == 0:
        errors.append("receta con peso final 0")
        return None
    return parts, total


def _values(parts, total: float, usda: dict, errors: list[str]) -> list[float] | None:
    """Los cuatro nutrientes cada 100 g."""
    complete = True
    for fdc_id, _ in parts:
        if fdc_id not in usda:
            errors.append(f"no existe el FDC ID {fdc_id}")
            complete = False
        elif missing := [n for n in NUTRIENTS if n not in usda[fdc_id][1]]:
            errors.append(f"al FDC ID {fdc_id} le falta: {', '.join(missing)}")
            complete = False
    if not complete:
        return None
    return [sum(usda[fdc_id][1][n] * grams for fdc_id, grams in parts) / total for n in NUTRIENTS]


def _unit(row: dict, errors: list[str]) -> dict:
    name, grams = row["unidad"], row["gramos_unidad"]
    if not name and not grams:
        return {}
    if not name or not grams:
        errors.append("unidad y gramos_unidad van las dos o ninguna")
        return {}
    if not re.fullmatch(r"[^/]+/[^/]+", name):
        errors.append("unidad mal escrita: va singular/plural")
    if not re.fullmatch(NUMBER, grams) or float(grams) == 0:
        errors.append(f"número inválido en gramos_unidad: {grams}")
        return {}
    value = float(grams)
    return {"unitName": name, "unitGrams": int(value) if value.is_integer() else value}


def _round(value: float, decimals: int = 0) -> float:
    """El medio sube, como en la app (`round` de Python lo manda al par)."""
    return math.floor(value * 10**decimals + 0.5) / 10**decimals


def _food(row: dict, usda: dict, errors: list[str]) -> tuple[dict, str] | None:
    """El alimento del JSON y de dónde salió, o `None` si la fila tiene algo mal (queda en `errors`)."""
    if not re.fullmatch(r"[a-z0-9-]+", row["id"]):
        errors.append(f"id mal formado: «{row['id']}» (minúsculas sin tilde, números y guiones)")
    if not row["nombre"]:
        errors.append("falta el nombre")
    if row["origen"] not in ORIGINS:
        errors.append(f"origen desconocido: «{row['origen']}»")
    if row["medida"] not in ("g", "ml"):
        errors.append(f"medida desconocida: «{row['medida']}»")
    unit = _unit(row, errors)
    recipe = _ingredients(row, errors)
    values = _values(*recipe, usda, errors) if recipe else None
    if values:
        kcal, protein, carbs, fat = values
        if not 0 <= kcal <= 902:
            errors.append(f"{kcal:.0f} kcal cada 100 g: fuera de 0 a 902")
        expected = 4 * protein + 4 * carbs + 9 * fat
        gap = abs(kcal - expected)
        if gap > 20 and gap > 0.25 * expected and "sin-control:" not in row["nota"]:
            errors.append(f"las {kcal:.0f} kcal no cierran con los macros ({expected:.0f})")
    if errors:
        return None

    synonyms = [s.strip() for s in row["sinonimos"].split("|") if s.strip()]
    food = {
        "id": row["id"],
        "name": row["nombre"],
        **({"synonyms": synonyms} if synonyms else {}),
        "origin": ORIGINS[row["origen"]],
        **unit,
        "kcal": int(_round(values[0])),
        "protein": _round(values[1], 1),
        "measure": row["medida"],
    }
    parts, total = recipe
    if row["origen"] != "receta":
        return food, usda[parts[0][0]][0]
    listed = " + ".join(f"{_decimal(grams)} g {usda[fdc_id][0]}" for fdc_id, grams in parts)
    return food, f"{listed} = {_decimal(total)} g"


def _decimal(value: float) -> str:
    return f"{value:g}".replace(".", ",")


def _review(rows: list[tuple[dict, str, str]]) -> str:
    lines = [
        "# Alimentos para revisar",
        "",
        "Lo genera `scripts/alimentos.py`: no se edita a mano. Valores cada 100 g.",
        "",
        "| Nombre | USDA | Origen | kcal | Proteína | Unidad | Gramos |",
        "|---|---|---|---|---|---|---|",
    ]
    for food, description, origin in sorted(rows, key=lambda r: _fold(r[0]["name"])):
        cells = (
            food["name"],
            description,
            origin,
            str(food["kcal"]),
            f"{food['protein']:.1f}".replace(".", ","),
            food.get("unitName", ""),
            _decimal(food["unitGrams"]) if "unitGrams" in food else "",
        )
        lines.append("| " + " | ".join(c.replace("|", "\\|") for c in cells) + " |")
    return "\n".join(lines) + "\n"


def build(source: Path, sr_zip: Path, fndds_zip: Path, out: Path, review: Path, shas=SHAS) -> list[str]:
    """Escribe `out` y `review` si no hubo ningún error. Devuelve los errores."""
    errors = [
        f"{path.name}: el SHA-256 no es el esperado"
        for path, sha in zip((sr_zip, fndds_zip), shas)
        if hashlib.sha256(path.read_bytes()).hexdigest() != sha
    ]
    if errors:
        return errors
    with source.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        missing = [c for c in COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            return [f"fila 1: falta la columna {c}" for c in missing]
        lines = [(reader.line_num, line) for line in reader]

    usda = _read_usda(sr_zip, fndds_zip)
    ids, names, rows = set(), set(), []
    for number, line in lines:
        found: list[str] = []
        if None in line:
            found.append("tiene columnas de más (¿una coma sin comillas?)")
        else:
            row = {c: (line[c] or "").strip() for c in COLUMNS}
            if row["id"] in ids:
                found.append(f"id repetido: {row['id']}")
            if _fold(row["nombre"]) in names:
                found.append(f"nombre repetido: {row['nombre']}")
            ids.add(row["id"])
            names.add(_fold(row["nombre"]))
            if food := _food(row, usda, found):
                rows.append((*food, row["origen"]))
        errors += [f"fila {number}: {message}" for message in found]
    if errors:
        return errors

    foods = sorted((food for food, _, _ in rows), key=lambda f: f["id"])
    # Un alimento por línea, para que el diff se lea.
    body = ",\n".join(json.dumps(f, ensure_ascii=False, separators=(",", ":")) for f in foods)
    out.write_bytes(f"[\n{body}\n]\n".encode())
    review.write_bytes(_review(rows).encode())
    return []


def main(args: list[str]) -> int:
    if len(args) != 2:
        print("Uso: python3 -I scripts/alimentos.py <zip de SR Legacy> <zip de FNDDS>", file=sys.stderr)
        return 2
    errors = build(
        ROOT / "data/alimentos.csv",
        Path(args[0]),
        Path(args[1]),
        ROOT / "src/data/foods.json",
        ROOT / "data/alimentos-revision.md",
    )
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
