"""Lee la etiqueta con la API de Anthropic.

El SDK se importa recién al usarlo: el servidor arranca sin cargarlo. De un error sale solo su clase, porque el
detalle del proveedor puede repetir lo que se mandó.
"""

import logging
from typing import TYPE_CHECKING

from server.food_ai.client import ModelReply, ProviderError
from server.food_ai.config import MODEL, TIMEOUT_SECONDS, ModelConfig, request_params

if TYPE_CHECKING:
    import httpx2

# un 400 solo dice qué pasó en su mensaje
MONTH_CAP_STARTS = (
    "You have reached your specified workspace API usage limits",
    "You have reached your specified API usage limits",
)
NO_CREDIT_START = "Your credit balance is too low"
# el tope de gasto de la cuenta llega como un 429, igual que ir demasiado rápido: los separa este código
SPEND_LIMIT_CODE = "enforced_spend_limit_reached"
UNAVAILABLE_STATUSES = {401, 402, 403, 404}  # la clave, la plata o el modelo: reintentar no sirve


class AnthropicReader:
    """Cumple `LabelReader`."""

    def __init__(self, api_key: str, model: ModelConfig = MODEL, http_client: "httpx2.Client | None" = None):
        import anthropic

        # con `ANTHROPIC_LOG=debug` el SDK registraría el pedido entero, con la foto
        logging.getLogger("anthropic").setLevel(logging.WARNING)
        self.model = model
        # sin reintentos: cada intento puede cobrarse y se reservó el costo de uno solo
        self._client = anthropic.Anthropic(
            api_key=api_key, max_retries=0, timeout=TIMEOUT_SECONDS, http_client=http_client
        )

    def read(self, jpeg_b64: str) -> ModelReply:
        import anthropic

        try:
            message = self._client.messages.create(**request_params(self.model, jpeg_b64))
        except anthropic.APIStatusError as error:
            kind = _status_kind(error.status_code, error.body)
        except (anthropic.APIError, ValueError):  # corte, demora o respuesta ilegible
            kind = "uncertain"
        else:
            text = "".join(block.text for block in message.content if block.type == "text")
            usage = message.usage
            return ModelReply(message.stop_reason, text, usage.input_tokens, usage.output_tokens)
        raise ProviderError(kind)  # fuera del `except`: no arrastra el error original


def _status_kind(status: int, body: object) -> str:
    """La clase de un error con estado HTTP: la API contestó, así que no se cobró."""
    if status in UNAVAILABLE_STATUSES:
        return "unavailable"
    if status == 400:
        message = _message(body)
        if message.startswith(MONTH_CAP_STARTS):
            return "month_cap"
        if message.startswith(NO_CREDIT_START):
            return "unavailable"
    if status == 429 and _error_code(body) == SPEND_LIMIT_CODE:
        return "month_cap"
    return "failed"


def _message(body: object) -> str:
    """El `error.message` del cuerpo, o vacío si no vino con esa forma."""
    error = body.get("error") if isinstance(body, dict) else None
    message = error.get("message") if isinstance(error, dict) else None
    return message if isinstance(message, str) else ""


def _error_code(body: object) -> object:
    """El `error.details.error_code` del cuerpo, o `None` si no vino con esa forma."""
    error = body.get("error") if isinstance(body, dict) else None
    details = error.get("details") if isinstance(error, dict) else None
    return details.get("error_code") if isinstance(details, dict) else None
