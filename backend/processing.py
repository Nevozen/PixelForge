from contextlib import nullcontext
from io import BytesIO
from time import perf_counter
from typing import Literal
from zipfile import ZipFile

from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field

MIB = 1024**2
MAX_SIDE = 6000
MAX_PIXELS = 12_000_000
FORMATS = ("JPEG", "PNG", "WEBP")


class Problem(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


class Options(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: Literal["compress", "resize", "convert"] = "compress"
    quality: int = Field(80, ge=1, le=100)
    width: int | None = Field(None, ge=1, le=MAX_SIDE)
    height: int | None = Field(None, ge=1, le=MAX_SIDE)
    preserve_aspect: bool = True
    format: Literal["jpeg", "png", "webp"] | None = None


def check_size(w, h):
    if max(w, h) > MAX_SIDE or w * h > MAX_PIXELS:
        raise Problem(413, "Images must not exceed 6000 px per side or 12 megapixels.")


def target_size(size, opts):
    x, y = size
    w, h = opts.width, opts.height
    if opts.preserve_aspect:
        if not (w or h):
            raise Problem(422, "Provide a width or height.")
        scale = min(w / x if w else float("inf"), h / y if h else float("inf"))
        w, h = max(1, round(x * scale)), max(1, round(y * scale))
    elif not (w and h):
        raise Problem(422, "Provide both width and height.")
    check_size(w, h)
    return w, h


def transform(stream, opts):
    try:
        with Image.open(stream, formats=FORMATS) as source:
            check_size(*source.size)
            if getattr(source, "is_animated", False):
                raise Problem(415, "Animated images are not supported.")
            fmt = source.format
            if opts.operation == "convert":
                if not opts.format:
                    raise Problem(422, "Choose an output format.")
                fmt = opts.format.upper()
            image = ImageOps.exif_transpose(source)
            alpha = "A" in image.getbands() or "transparency" in image.info
            if alpha and fmt == "JPEG":
                rgba = image.convert("RGBA")
                image = Image.new("RGB", rgba.size, "white")
                image.paste(rgba, mask=rgba.getchannel("A"))
            elif image.mode not in ("RGB", "RGBA") or "transparency" in image.info:
                image = image.convert("RGBA" if alpha else "RGB")
            image.info.clear()
            if opts.operation == "resize":
                image = image.resize(
                    target_size(image.size, opts), Image.Resampling.LANCZOS
                )
            if fmt == "PNG" and opts.operation == "compress" and opts.quality < 100:
                image = image.quantize(colors=max(2, round(opts.quality * 2.56)))
            output = BytesIO()
            image.save(output, fmt, quality=opts.quality, compress_level=9)
            return output.getvalue(), fmt, image.size
    except Image.DecompressionBombError as exc:
        raise Problem(413, "Image dimensions exceed the limit.") from exc
    except (OSError, ValueError, SyntaxError, OverflowError) as exc:
        raise Problem(
            415, "Invalid image. Use a valid JPEG, PNG or WebP file."
        ) from exc


def process(files, opts, batch, stats):
    archive = BytesIO()
    with ZipFile(archive, "w") if batch else nullcontext() as bundle:
        for index, upload in enumerate(files, 1):
            start = perf_counter()
            try:
                data, fmt, (w, h) = transform(upload.file, opts)
            except Problem as exc:
                raise Problem(exc.status, f"Image {index}: {exc}") from exc
            finally:
                ms = round((perf_counter() - start) * 1000, 3)
                stats["processing_ms"] = round(stats["processing_ms"] + ms, 3)
            stats["output_bytes"] += len(data)
            if stats["output_bytes"] > 48 * MIB:
                raise Problem(
                    413, "Output exceeds 48 MB. Reduce dimensions or batch size."
                )
            ext = "jpg" if fmt == "JPEG" else fmt.lower()
            name = f"pixel-{index}.{ext}"
            stats["images"].append(
                {
                    "name": name,
                    "width": w,
                    "height": h,
                    "ms": ms,
                    "input": upload.size,
                    "output": len(data),
                }
            )
            if bundle is not None:
                bundle.writestr(name, data)
                del data
    if batch:
        return archive.getvalue(), "application/zip", "pixelforge.zip"
    return data, Image.MIME[fmt], name
