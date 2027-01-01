"""AI spend and its monthly caps.

Before calling the model the most it can cost is reserved; afterwards it is settled to the real cost or released. A
reservation nobody settled keeps counting: it is not known whether the call was charged.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

import psycopg

from server.errors import ApiError

MONTHLY_CAP_MICRO = 5_000_000  # USD 5, adding up all the app's AI
MONTHLY_LIMITS = {"label": 100}  # calls per month for each feature
ZONE = ZoneInfo("America/Argentina/Buenos_Aires")
MONTH_CAP_TEXT = "Llegaste al tope de este mes. Cargala a mano."

# lock spaces 1 and 2 belong to the sign-in limit
LOCK_SPACE = 3


def month_of(now: datetime) -> str:
    """The month in Argentina time, like "2026-12". `now` must be timezone-aware."""
    return now.astimezone(ZONE).strftime("%Y-%m")


def reserve(
    conn: psycopg.Connection, account_id: str, feature: str, model: str, amount_micro: int, now: datetime
) -> int:
    """Records the call before making it, so many at once do not get past the caps. Returns the row id."""
    month = month_of(now)
    with conn.transaction():
        conn.execute("select pg_advisory_xact_lock(%s, 0)", [LOCK_SPACE])
        spent, calls = conn.execute(
            "select coalesce(sum(cost_micro_usd), 0), count(*) filter (where feature = %s) "
            "from ai_usage where month = %s and state <> 'released'",
            [feature, month],
        ).fetchone()
        if spent + amount_micro > MONTHLY_CAP_MICRO or calls >= MONTHLY_LIMITS[feature]:
            raise ApiError(429, "month_cap", MONTH_CAP_TEXT)
        (usage_id,) = conn.execute(
            "insert into ai_usage (owner_id, feature, month, model, cost_micro_usd, state) "
            "values (%s, %s, %s, %s, %s, 'reserved') returning id",
            [account_id, feature, month, model, amount_micro],
        ).fetchone()
    return usage_id


def settle(conn: psycopg.Connection, usage_id: int, cost_micro: int) -> None:
    """The call finished: what it really cost stays."""
    conn.execute("update ai_usage set cost_micro_usd = %s, state = 'settled' where id = %s", [cost_micro, usage_id])


def release(conn: psycopg.Connection, usage_id: int) -> None:
    """The call was not charged: the row stops counting."""
    conn.execute("update ai_usage set cost_micro_usd = 0, state = 'released' where id = %s", [usage_id])
