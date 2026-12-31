"""The calculation of what is left: the same cases as `src/domain/stock.test.ts`."""

import json
from datetime import datetime
from pathlib import Path

import pytest

from server.reminders.stock import Event, Taken, stock_of

CASES = json.loads(
    (Path(__file__).resolve().parents[2] / "src" / "domain" / "fixtures" / "stock.json").read_text(encoding="utf-8")
)


def compute(case, events, logs):
    plan = case["plan"]
    found = stock_of(plan.get("unit"), plan.get("dose"), plan.get("warnDays"), case["horas"], events, logs)
    return None if found is None else vars(found)


@pytest.mark.parametrize("case", CASES, ids=[case["nombre"] for case in CASES])
def test_lo_que_queda_es_lo_mismo_que_en_la_app(case):
    stamp = datetime.fromisoformat
    events = [
        Event(e["id"], e["kind"], e["amount"], e["unit"], e["day"], stamp(e["happenedAt"])) for e in case["movimientos"]
    ]
    logs = [Taken(t["id"], t["day"], stamp(t["takenAt"]), t.get("amount")) for t in case["tomas"]]
    assert compute(case, events, logs) == case["queda"]
    assert compute(case, events[::-1], logs[::-1]) == case["queda"]
