"""Fixtures compartidas. Las pruebas nunca usan secretos reales ni un Postgres del usuario."""

import pytest

# Valores de prueba: nada de esto sirve fuera de las pruebas.
ACCESS_CODE = "ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2"
COOKIE_SECRET = "secreto-de-prueba-para-firmar"
ENV = {
    "DATABASE_URL": "postgresql://nadie@localhost:1/ninguna",
    "APP_ACCESS_CODE": ACCESS_CODE,
    "COOKIE_SECRET": COOKIE_SECRET,
    "COOKIE_SECURE": "0",
}


@pytest.fixture
def env(monkeypatch):
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    return monkeypatch


@pytest.fixture
def client(env):
    from fastapi.testclient import TestClient

    from server.app import app

    with TestClient(app) as test_client:
        yield test_client
