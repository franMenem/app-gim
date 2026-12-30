"""Leer una etiqueta: reservar el gasto, llamar al modelo, anotar lo que costó y controlar lo que leyó.

Al registro van solo nombres de clases de error: un error puede repetir la foto o lo leído.
"""

import logging
from datetime import datetime

import psycopg
from pydantic import ValidationError

from server.errors import ApiError
from server.food_ai import usage
from server.food_ai.checks import check_label
from server.food_ai.client import LabelReader, ModelReply, ProviderError
from server.food_ai.models import LabelReading, LabelResult

log = logging.getLogger(__name__)

UNAVAILABLE_TEXT = "La lectura de fotos no está disponible. Cargala a mano."
READ_FAILED_TEXT = "No se pudo leer la foto. Probá de nuevo o cargala a mano."
UNREADABLE_TEXT = "No pudimos leer la tabla. Probá con más luz y de frente, o cargala a mano."


def unavailable() -> ApiError:
    return ApiError(503, "unavailable", UNAVAILABLE_TEXT)


def _read_failed() -> ApiError:
    return ApiError(502, "read_failed", READ_FAILED_TEXT)


def read_label(
    conn: psycopg.Connection, account_id: str, reader: LabelReader, jpeg_b64: str, now: datetime
) -> LabelResult:
    """Lo que se leyó de la foto, o `ApiError`. La conexión tiene que venir sin transacción abierta."""
    model = reader.model
    usage_id = usage.reserve(conn, account_id, "label", model.name, model.reserve_micro, now)
    reply = _call(conn, usage_id, reader, jpeg_b64)  # fuera de toda transacción: tarda segundos
    _settle(conn, usage_id, model.cost(reply.input_tokens, reply.output_tokens))
    if reply.stop_reason != "end_turn":  # quedó a medias o el modelo se negó
        raise _read_failed()
    result = check_label(_parse(reply.text))
    if result is None:
        raise ApiError(422, "unreadable", UNREADABLE_TEXT)
    return result


def _call(conn: psycopg.Connection, usage_id: int, reader: LabelReader, jpeg_b64: str) -> ModelReply:
    """La respuesta del modelo. Si falla, la reserva se libera solo cuando se sabe que no se cobró."""
    try:
        return reader.read(jpeg_b64)
    except ProviderError as error:
        kind = error.kind
    except Exception as error:
        kind = "uncertain"
        log.error("Falló la lectura de la etiqueta: %s", type(error).__name__)
    # fuera del `except`: así la respuesta no arrastra el error original
    if kind != "uncertain":
        usage.release(conn, usage_id)
    if kind == "month_cap":
        raise ApiError(429, "month_cap", usage.MONTH_CAP_TEXT)
    if kind == "unavailable":
        raise unavailable()
    raise _read_failed()


def _settle(conn: psycopg.Connection, usage_id: int, cost_micro: int) -> None:
    """Anota el costo real. Si falla, la lectura ya está pagada: sigue, y queda contada la reserva."""
    try:
        usage.settle(conn, usage_id, cost_micro)
    except Exception as error:
        log.error("No se pudo ajustar el gasto de IA: %s", type(error).__name__)


def _parse(text: str) -> LabelReading:
    try:
        return LabelReading.model_validate_json(text)
    except ValidationError as error:
        kind = type(error).__name__
    log.error("La respuesta del modelo no tiene la forma esperada: %s", kind)
    raise _read_failed()
