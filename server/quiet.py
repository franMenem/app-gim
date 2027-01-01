"""What an uncaught error leaves in the logs: one line, with nothing of the error's own text.

Starlette answers 500 and then raises the error again, so the platform logs get its message, and a database message
repeats the row that failed ("Failing row contains (...)"). This middleware catches it first and does not raise it.
"""

import logging
import traceback
from pathlib import Path

import psycopg
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

log = logging.getLogger(__name__)
SERVER = Path(__file__).parent


class QuietErrors:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def track(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, track)
            return
        except Exception as error:
            try:
                line = _describe(scope, error)
            except Exception:
                line = "uncaught error; it could not be described"
        # Outside the `except`: if logging or answering fails, that new error does not drag the original one along.
        log.error("%s", line)
        if not started:
            body = {"code": "server_error", "message": "Algo falló en el servidor. Probá de nuevo."}
            await JSONResponse(body, status_code=500)(scope, receive, send)


def _describe(scope: Scope, error: Exception) -> str:
    """Only names from the code and the database schema. Never the message, the detail, the path or the chain."""
    # the route's template: the path carries identifiers
    parts = [scope["method"], getattr(scope.get("route"), "path", "unmatched"), type(error).__name__]
    if isinstance(error, psycopg.Error):
        diag = error.diag
        parts += [
            f"sqlstate={error.sqlstate or '-'}",
            f"table={diag.table_name or '-'}",
            f"column={diag.column_name or '-'}",
            f"constraint={diag.constraint_name or '-'}",
        ]
    # `walk_tb` does not read source lines nor local variables
    for frame, number in traceback.walk_tb(error.__traceback__):
        path = Path(frame.f_code.co_filename)
        if path.is_relative_to(SERVER) and path != Path(__file__):
            parts.append(f"{path.relative_to(SERVER.parent)}:{number}:{frame.f_code.co_name}")
    return " ".join(parts)
