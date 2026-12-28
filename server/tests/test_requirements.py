"""Producción instala `api/requirements.txt`; las pruebas, `uv.lock`. Tienen que ser las mismas versiones."""

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
EXPORT = "uv export --locked --no-dev --no-hashes --no-emit-project --no-annotate --no-header"


def packages(text: str) -> set[str]:
    lines = (line.strip() for line in text.splitlines())
    return {line for line in lines if line and not line.startswith("#")}


def test_produccion_instala_las_versiones_probadas():
    locked = subprocess.run(EXPORT.split(), cwd=ROOT, capture_output=True, text=True)
    assert locked.returncode == 0, locked.stderr
    installed = packages((ROOT / "api/requirements.txt").read_text())
    assert installed == packages(locked.stdout), (
        f"api/requirements.txt no coincide con uv.lock. Se arregla con:\n{EXPORT} --output-file api/requirements.txt"
    )
