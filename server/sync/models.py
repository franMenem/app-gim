"""Models of each table. On the wire the fields go in camelCase, as in `src/domain/types.ts`."""

import re
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, BeforeValidator, ConfigDict, Field, PlainSerializer, field_validator, model_validator
from pydantic.alias_generators import to_camel


def parse_stamp(value: Any) -> datetime:
    """ISO 8601 date with timezone offset, converted to UTC with milliseconds."""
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


# Full date and time, with seconds and offset; the same form the backup requires (`src/domain/backup.ts`).
STAMP_FORM = re.compile(
    r"[1-9]\d{3}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)", re.ASCII
)


def wire_stamp(value: Any) -> datetime:
    """A date received from a device."""
    if isinstance(value, str) and not STAMP_FORM.fullmatch(value):
        raise ValueError("la fecha tiene que ser ISO 8601 completa")
    return parse_stamp(value)


def format_stamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("no puede ser solo espacios")
    return value


# `[0-9]` and not `\d`, which also accepts digits from other alphabets.
TIME_FORM = re.compile(r"([01][0-9]|2[0-3]):[0-5][0-9]")
DAY_FORM = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def _time_of_day(value: str) -> str:
    if not TIME_FORM.fullmatch(value):
        raise ValueError("la hora tiene que ser HH:MM")
    return value


def _calendar_day(value: str) -> str:
    if not DAY_FORM.fullmatch(value):
        raise ValueError("el día tiene que ser AAAA-MM-DD")
    date.fromisoformat(value)  # rejects dates that do not exist
    return value


def _no_repeats(value: list[int]) -> list[int]:
    if len(set(value)) != len(value):
        raise ValueError("hay días repetidos")
    return value


def _storable(value: Any) -> bool:
    """Postgres does not store the null character or lone halves of a character."""
    if isinstance(value, str):
        return "\x00" not in value and not any("\ud800" <= char <= "\udfff" for char in value)
    if isinstance(value, dict):
        return all(_storable(k) and _storable(v) for k, v in value.items())
    if isinstance(value, list):
        return all(_storable(v) for v in value)
    return True


Stamp = Annotated[datetime, BeforeValidator(wire_stamp), PlainSerializer(format_stamp, when_used="json")]
# The caps keep an absurd value from making the whole batch write fail.
Id = Annotated[str, Field(min_length=1, max_length=500)]
Ref = Annotated[str, Field(max_length=500)]
Text = Annotated[str, Field(max_length=10_000)]
Int = Annotated[int, Field(ge=-(2**31), le=2**31 - 1)]
Float = Annotated[float, Field(allow_inf_nan=False)]
ReminderName = Annotated[str, Field(min_length=1, max_length=80), AfterValidator(_not_blank)]
TimeOfDay = Annotated[str, AfterValidator(_time_of_day)]
CalendarDay = Annotated[str, AfterValidator(_calendar_day)]
# 1 is Monday and 7 is Sunday.
Weekdays = Annotated[list[Annotated[int, Field(ge=1, le=7)]], Field(min_length=1), AfterValidator(_no_repeats)]
Positive = Annotated[float, Field(gt=0, allow_inf_nan=False)]
NotNegative = Annotated[float, Field(ge=0, allow_inf_nan=False)]


def _dose(value: float) -> float:
    """0.01 or more and with 2 decimals at most (like `isDose` in the app): so there is never a division by zero."""
    if value < 0.01 or abs(value * 100 - round(value * 100)) >= 1e-7:
        raise ValueError("la dosis va de 0,01 en adelante, con 2 decimales como máximo")
    return value


Dose = Annotated[float, Field(allow_inf_nan=False), AfterValidator(_dose)]


class Wire(BaseModel):
    """Strict with types; extra fields are ignored."""

    model_config = ConfigDict(strict=True, alias_generator=to_camel)

    @field_validator("*", mode="before")
    @classmethod
    def present_and_storable(cls, value: Any) -> Any:
        # an empty optional field is omitted, it never travels as null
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
    source: Text  # free text, so values can be added without updating the server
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
    removed_times: list[TimeOfDay] | None = None  # main times already removed
    unit: Text | None = None
    dose: Dose | None = None
    warn_days: Int | None = None


class StockEvent(Row):
    reminder_id: Ref
    kind: Text  # `kind` and `unit` are free text, so values can be added without updating the server
    amount: NotNegative
    unit: Text
    day: CalendarDay
    happened_at: Stamp


class FoodEntry(Row):
    day: CalendarDay
    meal: Text  # `meal`, `measure` and `basis` are free text, so values can be added without updating the server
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
    # without the screen's limits (40 characters, no repeats): so no injury fails to upload
    name: Text
    is_active: bool


class BodyWeight(Row):
    day: CalendarDay
    kg: Positive


class BodyweightExercise(Row):
    exercise_name: Text


# Unlike `Weekdays` (reminders), it can be empty: a day type with no days marked.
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
        """With an amount come the food, grams, kcal and measure; without an amount, none."""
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
    meals: dict[str, list[DietOption]]  # the key is the meal; an unknown one is stored anyway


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


# The lab report caps: those of `LAB_LIMITS` (`src/domain/labs/types.ts`), which the screen uses as `maxLength`.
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
        """If the lab marked the value, it has to be stated whether that is an alert; without a mark, there is nothing
        to state."""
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
    server_id: Ref | None = None  # the ID of the server the device knows
    # each change is validated separately: a bad one does not stop the others
    changes: Annotated[list[Any], Field(max_length=200)]

    @field_validator("*", mode="before")
    @classmethod
    def present_and_storable(cls, value: Any) -> Any:
        return value
