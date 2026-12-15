# PixelForge

Synchronous image processing baseline for EC2 performance experiments. React,
TypeScript, Tailwind and Vite provide the UI. Nginx serves the compiled app and
forwards `/api/` to FastAPI. Only Pillow on the server transforms pixels. No
database, queue, cache, account, external API or persistent upload volume.

## Start with Docker

Install Docker Engine with the Compose plugin, or Docker Desktop in Linux container
mode. From the repository root:

```sh
docker compose up -d --build
docker compose ps
curl -fsS http://localhost:8080/api/health
docker compose logs -f --no-log-prefix backend
```

Open http://localhost:8080. Use `docker compose stop` to stop both services.
Defaults work without `.env`. To customize, copy `.env.example` to `.env`
and rerun `docker compose up -d`. `PORT` defaults to 8080, `WORKERS` to 1
(positive integer), `API_MEMORY` to 512m for the entire API container.
The frontend limit is 96m. Increase available memory before increasing workers.

## Local development

Use Python 3.11 and Node 24. Run these commands from the root in separate
terminals. On Windows PowerShell activate with `.venv\Scripts\Activate.ps1`
instead of `source`, and use `curl.exe` for curl.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements-dev.txt
python -m uvicorn main:app --app-dir backend --reload --no-access-log
```

```sh
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. Vite proxies API calls to `127.0.0.1:8000`.
For checks, with the virtual environment active at the repository root:

```sh
python -m pytest backend -q
ruff check backend fixtures
ruff format --check backend fixtures
npm --prefix frontend run lint
npm --prefix frontend run build
docker compose config -q
docker compose build
```

## HTTP API

All POSTs use `multipart/form-data` with Content-Length. Let the HTTP client
set the boundary. A single operation takes `file` and returns image bytes with
Content-Disposition. Batch takes repeated `files` and returns an uncompressed
ZIP of numbered images in request order. One failure rejects the whole batch.

| Route | Parameters |
| --- | --- |
| GET `/api/health` | `{"status":"ok"}` |
| POST `/api/compress` | `quality` 1-100, default 80; retains input format |
| POST `/api/resize` | `width` and/or `height` in px, `preserve_aspect` default true; retains format |
| POST `/api/convert` | `format` required: `jpeg`, `png`, `webp` |
| POST `/api/batch` | `operation` = `compress` (default), `resize` or `convert`, plus its parameters applied to all images |

Aspect-preserving resizing fits within both given dimensions or derives the
missing side, including upscaling. Without it, both sides are required. JPEG
and WebP encoding also accept `quality` on resize/convert (default 80).
PNG compression below 100 uses palette quantization; 100 skips it. PNG resize
and conversion do not quantize. EXIF orientation is applied, metadata removed,
and transparency flattened onto white for JPEG. Re-encoding can increase size.

```sh
base=http://localhost:8080/api
mkdir -p outputs
curl -fsS "$base/health"
curl -fsS -D - -F file=@fixtures/sample-1024.jpg -F quality=65 \
  "$base/compress" -o outputs/small.jpg
curl -fsS -D - -F file=@fixtures/sample-2048.webp -F width=640 -F preserve_aspect=true \
  "$base/resize" -o outputs/resized.webp
curl -fsS -D - -F file=@fixtures/sample-256.png -F format=jpeg \
  "$base/convert" -o outputs/converted.jpg
curl -fsS -D - -F files=@fixtures/sample-256.png -F files=@fixtures/sample-1024.jpg \
  -F operation=convert -F format=webp "$base/batch" -o outputs/batch.zip
```

Static JPEG, PNG and WebP only, checked by decoding rather than trusting the
extension. Maximum 10 files, 10 MiB each, 30 MiB combined, 31 MiB request,
6000 px per side and 12 million pixels per image (input and output), 48 MiB
total encoded output. Application errors use
`{"error":{"status":415,"message":"Image 1: Invalid image. Use a valid JPEG, PNG or WebP file."}}`.
Expect 400 for malformed multipart or excess parts, 411 for missing length,
413 for size limits, 415 for invalid media and 422 for invalid options.
Proxy failures such as 502/504 may return HTML.

## Measurements

Use the same checked-in `fixtures/sample-{256.png,1024.jpg,2048.webp}` files
across runs. `python fixtures/generate.py` recreates the seeded synthetic inputs;
codec versions/platforms may change encoded bytes. Record `sha256sum fixtures/sample-*`
and reuse identical bytes. The UI samples are not the benchmark corpus.

