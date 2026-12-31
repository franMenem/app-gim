"""Wire name ↔ table and columns. The names that go into a query always come from here."""

from dataclasses import dataclass, field
from typing import Any

from pydantic.alias_generators import to_camel

from server.sync import models


@dataclass(frozen=True)
class Table:
    wire_name: str
    sql_name: str
    model: type[models.Row]
    # health-data content, emptied when the row is deleted (the row stays in the database, marked as deleted)
    emptied_on_delete: dict[str, Any] = field(default_factory=dict)
    # only accepted from the owner account
    owner_only: bool = False

    @property
    def columns(self) -> tuple[str, ...]:
        """The row's own columns; `owner_id`, `rev` and `deleted_at` belong to the server."""
        return tuple(self.model.model_fields)

    def to_wire(self, record: dict) -> dict:
        """From a database row (as `to_jsonb`) to the wire form, without the empty fields."""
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
