"""What the model answers and what the route returns to the phone."""

from typing import Literal

from pydantic import BaseModel


class Column(BaseModel):
    """A column of the table, as written. What was not read is `None`."""

    kcal: float | None = None
    kj: float | None = None
    protein: float | None = None
    carbs: float | None = None
    fat: float | None = None


class LabelReading(BaseModel):
    is_nutrition_table: bool
    name: str | None = None
    portion_size: float | None = None
    portion_unit: str | None = None  # "g", "ml" or whatever the package says
    hundred_unit: str | None = None  # the unit of the "per 100" column
    per_portion: Column = Column()
    per_100: Column = Column()


class LabelResult(BaseModel):
    name: str | None
    basis: Literal["portion", "hundred"]
    measure: Literal["g", "ml"]
    portion: float | None
    kcal: float | None  # of the chosen basis
    protein: float | None  # of the chosen basis
    mismatch: bool
