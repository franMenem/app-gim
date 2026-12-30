"""El gasto de IA y sus topes por mes.

Antes de llamar al modelo se reserva el máximo que puede costar; después se ajusta al costo real o se libera. Una
reserva que nadie ajustó sigue contando: no se sabe si la llamada se cobró.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

import psycopg

from server.errors import ApiError

MONTHLY_CAP_MICRO = 5_000_000  # USD 5, sumando toda la IA de la app
MONTHLY_LIMITS = {"label": 100}  # llamadas por mes de cada función
ZONE = ZoneInfo("America/Argentina/Buenos_Aires")
MONTH_CAP_TEXT = "Llegaste al tope de este mes. Cargala a mano."

# los espacios 1 y 2 de los candados son del límite de ingreso
LOCK_SPACE = 3


def month_of(now: datetime) -> str:
    """El mes de la hora argentina, como "2026-12". `now` tiene que traer zona."""
    return now.astimezone(ZONE).strftime("%Y-%m")


def reserve(
    conn: psycopg.Connection, account_id: str, feature: str, model: str, amount_micro: int, now: datetime
) -> int:
    """Anota la llamada antes de hacerla, así muchas a la vez no pasan los topes. Devuelve el id de la fila."""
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
    """La llamada terminó: queda lo que costó de verdad."""
    conn.execute("update ai_usage set cost_micro_usd = %s, state = 'settled' where id = %s", [cost_micro, usage_id])


def release(conn: psycopg.Connection, usage_id: int) -> None:
    """La llamada no se cobró: la fila deja de contar."""
    conn.execute("update ai_usage set cost_micro_usd = 0, state = 'released' where id = %s", [usage_id])
