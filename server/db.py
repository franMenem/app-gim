"""Conexión a Postgres: una por pedido."""

import os
from collections.abc import Iterator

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


def request_db() -> Iterator[psycopg.Connection]:
    """Dependencia: la conexión del pedido, compartida entre el control de acceso y la ruta.

    Con `autocommit`, cada `transaction()` confirma al salir. Sin él, la primera consulta abriría una transacción
    que recién se confirma al cerrar, después de haber contestado "guardado".
    """
    with connect() as conn:
        conn.autocommit = True
        yield conn
