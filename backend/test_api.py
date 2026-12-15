import json
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from main import app
from PIL import Image

client = TestClient(app)
sample = (Path(__file__).parents[1] / "fixtures/sample-1024.jpg").read_bytes()


def png(size=(100, 50)):
    out = BytesIO()
    Image.new("RGBA", size).save(out, "PNG")
    return out.getvalue()


def post(path, data=sample, **fields):
    return client.post("/api/" + path, files={"file": ("image.jpg", data)}, data=fields)


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_batch_aborts_on_invalid_file():
    files = [("files", ("ok.png", png())), ("files", ("bad.png", b"invalid"))]
    result = client.post("/api/batch", files=files)
    assert result.status_code == 415
    assert "Image 2" in result.json()["error"]["message"]


def test_batch_count_limit():
    files = [("files", ("test.png", png()))] * 11
    result = client.post("/api/batch", files=files)
    assert result.status_code == 400
    assert result.json()["error"]["message"]


def test_png_quality():
    with Image.open(BytesIO(sample)) as source:
        stream = BytesIO()
        source.resize((100, 100)).save(stream, "PNG")
    result = post("compress", stream.getvalue(), quality=25)
    image = Image.open(BytesIO(result.content))
    assert image.format == "PNG"
    assert len(image.getcolors()) <= 64


def test_compress():
    result = post("compress", quality=40)
    assert len(result.content) < len(post("compress", quality=95).content)
    assert Image.open(BytesIO(result.content)).format == "JPEG"
    assert int(result.headers["x-input-bytes"]) == len(sample)
    assert int(result.headers["x-output-bytes"]) == len(result.content)
    assert (
        float(result.headers["x-request-ms"])
        >= float(result.headers["x-processing-ms"])
        > 0
    )


@pytest.mark.parametrize("fmt", ["jpeg", "png", "webp"])
def test_convert(fmt):
    img = Image.open(BytesIO(post("convert", png(), format=fmt).content))
    assert img.format == fmt.upper()
    pixel = img.getpixel((0, 0))
    if fmt == "jpeg":
        assert pixel == (255, 255, 255)
    else:
        assert pixel[3] == 0


@pytest.mark.parametrize("keep,size", [(True, (60, 30)), (False, (60, 60))])
def test_resize(keep, size):
    result = post("resize", png(), width=60, height=60, preserve_aspect=keep)
    assert Image.open(BytesIO(result.content)).size == size


def test_batch():
    files = [("files", ("same", data)) for data in (sample, png())]
    result = client.post(
        "/api/batch", files=files, data={"operation": "resize", "width": 50}
    )
    meta = json.loads(result.headers["x-images"])
    with ZipFile(BytesIO(result.content)) as archive:
        assert archive.namelist() == ["pixel-1.jpg", "pixel-2.png"]
        for item in meta:
            data = archive.read(item["name"])
            assert len(data) == item["output"]
            assert Image.open(BytesIO(data)).width == 50


@pytest.mark.parametrize(
    "path,data,fields,status",
    [
        ("compress", b"not jpeg", {}, 415),
        ("compress", sample, {"quality": 101}, 422),
        ("convert", sample, {"format": "gif"}, 422),
        ("resize", sample, {"width": 5000}, 413),
        ("resize", sample, {"width": 50, "preserve_aspect": False}, 422),
        ("compress", png((6001, 2)), {}, 413),
        ("compress", bytes(10 * 1024**2 + 1), {}, 413),
    ],
)
def test_errors(path, data, fields, status):
    result = post(path, data, **fields)
    assert result.status_code == status
    assert result.json()["error"]["message"]
