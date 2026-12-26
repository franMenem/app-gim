"""Conexión a Postgres: una por pedido."""

import os

import psycopg


def connect(url: str | None = None) -> psycopg.Connection:
    try:
        return psycopg.connect(
            url or os.environ["DATABASE_URL"],
            prepare_threshold=None,  # el pooler de Neon trabaja por transacción
            connect_timeout=10,
        )
    except psycopg.ProgrammingError:
        # el mensaje original puede repetir partes de la dirección, con su clave
        raise RuntimeError("La dirección de la base está mal escrita") from None
