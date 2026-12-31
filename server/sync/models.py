"""Modelos de cada tabla. En el cable los campos van en camelCase, como en `src/domain/types.ts`."""

import re
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, PlainSerializer, field_validator, model_validator
from pydantic.alias_generators import to_camel


def parse_stamp(value: Any) -> datetime:
    """Fecha ISO 8601 con huso, llevada a UTC con milisegundos."""
    if not isinstance(value, str):
        raise ValueError("la fecha tiene que ser texto")
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("a la fecha le falta el huso")
    try:
        parsed = parsed.astimezone(UTC)
    except OverflowError:
        raise ValueError("fecha fuera de rango") from None
    return parsed.replace(microsecond=parsed.microsecond // 1000 * 1000)


# Fecha y hora completa, con segundos y huso; la misma forma que exige el respaldo (`src/domain/backup.ts`).
STAMP_FORM = re.compile(
    r"[1-9]\d{3}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)", re.ASCII
)


def wire_stamp(value: Any) -> datetime:
    """Una fecha recibida de un dispositivo."""
    if isinstance(value, str) and not STAMP_FORM.fullmatch(value):
        raise ValueError("la fecha tiene que ser ISO 8601 completa")
    return parse_stamp(value)


def format_stamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("no puede ser solo espacios")
    return value


# `[0-9]` y no `\d`, que también acepta dígitos de otros alfabetos.
TIME_FORM = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")
DAY_FORM = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def _time_of_day(value: str) -> str:
    if not TIME_FORM.fullmatch(value):
        raise ValueError("la hora tiene que ser HH:MM")
    return value


def _calendar_day(value: str) -> str:
    if not DAY_FORM.fullmatch(value):
        raise ValueError("el día tiene que ser AAAA-MM-DD")
    date.fromisoformat(value)  # rechaza las fechas que no existen
    return value


def _no_repeats(value: list[int]) -> list[int]:
    if len(set(value)) != len(value):
        raise ValueError("hay días repetidos")
    return value


def _storable(value: Any) -> bool:
    """Postgres no guarda el carácter nulo ni mitades sueltas de un carácter."""
    if isinstance(value, str):
        return "\x00" not in value and not any("\ud800" <= char <= "\udfff" for char in value)
    if isinstance(value, dict):
        return all(_storable(k) and _storable(v) for k, v in value.items())
    if isinstance(value, list):
        return all(_storable(v) for v in value)
    return True


Stamp = Annotated[datetime, BeforeValidator(wire_stamp), PlainSerializer(format_stamp, when_used="json")]
# Los topes evitan que un dato disparatado haga fallar la escritura de todo el lote.
Id = Annotated[str, Field(min_length=1, max_length=500)]
Ref = Annotated[str, Field(max_length=500)]
Text = Annotated[str, Field(max_length=10_000)]
Int = Annotated[int, Field(ge=-(2**31), le=2**31 - 1)]
Float = Annotated[float, Field(allow_inf_nan=False)]
ReminderName = Annotated[str, Field(min_length=1, max_length=80), AfterValidator(_not_blank)]
TimeOfDay = Annotated[str, AfterValidator(_time_of_day)]
CalendarDay = Annotated[str, AfterValidator(_calendar_day)]
# 1 es lunes y 7 es domingo.
Weekdays = Annotated[list[Annotated[int, Field(ge=1, le=7)]], Field(min_length=1), AfterValidator(_no_repeats)]
Positive = Annotated[float, Field(gt=0, allow_inf_nan=False)]
NotNegative = Annotated[float, Field(ge=0, allow_inf_nan=False)]


def _dose(value: float) -> float:
    """De 0,01 o más y con 2 decimales como máximo (como `isDose` en la app): nunca se divide por cero."""
    if value < 0.01 or abs(value * 100 - round(value * 100)) >= 1e-7:
        raise ValueError("la dosis va de 0,01 en adelante, con 2 decimales como máximo")
    return value


Dose = Annotated[float, Field(allow_inf_nan=False), AfterValidator(_dose)]


class Wire(BaseModel):
    """Estricto con los tipos; los campos de más se ignoran."""

    model_config = ConfigDict(strict=True, alias_generator=to_camel)

    @field_validator("*", mode="before")
    @classmethod
    def present_and_storable(cls, value: Any) -> Any:
        # un campo opcional vacío se omite, nunca viaja como null
        if value is None:
            raise ValueError("no puede ser null")
        if not _storable(value):
            raise ValueError("tiene caracteres que no se pueden guardar")
        return value


class Alternative(Wire):
    name: Text
    note: Text | None = None


class Overrides(Wire):
    swaps: dict[str, Text]
    joins: list[list[Ref]]


class Row(Wire):
    id: Id
    created_at: Stamp
    updated_at: Stamp


class Routine(Row):
    name: Text
    format_version: Int
    duration_weeks: Int | None = None
    is_active: bool
    activated_at: Stamp | None = None
    current_week: Int | None = None
    week_cut_at: Stamp | None = None


class RoutineDay(Row):
    routine_id: Ref
    position: Int
    name: Text
    title: Text | None = None
    notice: Text | None = None


class RoutineItem(Row):
    day_id: Ref
    position: Int
    block: Text
    name: Text
    sets: Int
    reps: Text
    tempo: Text | None = None
    target_load: Text | None = None
    rest_seconds: Int | None = None
    group_key: Text | None = None
    notes: Text | None = None
    alternatives: list[Alternative]


class Session(Row):
    routine_id: Ref
    day_id: Ref
    started_at: Stamp
    finished_at: Stamp | None = None
    heel_pain: Int | None = None
    knee_pain: Int | None = None
    notes: Text | None = None
    overrides: Overrides
    week: Int | None = None
    pains: dict[Ref, Int] | None = None


class SetLog(Row):
    session_id: Ref
    item_id: Ref | None = None
    exercise_name: Text
    exercise_key: Ref
    set_number: Int
    weight_kg: Float | None = None
    reps: Int | None = None
    duration_seconds: Int | None = None
    done_at: Stamp


class ExerciseMax(Row):
    exercise_name: Text
    exercise_key: Ref
    weight_kg: Float
    source: Text  # texto libre, para poder sumar valores sin actualizar el servidor
    set_at: Stamp
    counts_body: bool | None = None


class Reminder(Row):
    name: ReminderName
    time_of_day: TimeOfDay
    days: Weekdays
    is_active: bool


class ReminderLog(Row):
    reminder_id: Ref
    name: ReminderName
    day: CalendarDay
    taken_at: Stamp
    amount: Dose | None = None
    day_times: Int | None = None


class ExtraTime(Wire):
    slot: Ref
    time: TimeOfDay


class ReminderPlan(Row):
    main_slot: Ref
    main_time: TimeOfDay
    more_times: list[ExtraTime]
    removed_times: list[TimeOfDay] | None = None  # horas principales ya borradas
    unit: Text | None = None
    dose: Dose | None = None
    warn_days: Int | None = None


class StockEvent(Row):
    reminder_id: Ref
    kind: Text  # `kind` y `unit` son texto libre, para poder sumar valores sin actualizar el servidor
    amount: NotNegative
    unit: Text
    day: CalendarDay
    happened_at: Stamp


class FoodEntry(Row):
    day: CalendarDay
    meal: Text  # `meal`, `measure` y `basis` son texto libre, para poder sumar valores sin actualizar el servidor
    food_id: Ref
    name: Text
    grams: Positive
    kcal_per100: NotNegative
    protein_per100: NotNegative | None = None
    units: Positive | None = None
    unit_name: Text | None = None
    measure: Text


class CustomFood(Row):
    name: Text
    basis: Text
    kcal: NotNegative
    protein: NotNegative | None = None
    portion_grams: Positive | None = None
    measure: Text


class CalorieGoal(Row):
    day: CalendarDay
    kcal: NotNegative | None = None


class ExerciseAlias(Row):
    from_name: Text
    to_name: Text
    renamed_at: Stamp


class WaterLog(Row):
    day: CalendarDay
    ml: Positive


class WaterGoal(Row):
    day: CalendarDay
    ml: Positive | None = None
    glass_ml: Positive | None = None
    bottle_ml: Positive | None = None


class Injury(Row):
    # sin los topes de la pantalla (40 caracteres, sin repetidos): ninguna lesión queda sin subir
    name: Text
    is_active: bool


class BodyWeight(Row):
    day: CalendarDay
    kg: Positive


class BodyweightExercise(Row):
    exercise_name: Text


# A diferencia de `Weekdays` (avisos), puede estar vacía: un tipo de día sin días marcados.
DietWeekdays = Annotated[list[Annotated[int, Field(ge=1, le=7)]], AfterValidator(_no_repeats)]


class DietItem(Wire):
    id: Ref
    name: Text
    food_id: Ref | None = None
    grams: Positive | None = None
    kcal_per100: NotNegative | None = None
    protein_per100: NotNegative | None = None
    units: Positive | None = None
    unit_name: Text | None = None
    measure: Text | None = None

    @model_validator(mode="after")
    def all_or_nothing(self):
        """Con cantidad van el alimento, los gramos, las kcal y la medida; sin cantidad, nada."""
        needed = (self.food_id, self.grams, self.kcal_per100, self.measure)
        extras = (self.protein_per100, self.units, self.unit_name)
        if any(v is None for v in needed) and any(v is not None for v in needed + extras):
            raise ValueError("la cantidad está incompleta")
        return self


class DietOption(Wire):
    id: Ref
    name: Text | None = None
    items: list[DietItem]


class DietDay(Row):
    name: Text
    position: Int
    weekdays: DietWeekdays
    meals: dict[str, list[DietOption]]  # la clave es la comida; una que no se conoce se guarda igual


class DietNote(Row):
    text: Text


class FoodMark(Row):
    day: CalendarDay
    meal: Text
    name: Text
    item_id: Ref


class RunInterval(Wire):
    distance_meters: Int | None = None
    duration_seconds: Int | None = None


class Run(Row):
    day: CalendarDay
    name: Text
    distance_meters: Int | None = None
    duration_seconds: Int | None = None
    intervals: Annotated[list[RunInterval], Field(min_length=1, max_length=100)] | None = None
    rest_seconds: Int | None = None
    notes: Text | None = None


# Los topes de los análisis: los de `LAB_LIMITS` (`src/domain/labs/types.ts`), que la pantalla usa como `maxLength`.
LabName = Annotated[str, Field(min_length=1, max_length=120)]
LabValue = Annotated[str, Field(min_length=1, max_length=60)]
LabMark = Annotated[str, Field(min_length=1, max_length=80)]


class LabResult(Wire):
    id: Id
    name: LabName
    sample: Literal["sangre", "orina", "otra"]
    value_text: LabValue
    unit: Annotated[str, Field(max_length=30)] | None = None
    ref_text: Annotated[str, Field(max_length=300)] | None = None
    lab_mark: LabMark | None = None
    lab_alert: bool | None = None

    @model_validator(mode="after")
    def alert_goes_with_mark(self):
        """Si el laboratorio marcó el valor hay que decir si es un aviso de alerta, y sin marca no hay qué decir."""
        if (self.lab_mark is None) != (self.lab_alert is None):
            raise ValueError("labAlert va si y solo si hay labMark")
        return self


def _distinct_ids(value: list[LabResult]) -> list[LabResult]:
    if len({result.id for result in value}) != len(value):
        raise ValueError("hay resultados repetidos")
    return value


class LabReport(Row):
    day: CalendarDay
    lab: Annotated[str, Field(max_length=80)] | None = None
    note: Annotated[str, Field(max_length=1000)] | None = None
    source: Literal["manual", "ia", "pdf"]
    results: Annotated[list[LabResult], Field(min_length=1, max_length=150), AfterValidator(_distinct_ids)]


class Delete(Wire):
    id: Id
    updated_at: Stamp


class SyncRequest(Wire):
    cursor: Annotated[int, Field(ge=0, le=2**63 - 1)]
    server_id: Ref | None = None  # el del servidor que conoce el dispositivo
    # cada cambio se valida por separado: uno malo no frena a los demás
    changes: Annotated[list[Any], Field(max_length=200)]

    @field_validator("*", mode="before")
    @classmethod
    def present_and_storable(cls, value: Any) -> Any:
        return value
