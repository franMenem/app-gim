"""Lo que no puede llegar a los registros.

Un error sin atrapar deja en los registros de la plataforma el detalle entero, y el de la base repite la fila que falló
("Failing row contains (...)"). Si en el pedido viaja un análisis, se anotan solo el tipo y el código del error.
"""

import logging
from collections.abc import Callable
from typing import Any

from server.errors import ApiError
from server.sync.tables import TABLES

log = logging.getLogger(__name__)


def _carries_private(changes: list) -> bool:
    names = {name for name, table in TABLES.items() if table.owner_only}
    return any(isinstance(change, dict) and str(change.get("table")) in names for change in changes)


def run_quietly(changes: list, run: Callable[[], Any]) -> Any:
    """Corre `run`; con datos privados en el pedido, lo que falle sale como el mismo 500 y sin nada del error."""
    if not _carries_private(changes):
        return run()
    try:
        return run()
    except ApiError:
        raise
    except Exception as error:
        kind, code = type(error).__name__, getattr(error, "sqlstate", None)
    # fuera del `except`: así la respuesta no arrastra el error original, con la fila adentro
    log.error("No se pudo guardar un análisis: %s %s", kind, code or "-")
    raise ApiError(500, "server_error", "Algo falló en el servidor. Probá de nuevo.")
