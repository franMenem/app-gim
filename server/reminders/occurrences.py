"""When each reminder falls. Pure computation: the time and day are the phone's."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

HORIZON = timedelta(hours=14)


@dataclass(frozen=True)
class Reminder:
    id: str
    time_of_day: str  # "HH:MM"
    days: list[int]  # 1 is Monday and 7 is Sunday


@dataclass(frozen=True)
class Plan:
    """The `reminder_plans` row, what is needed to know the times."""

    main_slot: str
    main_time: str
    more_times: list[dict]  # [{"slot": ..., "time": ...}]
    updated_at: datetime
    removed_times: list[str] | None = None


def reminder_times(time_of_day: str, updated_at: datetime, plan: Plan | None) -> list[tuple[str, str]]:
    """A reminder's times as (identifier, time), sorted. The same rule as `reminderTimes` in the app.

    The reminder and its plan are two rows and can arrive out of step: if the main time does not match, the plan's time
    wins when the reminder's row is older, or when the reminder's time is that of an extra time or of an already removed
    main time; otherwise the reminder's time wins, which is what an app without extra times writes.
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
    day: str  # "YYYY-MM-DD"
    time_of_day: str
    due_at: datetime


def due_at(day: str, time_of_day: str, zone: str) -> datetime:
    """The instant, in UTC, of a day and time on the phone.

    With the daylight saving change, a time that does not exist shifts forward and, of a repeated one, the first
    occurrence counts: both are what `fold=0` does.
    """
    local = datetime.combine(date.fromisoformat(day), time.fromisoformat(time_of_day), ZoneInfo(zone))
    return local.astimezone(UTC)


def upcoming(reminders: Iterable[Reminder], zone: str, now: datetime) -> list[Occurrence]:
    """What falls due after `now` and up to 14 hours later, in order."""
    today = now.astimezone(ZoneInfo(zone)).date()
    # yesterday too, for a time shifted by daylight saving; tomorrow too, because the window crosses midnight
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
