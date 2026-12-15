# PixelForge development

- Preserve the synchronous baseline. Treat concurrency, resource limits, encoder
  defaults, time boundaries and fixture changes as research-visible changes.
  Document them and keep optimized variants separate.
- Keep HTTP parsing, logging and response headers in `backend/main.py`. Keep
  Pillow transforms independent of FastAPI in `backend/processing.py`.
- Use the same `/api` contract from Vite and Nginx. Keep transformation on the
  server; the UI may preview files and unpack the returned ZIP. Revoke object
  URLs when discarding files or results.
- Keep multipart and decoded dimensions bounded. Never log image contents,
  retain uploads, or commit `.env`, credentials, outputs or local environments.
- Use npm with `package-lock.json` and Python requirements files. Follow the
  checks in README before handing off. Exercise browser uploads, error states,
  comparison and downloads after UI changes. Update API examples and Pytest
  coverage when changing endpoints.
- Keep the checked-in synthetic fixtures stable. Do not run load tests against
  remote infrastructure, push or deploy without explicit authorization.
