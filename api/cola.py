"""Vercel entry point for the reminder queue. Only the queue calls it: there can be no other route."""

from fastapi import FastAPI, Request
from vercel.queue import accept_and_handle

from server.reminders import worker  # noqa: F401  (importing it registers it as the handler)

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.post("/{path:path}")
async def callback(request: Request):
    await accept_and_handle(await request.body(), request.headers)
    return {"ok": True}
