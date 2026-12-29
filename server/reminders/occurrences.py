"""Cuándo cae cada aviso. Cálculo puro: la hora y el día son los del teléfono."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

HORIZON = timedelta(hours=14)


@dataclass(frozen=True)
class Reminder:
    id: str
    time_of_day: str  # "HH:MM"
    days: list[int]  # 1 es lunes y 7 es domingo


@dataclass(frozen=True)
class Plan:
    """La fila de `reminder_plans`, lo que hace falta para saber las horas."""

    main_slot: str
    main_time: str
    more_times: list[dict]  # [{"slot": ..., "time": ...}]
    updated_at: datetime
    removed_times: list[str] | None = None


def reminder_times(time_of_day: str, updated_at: datetime, plan: Plan | None) -> list[tuple[str, str]]:
    """Las horas de un aviso como (identificador, hora), ordenadas. La misma regla que `reminderTimes` en la app.

    El aviso y su plan son dos filas y pueden llegar cruzadas: si la hora principal no coincide, vale la del plan
    cuando la fila del aviso es más vieja o cuando la suya es la de una hora extra o la de una principal ya borrada; si
    no, la del aviso, que es lo que escribe una app sin horas extra.
    """
    if plan is None:
        return [("", time_of_day)]
    main = time_of_day
    if time_of_day != plan.main_time:
        extra = any(t["slot"] != plan.main_slot and t["time"] == time_of_day for t in plan.more_times)
        removed = time_of_day in (plan.removed_times or ())
        if extra or removed or updated_at < plan.updated_at:
            main = plan.main_time
    times = {plan.main_slot: main}
    for more in plan.more_times:
        times.setdefault(more["slot"], more["time"])
    return sorted(times.items(), key=lambda item: (item[1], item[0]))


@dataclass(frozen=True)
class Occurrence:
    reminder_id: str
    day: str  # "AAAA-MM-DD"
    time_of_day: str
    due_at: datetime


def due_at(day: str, time_of_day: str, zone: str) -> datetime:
    """El instante, en UTC, de un día y una hora del teléfono.

    Con el cambio de hora oficial, la que no existe se corre hacia adelante y de la repetida vale la primera: las dos
    cosas son lo que hace `fold=0`.
    """
    local = datetime.combine(date.fromisoformat(day), time.fromisoformat(time_of_day), ZoneInfo(zone))
    return local.astimezone(UTC)


def upcoming(reminders: Iterable[Reminder], zone: str, now: datetime) -> list[Occurrence]:
    """Lo que cae después de `now` y hasta 14 horas más, en orden."""
    today = now.astimezone(ZoneInfo(zone)).date()
    # con ayer, por una hora corrida por el cambio oficial; con mañana, porque el alcance cruza la medianoche
    days = [today + timedelta(days=offset) for offset in (-1, 0, 1)]
    found = []
    for reminder in reminders:
        for day in days:
            if day.isoweekday() not in reminder.days:
                continue
            moment = due_at(day.isoformat(), reminder.time_of_day, zone)
            if now < moment <= now + HORIZON:
                found.append(Occurrence(reminder.id, day.isoformat(), reminder.time_of_day, moment))
    return sorted(found, key=lambda o: (o.due_at, o.reminder_id, o.time_of_day))
