"""The request to the model and what it costs. No SDK and no network."""

import json

import pytest

from server.food_ai.config import HAIKU, SCHEMA, SONNET, SYSTEM, request_params
from server.food_ai.models import Column, LabelReading

PHOTO = "ZmFrZSBwaG90bw=="


def objects(schema: dict):
    """All the objects in the schema, the outer one and the inner ones."""
    if schema.get("type") == "object":
        yield schema
        for child in schema["properties"].values():
            yield from objects(child)


def test_the_cost_rounds_up():
    assert HAIKU.cost(3200, 200) == 420
    assert HAIKU.cost(1, 0) == 1
    assert HAIKU.cost(0, 0) == 0
    assert SONNET.cost(3200, 500) == 11_400


@pytest.mark.parametrize("model", [HAIKU, SONNET])
def test_the_reservation_covers_the_worst_case(model):
    assert model.cost(4500, model.max_tokens) <= model.reserve_micro  # a 1600 x 1600 photo is 3,364 tokens


def test_request_with_haiku():
    params = request_params(HAIKU, PHOTO)
    assert list(params) == ["model", "max_tokens", "system", "messages", "output_config", "thinking"]
    assert (params["model"], params["max_tokens"], params["system"]) == ("claude-haiku-5-5", 1000, SYSTEM)
    assert params["thinking"] == {"type": "disabled"}
    assert params["output_config"] == {"format": {"type": "json_schema", "schema": SCHEMA}}
    assert params["messages"] == [
        {
            "role": "user",
            "content": [
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": PHOTO}},
                {"type": "text", "text": "Transcribí la tabla nutricional de esta foto."},
            ],
        }
    ]


def test_request_with_sonnet():
    params = request_params(SONNET, PHOTO)
    assert "thinking" not in params and "temperature" not in params
    assert params["output_config"]["effort"] == "low"
    assert (params["model"], params["max_tokens"]) == ("claude-sonnet-5-6", 4000)


def test_the_schema():
    for item in objects(SCHEMA):
        assert item["additionalProperties"] is False
        assert item["required"] == list(item["properties"])
    unions = [
        child for item in objects(SCHEMA) for child in item["properties"].values() if isinstance(child["type"], list)
    ]
    assert len(unions) == 14
    text = json.dumps(SCHEMA)
    assert "minimum" not in text and "maximum" not in text


def test_the_schema_and_the_model_have_the_same_fields():
    properties = SCHEMA["properties"]
    assert list(properties) == list(LabelReading.model_fields)
    for column in ("per_portion", "per_100"):
        assert list(properties[column]["properties"]) == list(Column.model_fields)
