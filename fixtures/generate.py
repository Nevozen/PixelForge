from pathlib import Path
from random import Random

from PIL import Image

root = Path(__file__).resolve().parent
for size, ext in [(256, "png"), (1024, "jpg"), (2048, "webp")]:
    data = Random(42).randbytes(size**2)
    noise = Image.frombytes("L", (size, size), data)
    ramp = Image.linear_gradient("L").resize(noise.size)
    pic = Image.merge("RGB", (ramp, ramp.transpose(Image.Transpose.ROTATE_90), noise))
    pic.save(root / f"sample-{size}.{ext}", quality=90)
