"""What the server asks of whatever reads labels, whoever the provider is."""

import os
from dataclasses import dataclass
from typing import Literal, Protocol

from server.food_ai.config import ModelConfig


@dataclass(frozen=True)
class ModelReply:
    stop_reason: str | None
    text: str
    input_tokens: int
    output_tokens: int


class ProviderError(Exception):
    """The call failed. It only says what kind it was: the provider's detail can repeat what was sent.

    With `uncertain` it is not known whether it was charged.
    """

    def __init__(self, kind: Literal["month_cap", "unavailable", "failed", "uncertain"]):
        super().__init__(kind)
        self.kind = kind


class LabelReader(Protocol):
    model: ModelConfig

    def read(self, jpeg_b64: str) -> ModelReply: ...


def get_reader() -> LabelReader | None:
    """Without a key there is no reader: the route answers that it is unavailable."""
    api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        return None
    from server.food_ai.anthropic_reader import AnthropicReader  # here: that module imports this one

    return AnthropicReader(api_key)
