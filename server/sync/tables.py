"""Nombre en el cable ↔ tabla y columnas. Los nombres que van a una consulta salen siempre de acá."""

from dataclasses import dataclass, field
from typing import Any

from pydantic.alias_generators import to_camel

from server.sync import models


@dataclass(frozen=True)
class Table:
    wire_name: str
    sql_name: str
    model: type[models.Row]
    # el contenido con datos de salud que se vacía al borrar la fila, que en la base queda marcada
    emptied_on_delete: dict[str, Any] = field(default_factory=dict)
    # solo la acepta la cuenta dueña
    owner_only: bool = False

    @property
    def columns(self) -> tuple[str, ...]:
        """Las propias de la fila; `owner_id`, `rev` y `deleted_at` son del servidor."""
        return tuple(self.model.model_fields)

    def to_wire(self, record: dict) -> dict:
        """De una fila de la base (como `to_jsonb`) a la forma del cable, sin los campos vacíos."""
        row = {}
        for column in self.columns:
            value = record.get(column)
            if value is None:
                continue
            if column.endswith("_at"):
                value = models.format_stamp(models.parse_stamp(value))
            row[to_camel(column)] = value
        return row


TABLES = {
    table.wire_name: table
    for table in (
        Table("routines", "routines", models.Routine),
        Table("routineDays", "routine_days", models.RoutineDay),
        Table("routineItems", "routine_items", models.RoutineItem),
        Table("sessions", "sessions", models.Session, {"heel_pain": None, "knee_pain": None, "pains": None}),
        Table("setLogs", "set_logs", models.SetLog),
        Table("exerciseMaxes", "exercise_maxes", models.ExerciseMax),
        Table("reminders", "reminders", models.Reminder),
        Table("reminderLogs", "reminder_logs", models.ReminderLog),
        Table("foodEntries", "food_entries", models.FoodEntry),
        Table("customFoods", "custom_foods", models.CustomFood),
        Table("calorieGoals", "calorie_goals", models.CalorieGoal),
        Table("exerciseAliases", "exercise_aliases", models.ExerciseAlias),
        Table("reminderPlans", "reminder_plans", models.ReminderPlan),
        Table("stockEvents", "stock_events", models.StockEvent),
        Table("waterLogs", "water_logs", models.WaterLog),
        Table("waterGoals", "water_goals", models.WaterGoal),
        Table("injuries", "injuries", models.Injury, {"name": ""}),
        Table("bodyWeights", "body_weights", models.BodyWeight, {"kg": 0}),
        Table("bodyweightExercises", "bodyweight_exercises", models.BodyweightExercise),
        Table("dietDays", "diet_days", models.DietDay),
        Table("dietNotes", "diet_notes", models.DietNote),
        Table("foodMarks", "food_marks", models.FoodMark),
        Table("runs", "runs", models.Run),
        Table(
            "labReports", "lab_reports", models.LabReport,
            {"day": None, "lab": None, "note": None, "source": None, "results": None}, owner_only=True,
        ),
    )
}
