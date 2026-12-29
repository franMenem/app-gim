"""Entrada de Vercel para la cola de avisos. La llama solo la cola: no puede haber otra ruta."""

from fastapi import FastAPI, Request
from vercel.queue import accept_and_handle

from server.reminders import worker  # noqa: F401  (al importarlo queda anotado como quien atiende)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.post("/{path:path}")
async def callback(request: Request):
    await accept_and_handle(await request.body(), request.headers)
    return {"ok": True}
