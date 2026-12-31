"""What must not reach the logs.

An uncaught error leaves the whole detail in the platform logs, and a database error's detail repeats the row that
failed ("Failing row contains (...)"). If a lab report travels in the request, only the error's type and code are
logged.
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
    """Runs `run`; with private data in the request, any failure comes out as the same 500, with nothing of the error.
    """
    if not _carries_private(changes):
        return run()
    try:
        return run()
    except ApiError:
        raise
    except Exception as error:
        kind, code = type(error).__name__, getattr(error, "sqlstate", None)
    # outside the `except`: that way the response does not drag along the original error, with the row inside
    log.error("No se pudo guardar un análisis: %s %s", kind, code or "-")
    raise ApiError(500, "server_error", "Algo falló en el servidor. Probá de nuevo.")
