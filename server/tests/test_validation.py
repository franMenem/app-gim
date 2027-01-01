"""The same list that `src/domain/backup.test.ts` goes through: the backup and the server accept the same."""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from server.sync.tables import TABLES

from .rows import (
    calorie_goal, custom_food, exercise_alias, exercise_max, food_entry, injury, body_weight, bodyweight_exercise, reminder, reminder_log, routine, routine_day, routine_item, session, set_log,
    reminder_plan, stock_event, water_goal, water_log,
    diet_day, diet_note, food_mark, run, lab_report,
)

FIXTURES = Path(__file__).resolve().parents[2] / "src" / "domain" / "fixtures"
SHARED = json.loads((FIXTURES / "validation.json").read_text(encoding="utf-8"))
ROWS = {
    "routines": routine, "routineDays": routine_day, "routineItems": routine_item, "sessions": session, "setLogs": set_log,
    "exerciseMaxes": exercise_max, "reminders": reminder, "reminderLogs": reminder_log,
    "foodEntries": food_entry, "customFoods": custom_food, "calorieGoals": calorie_goal,
    "exerciseAliases": exercise_alias, "reminderPlans": reminder_plan, "stockEvents": stock_event,
    "waterLogs": water_log, "waterGoals": water_goal,
    "exerciseAliases": exercise_alias,
    "injuries": injury, "bodyWeights": body_weight, "bodyweightExercises": bodyweight_exercise,
    "dietDays": diet_day, "dietNotes": diet_note, "foodMarks": food_mark,
    "runs": run,
    "labReports": lab_report,
}

CASES = [(kind, table, field) for kind, group in SHARED.items() for table, fields in group["campos"].items() for field in fields]


def accepted(table: str, row: dict) -> bool:
    try:
        TABLES[table].model.model_validate(row)
    except ValidationError:
        return False
    return True


@pytest.mark.parametrize(("kind", "table", "field"), CASES)
def test_each_field_accepts_the_same_as_the_backup(kind, table, field):
    for value in SHARED[kind]["validos"]:
        assert accepted(table, ROWS[table]() | {field: value}), value
    for value in SHARED[kind]["invalidos"]:
        assert not accepted(table, ROWS[table]() | {field: value}), value


@pytest.mark.parametrize("extra", [{"slot": "b"}, {"time": "21:00"}, {"slot": "b", "time": "9:00"}, {"slot": 1, "time": "21:00"}, None, "21:00"])
def test_each_extra_time_has_its_id_and_a_valid_time(extra):
    assert not accepted("reminderPlans", reminder_plan(moreTimes=[extra]))


def test_the_server_accepts_every_row_of_a_backup_from_the_main_branch():
    backup = json.loads((FIXTURES / "main-backup.json").read_text(encoding="utf-8"))
    # the file is not regenerated: it brings the tables that existed then
    brought = [table for table in TABLES if table in backup]
    assert brought == ["routines", "routineDays", "routineItems", "sessions", "setLogs"]
    for table in brought:
        assert backup[table], table
        for row in backup[table]:
            assert accepted(table, row), (table, row)
