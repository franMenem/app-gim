"""Lo que contesta el modelo y lo que la ruta le devuelve al teléfono."""

from typing import Literal

from pydantic import BaseModel


class Column(BaseModel):
    """Una columna de la tabla, tal como está escrita. Lo que no se leyó es `None`."""

    kcal: float | None = None
    kj: float | None = None
    protein: float | None = None
    carbs: float | None = None
    fat: float | None = None


class LabelReading(BaseModel):
    is_nutrition_table: bool
    name: str | None = None
    portion_size: float | None = None
    portion_unit: str | None = None  # "g", "ml" o lo que diga el envase
    hundred_unit: str | None = None  # la unidad de la columna "cada 100"
    per_portion: Column = Column()
    per_100: Column = Column()


class LabelResult(BaseModel):
    name: str | None
    basis: Literal["portion", "hundred"]
    measure: Literal["g", "ml"]
    portion: float | None
    kcal: float | None  # de la base elegida
    protein: float | None  # de la base elegida
    mismatch: bool
