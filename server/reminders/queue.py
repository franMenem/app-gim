"""La puerta a Vercel Queues. Quién despierta al servidor se cambia acá y en ningún otro lado."""

from datetime import datetime, timedelta
from math import ceil

from server.sync.models import format_stamp

TOPIC = "avisos"
KEEP_AFTER = timedelta(hours=3)  # cuánto se guarda el mensaje pasada su hora


def publish(owner_id: str, at: datetime, now: datetime, *, timeout: float) -> None:
    """Pide que a las `at` se manden los avisos de la cuenta. Lanza si la cola no lo recibió."""
    # se importa recién acá: la sincronización no paga el arranque cuando no hay nada que encolar
    from vercel.queue import DuplicateIdempotencyKeyError
    from vercel.queue.sync import QueueClient

    delay = max(0, ceil((at - now).total_seconds()))
    key = f"{owner_id}:{format_stamp(at)}"
    if not delay:
        # Una hora que ya pasó (cambió la zona) puede tener su mensaje ya atendido: con la misma clave se perdería.
        key += f":{format_stamp(now)}"
    # El token lo resuelve la librería. En las rutas comunes llega en los encabezados del pedido: falta pasárselo.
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
        pass  # el mensaje de esa cuenta y esa hora ya está en la cola
