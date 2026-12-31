"""How much of a supplement is left. Pure computation, the same as `src/domain/stock.ts`: the cases in
`src/domain/fixtures/stock.json` apply to both."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from math import floor

DEFAULT_WARN_DAYS = 3


@dataclass(frozen=True)
class Event:
    id: str
    kind: str  # "count" or "add"
    amount: float
    unit: str
    day: str
    happened_at: datetime


@dataclass(frozen=True)
class Taken:
    id: str
    day: str
    taken_at: datetime
    amount: float | None


@dataclass(frozen=True)
class Stock:
    remaining: float
    days: int  # how many days of doses it lasts
    low: bool
    taken: bool  # a dose was subtracted after the last count or purchase
    container: str  # the movement that identifies the container


def _cents(amount: float) -> int:
    """In whole hundredths, so decimals do not accumulate error. `floor(x + .5)`, like `Math.round`."""
    return floor(amount * 100 + 0.5)


def _container(events: list[Event], unit: str, threshold: int) -> str:
    """The current container, among the already sorted movements; there is at least one count in `unit`."""
    counts = [(index, event) for index, event in enumerate(events) if event.kind == "count"]
    # the streak: the counts in the current unit with no count in another unit in between; the cut comes before it
    last = max(i for i, (_, event) in enumerate(counts) if event.unit == unit)
    first = last
    while first > 0 and counts[first - 1][1].unit == unit:
        first -= 1
    cut = counts[first - 1][0] if first > 0 else -1
    opening = [
        e for e in events[cut + 1 :] if e.unit == unit and (e.kind == "add" or _cents(e.amount) > threshold)
    ]
    return (opening[-1] if opening else counts[first][1]).id


def stock_of(
    unit: str | None,
    dose: float | None,
    warn_days: int | None,
    times_per_day: int,
    events: Iterable[Event],
    logs: Iterable[Taken],
) -> Stock | None:
    """Without tracking set up, or without any count in its unit, there is no answer."""
    if unit is None or dose is None:
        return None
    warn_days = DEFAULT_WARN_DAYS if warn_days is None else warn_days
    ordered = sorted(events, key=lambda e: (e.happened_at, e.id))
    steps = sorted(
        [*((e.happened_at, e.id, e) for e in ordered if e.unit == unit), *((t.taken_at, t.id, t) for t in logs)],
        key=lambda step: step[:2],
    )
    remaining, count_day, taken = None, "", False
    for _, _, step in steps:
        if isinstance(step, Event):
            if step.kind == "count":
                remaining, count_day = _cents(step.amount), step.day
            elif remaining is not None:
                remaining += _cents(step.amount)
            else:
                continue
            taken = False
        elif remaining is not None and step.day >= count_day:
            remaining = max(0, remaining - _cents(dose if step.amount is None else step.amount))
            taken = True
    if remaining is None:
        return None
    daily = _cents(dose) * times_per_day
    return Stock(
        remaining=remaining / 100,
        days=remaining // daily,
        low=remaining <= warn_days * daily,
        taken=taken,
        container=_container(ordered, unit, warn_days * daily),
    )
