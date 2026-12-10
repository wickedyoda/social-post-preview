"""Social Post Preview - a compose box that shows the post before it exists.

The server does one job: take the text, apply each platform's published limit
and feed-cut rules, and hand the result back as JSON. It never fetches a link
and never calls a platform API, so there is nothing here to authenticate and
nothing that can leak a draft.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .limits import PLATFORMS, analyse

STATIC = Path(__file__).parent / "static"
MAX_TEXT = 100_000          # a post, not a manuscript
MAX_PLATFORMS = len(PLATFORMS)

app = FastAPI(
    title="Social Post Preview",
    description="Preview a post the way each platform would render it.",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)


class PreviewRequest(BaseModel):
    text: str = Field(default="", max_length=MAX_TEXT)
    platforms: list[str] | None = Field(default=None, max_length=MAX_PLATFORMS)


@app.get("/healthz")
def healthz() -> dict:
    return {"ok": True, "platforms": [p.key for p in PLATFORMS]}


@app.post("/api/preview")
def preview(body: PreviewRequest) -> dict:
    if body.platforms is not None:
        unknown = [key for key in body.platforms if key not in {p.key for p in PLATFORMS}]
        if unknown:
            raise HTTPException(status_code=422, detail=f"unknown platform: {', '.join(unknown)}")
    return analyse(body.text, body.platforms)


@app.get("/")
def index() -> FileResponse:
    return FileResponse(STATIC / "index.html")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
