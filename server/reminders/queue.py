"""The gateway to Vercel Queues. What wakes the server up is changed here and nowhere else."""

from collections.abc import Mapping
from contextlib import AbstractContextManager
from datetime import datetime, timedelta
from math import ceil

from vercel.headers import HeadersContext

from server.sync.models import format_stamp

TOPIC = "avisos"
KEEP_AFTER = timedelta(hours=3)  # how long the message is kept past its time


def request_headers(headers: Mapping[str, str]) -> AbstractContextManager[None]:
    """While it lasts, the library takes the queue token from these headers; Vercel sends it on every request."""
    return HeadersContext(dict(headers)).use()


def publish(owner_id: str, at: datetime, now: datetime, *, timeout: float) -> None:
    """Asks for the account's reminders to be sent at `at`. Raises if the queue did not receive it."""
    # imported only here: sync does not pay the startup cost when there is nothing to queue
    from vercel.queue import DuplicateIdempotencyKeyError
    from vercel.queue.sync import QueueClient

    delay = max(0, ceil((at - now).total_seconds()))
    key = f"{owner_id}:{format_stamp(at)}"
    if not delay:
        # A time already past (the timezone changed) may have its message already handled: with the same key it would be
        # lost.
        key += f":{format_stamp(now)}"
    client = QueueClient(timeout=timeout)
    try:
        client.send(
            TOPIC,
            {"owner": owner_id, "at": format_stamp(at)},
            delay=delay,
            retention=max(60, ceil((at + KEEP_AFTER - now).total_seconds())),
            idempotency_key=key,
        )
    except DuplicateIdempotencyKeyError:
        pass  # the message for that account and that time is already in the queue
