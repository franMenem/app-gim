"""What `api/cola.py` does with each queue message. Nothing here writes its contents to the logs."""

import logging
from contextlib import contextmanager
from typing import Any

from anyio import to_thread
from vercel.queue import RetryAfter, sanitize_name, subscribe

from server.db import request_db
from server.reminders import queue, service
from server.sync.models import parse_stamp

# The group Vercel gives the function, by its path. With another one, the library rejects every message.
CONSUMER_GROUP = sanitize_name("api/cola.py")
MAX_DELAY = 3600  # the longest redelivery delay the queue allows
AFTER_FAILURE = 60

log = logging.getLogger(__name__)


@subscribe(topic=queue.TOPIC, consumer_group=CONSUMER_GROUP)
async def handle(message: Any) -> None:
    try:
        # in another thread: it can take 50 seconds, and the loop has to stay free
        delay = await to_thread.run_sync(_process, message)
    except Exception as error:
        log.error("Falló un mensaje de la cola: %s", type(error).__name__)
        raise RetryAfter(AFTER_FAILURE) from None  # without this it waits for the lease to expire
    if delay is not None:
        raise RetryAfter(min(delay, MAX_DELAY))


def _process(message: Any) -> int | None:
    """`None` if the message is handled, or in how many seconds it has to be delivered again."""
    if isinstance(message, dict) and "scheduleId" in message:  # the run every 6 hours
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
