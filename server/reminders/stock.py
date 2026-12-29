"""Cuánto queda de un suplemento. Cálculo puro, el mismo que `src/domain/stock.ts`: los casos de
`src/domain/fixtures/stock.json` valen para los dos."""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from math import floor

DEFAULT_WARN_DAYS = 3


@dataclass(frozen=True)
class Event:
    id: str
    kind: str  # "count" o "add"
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
    days: int  # para cuántos días de toma alcanza
    low: bool
    taken: bool  # hubo una toma restada después del último conteo o compra
    container: str  # el movimiento que identifica el envase


def _cents(amount: float) -> int:
    """En centésimas enteras, para que los decimales no acumulen error. `floor(x + .5)`, como `Math.round`."""
    return floor(amount * 100 + 0.5)


def _container(events: list[Event], unit: str, threshold: int) -> str:
    """El envase actual, entre los movimientos ya ordenados; hay al menos un conteo en `unit`."""
    counts = [(index, event) for index, event in enumerate(events) if event.kind == "count"]
    # la racha: los conteos en la unidad actual sin uno en otra en el medio; antes de ella está el corte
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
    """Sin cuenta, o sin ningún conteo en su unidad, no hay respuesta."""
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
