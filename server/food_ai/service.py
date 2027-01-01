"""Reading a label: reserve the spend, call the model, record what it cost and check what it read.

Only error class names go to the log: an error can repeat the photo or what was read.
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
    """What was read from the photo, or `ApiError`. The connection must come with no open transaction."""
    model = reader.model
    usage_id = usage.reserve(conn, account_id, "label", model.name, model.reserve_micro, now)
    reply = _call(conn, usage_id, reader, jpeg_b64)  # outside any transaction: it takes seconds
    _settle(conn, usage_id, model.cost(reply.input_tokens, reply.output_tokens))
    if reply.stop_reason != "end_turn":  # it was left halfway or the model refused
        raise _read_failed()
    result = check_label(_parse(reply.text))
    if result is None:
        raise ApiError(422, "unreadable", UNREADABLE_TEXT)
    return result


def _call(conn: psycopg.Connection, usage_id: int, reader: LabelReader, jpeg_b64: str) -> ModelReply:
    """The model's reply. If it fails, the reservation is released only when it is known nothing was charged."""
    try:
        return reader.read(jpeg_b64)
    except ProviderError as error:
        kind = error.kind
    except Exception as error:
        kind = "uncertain"
        log.error("Reading the label failed: %s", type(error).__name__)
    # outside the `except`: this way the response does not carry the original error
    if kind != "uncertain":
        usage.release(conn, usage_id)
    if kind == "month_cap":
        raise ApiError(429, "month_cap", usage.MONTH_CAP_TEXT)
    if kind == "unavailable":
        raise unavailable()
    raise _read_failed()


def _settle(conn: psycopg.Connection, usage_id: int, cost_micro: int) -> None:
    """Records the real cost. If it fails, the reading is already paid for: carry on with the reservation counted."""
    try:
        usage.settle(conn, usage_id, cost_micro)
    except Exception as error:
        log.error("Could not settle the AI spend: %s", type(error).__name__)


def _parse(text: str) -> LabelReading:
    try:
        return LabelReading.model_validate_json(text)
    except ValidationError as error:
        kind = type(error).__name__
    log.error("The model's reply does not have the expected shape: %s", kind)
    raise _read_failed()
