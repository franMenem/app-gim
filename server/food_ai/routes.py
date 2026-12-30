"""La ruta que lee la tabla nutricional de una foto. Solo la cuenta dueña: cada lectura cuesta plata."""

from datetime import UTC, datetime

import psycopg
from fastapi import APIRouter, Depends
from pydantic import BaseModel

from server import auth
from server.accounts.store import Account
from server.db import request_db
from server.food_ai import service
from server.food_ai.client import LabelReader, get_reader
from server.food_ai.models import LabelResult
from server.food_ai.photo import decode_photo

router = APIRouter()


class LabelRequest(BaseModel):
    image: str  # un JPEG en base64


@router.post("/api/food-ai/label")
def label(
    body: LabelRequest,
    account: Account = Depends(auth.require_owner),
    reader: LabelReader | None = Depends(get_reader),
    conn: psycopg.Connection = Depends(request_db),  # la misma que usó el control de acceso
) -> LabelResult:
    photo = decode_photo(body.image)
    if reader is None:
        raise service.unavailable()
    return service.read_label(conn, account.id, reader, photo, datetime.now(UTC))