- For k6 use binary `open()` in init and `http.file()` in a multipart POST;
  in JMeter use HTTP Request > Files Upload with parameter `file` or repeated
  `files`. Send form options as ordinary fields. No cookies or browser needed.
- Successful POST headers: `X-Request-Ms` measures application entry to response
  readiness (includes waiting, multipart parsing and ZIP assembly), not Nginx
  buffering or response transfer. `X-Processing-Ms` sums decode, transform and
  encode time. `X-Input-Bytes` and `X-Output-Bytes` sum image bytes, excluding
  multipart and ZIP overhead. `X-Images` is a JSON list of per-image metrics.
  Savings = `100 * (1 - output/input)`. Use client timing for end-to-end latency.
- Backend stdout emits JSON request records including UTC timestamp, method,
  path, HTTP status, operation, durations, byte counts, image details and errors.
  Early failures can have zero or partial measurements. Filter health probes
  and startup messages out of measurements. Requests rejected at Nginx alone
  appear in frontend logs. Export logs during long tests; Docker rotates them.
- Each Uvicorn process admits one processing request at a time. Pillow runs in
  a thread so health checks remain responsive. Requests wait inline, batch
  images run sequentially, and the response is returned only after completion.
  Multipart temporary files close on context exit; response bytes live in
  memory. Nginx may buffer to temporary disk. No persistent storage.
- Record instance type, CPU credits, software/image versions, worker count,
  memory limit, input mix, quality, concurrency and test duration. Run the
  client separately, track throughput, p50/p95/p99, failures, CPU and memory.
  Nginx has a 120s upstream read timeout. Saturation, memory exhaustion and
  timeouts are possible under stress; report failures, not just successful times.

## Ubuntu EC2

Use a fresh Ubuntu 24.04 LTS x86-64 instance with outbound HTTPS and DNS.
Allow space for build layers (e.g. 16 GiB disk) and start with 2 GiB RAM and
one worker. Restrict inbound TCP 22 to your administrator IP and TCP 8080 to
your browser/load generator in the EC2 security group. Do not open port 8000.
Only Nginx publishes a port. This configuration uses HTTP; use non-sensitive
fixtures on a restricted network or terminate TLS before public access.

**Transfer the tagged source.** On a workstation with the private repository
and SSH access, replace the placeholders. This avoids storing GitHub credentials
on EC2. Use a new directory on the instance for each release.

```sh
git archive --format=tar.gz -o baseline-v1.0.0.tar.gz baseline-v1.0.0
scp -i /path/to/key.pem baseline-v1.0.0.tar.gz ubuntu@INSTANCE_ADDRESS:~/
ssh -i /path/to/key.pem ubuntu@INSTANCE_ADDRESS
```

**Install Docker** on the Ubuntu instance using the
[official apt repository](https://docs.docker.com/engine/install/ubuntu/).
Skip installation if Docker Engine and the Compose v2+ plugin are already present.

```sh
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker compose version
```

**Build and verify** from the instance. Keep the example defaults for the
baseline. If changing `PORT`, update the security group and URLs accordingly.

```sh
mkdir ~/PixelForge-baseline && cd ~/PixelForge-baseline
tar -xzf ~/baseline-v1.0.0.tar.gz
cp .env.example .env
sudo docker compose config -q
sudo docker compose up -d --build --wait
sudo docker compose ps
sudo docker compose exec -T frontend nginx -t
curl -fsS http://localhost:8080/api/health
curl -fsS -D - -F file=@fixtures/sample-1024.jpg -F quality=80 \
  http://localhost:8080/api/compress -o /dev/null
```

Expect `{"status":"ok"}` and an HTTP 200 with processing headers. Visit
`http://INSTANCE_ADDRESS:8080` from an allowed client. For failures inspect
`sudo docker compose logs --tail=100` and `sudo docker stats --no-stream`.
Record the image IDs (`sudo docker compose images`) because base image tags and
transitive dependencies may change between builds. To stop the services run
`sudo docker compose stop`; stop the EC2 instance separately to avoid idle compute charges.

## UI samples

Bundled under the [Unsplash License](https://unsplash.com/license):
[lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e),
[dog](https://images.unsplash.com/photo-1552053831-71594a27632d),
[city](https://images.unsplash.com/photo-1519501025264-65ba15a82390),
[coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda).
