import asyncio
import json
import logging
from datetime import UTC, datetime
from time import perf_counter

from fastapi import FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from processing import MIB, Options, Problem, process
from pydantic import ValidationError
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException

app = FastAPI(title="PixelForge", docs_url=None, redoc_url=None, openapi_url=None)
slots = asyncio.Semaphore(1)


def error(status, message):
    return JSONResponse({"error": {"status": status, "message": message}}, status)


@app.middleware("http")
async def metrics(request: Request, call_next):
    start = perf_counter()
    stats = request.state.stats = {
        "input_bytes": 0,
        "output_bytes": 0,
        "processing_ms": 0,
        "images": [],
    }
    try:
        if request.method == "POST":
            length = request.headers.get("content-length", "")
            if not length.isdecimal() or "transfer-encoding" in request.headers:
                raise Problem(411, "Send a multipart request with Content-Length.")
            if int(length) > 31 * MIB:
                raise Problem(413, "Request exceeds 31 MB.")
        response = await call_next(request)
    except Problem as exc:
        stats["error"] = str(exc)
        response = error(exc.status, str(exc))
    except Exception as exc:
        stats["error"] = type(exc).__name__
        logging.getLogger(__name__).exception("Request failed")
        response = error(500, "Processing failed. Try a smaller image.")
    ms = round((perf_counter() - start) * 1000, 3)
    response.headers["X-Request-Ms"] = str(ms)
    response.headers["Cache-Control"] = "no-store"
    print(
        json.dumps(
            dict(
                timestamp=datetime.now(UTC).isoformat(),
                path=request.url.path,
                method=request.method,
                status=response.status_code,
                request_ms=ms,
                **stats,
            )
        ),
        flush=True,
    )
    return response


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    request.state.stats["error"] = str(exc.detail)
    return error(exc.status_code, str(exc.detail))


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.post("/api/compress")
@app.post("/api/convert")
@app.post("/api/resize")
@app.post("/api/batch")
async def run(request: Request):
    route = request.scope["route"].path.split("/")[-1]
    batch = route == "batch"
    key = "files" if batch else "file"
    stats = request.state.stats
    async with (
        slots,
        request.form(max_files=10, max_fields=8, max_part_size=1024) as form,
    ):
        files = form.getlist(key)
        if not files or not all(isinstance(f, UploadFile) for f in files):
            raise Problem(422, f"Upload images in the '{key}' field.")
        if not batch and len(files) != 1:
            raise Problem(422, "Use /api/batch for multiple images.")
        stats["input_bytes"] = sum(f.size for f in files)
        if stats["input_bytes"] > 30 * MIB or any(f.size > 10 * MIB for f in files):
            raise Problem(413, "Maximum 10 MB per image and 30 MB total.")
        fields = {k: v for k, v in form.items() if k != key}
        if not batch:
            fields["operation"] = route
        try:
            opts = Options.model_validate(fields)
        except ValidationError as exc:
            issue = exc.errors()[0]
            raise Problem(422, f"{issue['loc'][0]}: {issue['msg']}") from exc
        stats["operation"] = opts.operation
        data, mime, name = await run_in_threadpool(process, files, opts, batch, stats)
    return Response(
        data,
        media_type=mime,
        headers={
            "Content-Disposition": f'attachment; filename="{name}"',
            "X-Processing-Ms": str(stats["processing_ms"]),
            "X-Input-Bytes": str(stats["input_bytes"]),
            "X-Output-Bytes": str(stats["output_bytes"]),
            "X-Images": json.dumps(stats["images"], separators=(",", ":")),
        },
    )
