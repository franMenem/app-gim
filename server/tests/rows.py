"""Filas de ejemplo con la forma que viaja en el cable (la de `src/domain/types.ts`)."""

T0 = "2026-12-20T10:00:00.000Z"


def stamp(minute: int, millis: int = 0) -> str:
    return f"2026-12-21T{minute // 60:02d}:{minute % 60:02d}:00.{millis:03d}Z"


def _row(id: str, updated: str, fields: dict) -> dict:
    return {"id": id, "createdAt": T0, "updatedAt": updated, **fields}


def routine(id="r1", updated=T0, **fields):
    return _row(id, updated, {"name": "Mi rutina", "formatVersion": 1, "isActive": True, **fields})


def routine_day(id="d1", updated=T0, **fields):
    return _row(id, updated, {"routineId": "r1", "position": 0, "name": "Lunes", **fields})


def routine_item(id="i1", updated=T0, **fields):
    base = {"dayId": "d1", "position": 0, "block": "A", "name": "Sentadilla", "sets": 4, "reps": "6-8", "alternatives": []}
    return _row(id, updated, {**base, **fields})


def session(id="s1", updated=T0, **fields):
    base = {"routineId": "r1", "dayId": "d1", "startedAt": T0, "overrides": {"swaps": {}, "joins": []}}
    return _row(id, updated, {**base, **fields})


def set_log(id="l1", updated=T0, **fields):
    base = {"sessionId": "s1", "exerciseName": "Sentadilla", "exerciseKey": "sentadilla", "setNumber": 1, "doneAt": T0}
    return _row(id, updated, {**base, **fields})


def exercise_max(id="m1", updated=T0, **fields):
    base = {"exerciseName": "Sentadilla", "exerciseKey": "sentadilla", "weightKg": 61.0, "source": "manual", "setAt": T0}
    return _row(id, updated, {**base, **fields})


def reminder(id="a1", updated=T0, **fields):
    base = {"name": "Creatina 5 g", "timeOfDay": "09:00", "days": [1, 2, 3, 4, 5, 6, 7], "isActive": True}
    return _row(id, updated, {**base, **fields})


def reminder_log(id="a1:2026-12-21", updated=T0, **fields):
    base = {"reminderId": "a1", "name": "Creatina 5 g", "day": "2026-12-21", "takenAt": T0}
    return _row(id, updated, {**base, **fields})


def reminder_plan(id="a1", updated=T0, **fields):
    """El `id` es el del aviso."""
    base = {"mainSlot": "", "mainTime": "09:00", "moreTimes": [{"slot": "b", "time": "21:00"}], "unit": "g", "dose": 5.0, "warnDays": 3}
    return _row(id, updated, {**base, **fields})


def stock_event(id="a1:e1", updated=T0, **fields):
    base = {"reminderId": "a1", "kind": "count", "amount": 300.0, "unit": "g", "day": "2026-12-20", "happenedAt": T0}
    return _row(id, updated, {**base, **fields})


def food_entry(id="f1", updated=T0, **fields):
    base = {"day": "2026-12-21", "meal": "lunch", "foodId": "arroz", "name": "Arroz", "grams": 150.0, "kcalPer100": 130.0, "measure": "g"}
    return _row(id, updated, {**base, **fields})


def custom_food(id="c1", updated=T0, **fields):
    base = {"name": "Budín de la casa", "basis": "hundred", "kcal": 320.0, "measure": "g"}
    return _row(id, updated, {**base, **fields})


def calorie_goal(day="2026-12-21", updated=T0, **fields):
    """El `id` de un objetivo es su día."""
    return _row(day, updated, {"day": day, **fields})


def exercise_alias(id="sentadila", updated=T0, **fields):
    """El `id` es la clave del nombre viejo."""
    base = {"fromName": "Sentadila", "toName": "Sentadilla", "renamedAt": T0}
    return _row(id, updated, {**base, **fields})


def water_log(id="w1", updated=T0, **fields):
    base = {"day": "2026-12-21", "ml": 250.0}
    return _row(id, updated, {**base, **fields})


def water_goal(day="2026-12-21", updated=T0, **fields):
    """El `id` es su día; la fila de los tamaños usa el 0001-01-01."""
    return _row(day, updated, {"day": day, **fields})


def put(table: str, row: dict) -> dict:
    return {"table": table, "op": "put", "row": row}


def delete(table: str, id: str, updated: str) -> dict:
    return {"table": table, "op": "delete", "id": id, "updatedAt": updated}


def injury(id="x1", updated=T0, **fields):
    return _row(id, updated, {"name": "Hombro", "isActive": True, **fields})


def body_weight(day="2026-12-21", updated=T0, **fields):
    """El `id` de un peso es su día."""
    return _row(day, updated, {"day": day, "kg": 80.0, **fields})


def bodyweight_exercise(id="dominadas", updated=T0, **fields):
    """El `id` es la clave del nombre."""
    return _row(id, updated, {"exerciseName": "Dominadas", **fields})


def diet_item(id="x1", **fields):
    """Un renglón con cantidad; sin `foodId` y compañía es uno escrito."""
    return {"id": id, "name": "Pan", "foodId": "pan", "grams": 60.0, "kcalPer100": 250.0, "measure": "g", **fields}


def diet_day(id="dd1", updated=T0, **fields):
    option = {"id": "o1", "items": [diet_item(), {"id": "x2", "name": "Fruta"}]}
    base = {"name": "Mi dieta", "position": 0, "weekdays": [], "meals": {"breakfast": [option]}}
    return _row(id, updated, {**base, **fields})


def diet_note(id="pautas", updated=T0, **fields):
    return _row(id, updated, {"text": "De base: verduras.\nCada tanto: gaseosa.", **fields})


def food_mark(id="k1", updated=T0, **fields):
    base = {"day": "2026-12-21", "meal": "lunch", "name": "Fruta", "itemId": "x2"}
    return _row(id, updated, {**base, **fields})


def run(id="c1", updated=T0, **fields):
    """Una carrera seguida; por pasadas lleva `intervals` en vez de distancia y tiempo."""
    base = {"day": "2026-12-21", "name": "Ronda lunar", "distanceMeters": 5000, "durationSeconds": 1880}
    return _row(id, updated, {**base, **fields})


def lab_result(id="res1", **fields):
    """Un resultado inventado, con lo mínimo obligatorio."""
    return {"id": id, "name": "Glucosa", "sample": "sangre", "valueText": "90", **fields}


def lab_report(id="lab1", updated=T0, **fields):
    base = {"day": "2026-12-20", "source": "manual", "results": [lab_result()]}
    return _row(id, updated, {**base, **fields})
