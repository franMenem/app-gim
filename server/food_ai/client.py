"""Lo que el servidor le pide a quien lee etiquetas, sea cual sea el proveedor."""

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
    """Falló la llamada. Solo dice de qué clase fue: el detalle del proveedor puede repetir lo que se mandó.

    Con `uncertain` no se sabe si se cobró.
    """

    def __init__(self, kind: Literal["month_cap", "unavailable", "failed", "uncertain"]):
        super().__init__(kind)
        self.kind = kind


class LabelReader(Protocol):
    model: ModelConfig

    def read(self, jpeg_b64: str) -> ModelReply: ...


def get_reader() -> LabelReader | None:
    """Sin clave no hay lector: la ruta contesta que no está disponible."""
    api_key = os.environ.get("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        return None
    from server.food_ai.anthropic_reader import AnthropicReader  # acá: ese módulo importa este

    return AnthropicReader(api_key)
