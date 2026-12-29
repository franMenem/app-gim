"""Lo que hace `api/cola.py` con cada mensaje de la cola. Nada de acá escribe en el registro lo que trae."""

import logging
from contextlib import contextmanager
from typing import Any

from anyio import to_thread
from vercel.queue import RetryAfter, sanitize_name, subscribe

from server.db import request_db
from server.reminders import queue, service
from server.sync.models import parse_stamp

# El grupo que Vercel le pone a la función, por su ruta. Con otro, la librería rechaza todos los mensajes.
CONSUMER_GROUP = sanitize_name("api/cola.py")
MAX_DELAY = 3600  # lo más que admite la cola para volver a entregar
AFTER_FAILURE = 60

log = logging.getLogger(__name__)


@subscribe(topic=queue.TOPIC, consumer_group=CONSUMER_GROUP)
async def handle(message: Any) -> None:
    try:
        # en otro hilo: puede tardar 50 segundos, y el bucle tiene que seguir libre
        delay = await to_thread.run_sync(_process, message)
    except Exception as error:
        log.error("Falló un mensaje de la cola: %s", type(error).__name__)
        raise RetryAfter(AFTER_FAILURE) from None  # sin esto espera a que venza la reserva
    if delay is not None:
        raise RetryAfter(min(delay, MAX_DELAY))


def _process(message: Any) -> int | None:
    """`None` si el mensaje queda atendido, o en cuántos segundos hay que entregarlo de nuevo."""
    if isinstance(message, dict) and "scheduleId" in message:  # la corrida de cada 6 horas
        with contextmanager(request_db)() as conn:
            service.run_all(conn, service.utcnow())
        return None
    try:
        owner_id, at = message["owner"], parse_stamp(message["at"])
        if not isinstance(owner_id, str) or not owner_id or "\x00" in owner_id:
            raise ValueError
    except (KeyError, TypeError, ValueError):
        log.warning("Llegó un mensaje mal formado a la cola: se descarta")
        return None
    with contextmanager(request_db)() as conn:
        return service.deliver(conn, owner_id, at)
