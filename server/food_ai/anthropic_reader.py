"""Reads the label with the Anthropic API.

The SDK is imported only when used: the server starts without loading it. From an error only its kind comes out,
because the provider's detail can repeat what was sent.
"""

import logging
from typing import TYPE_CHECKING

from server.food_ai.client import ModelReply, ProviderError
from server.food_ai.config import MODEL, TIMEOUT_SECONDS, ModelConfig, request_params

if TYPE_CHECKING:
    import httpx2

# a 400 only says what happened in its message
MONTH_CAP_STARTS = (
    "You have reached your specified workspace API usage limits",
    "You have reached your specified API usage limits",
)
NO_CREDIT_START = "Your credit balance is too low"
# the account's spend limit arrives as a 429, just like going too fast: this code tells them apart
SPEND_LIMIT_CODE = "enforced_spend_limit_reached"
UNAVAILABLE_STATUSES = {401, 402, 403, 404}  # the key, the money or the model: retrying does not help


class AnthropicReader:
    """Implements `LabelReader`."""

    def __init__(self, api_key: str, model: ModelConfig = MODEL, http_client: "httpx2.Client | None" = None):
        import anthropic

        # with `ANTHROPIC_LOG=debug` the SDK would log the whole request, photo included
        logging.getLogger("anthropic").setLevel(logging.WARNING)
        self.model = model
        # no retries: each attempt can be charged and the cost of only one was reserved
        self._client = anthropic.Anthropic(
            api_key=api_key, max_retries=0, timeout=TIMEOUT_SECONDS, http_client=http_client
        )

    def read(self, jpeg_b64: str) -> ModelReply:
        import anthropic

        try:
            message = self._client.messages.create(**request_params(self.model, jpeg_b64))
        except anthropic.APIStatusError as error:
            kind = _status_kind(error.status_code, error.body)
        except (anthropic.APIError, ValueError):  # dropped connection, timeout or unreadable response
            kind = "uncertain"
        else:
            text = "".join(block.text for block in message.content if block.type == "text")
            usage = message.usage
            return ModelReply(message.stop_reason, text, usage.input_tokens, usage.output_tokens)
        raise ProviderError(kind)  # outside the `except`: it does not carry the original error


def _status_kind(status: int, body: object) -> str:
    """The kind of an error with an HTTP status: the API answered, so nothing was charged."""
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
    """The body's `error.message`, or empty if it did not come in that shape."""
    error = body.get("error") if isinstance(body, dict) else None
    message = error.get("message") if isinstance(error, dict) else None
    return message if isinstance(message, str) else ""


def _error_code(body: object) -> object:
    """The body's `error.details.error_code`, or `None` if it did not come in that shape."""
    error = body.get("error") if isinstance(body, dict) else None
    details = error.get("details") if isinstance(error, dict) else None
    return details.get("error_code") if isinstance(details, dict) else None
