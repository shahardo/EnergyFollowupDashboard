# One image for the whole app: the React dashboard (built with Node) served by the Python API (FastAPI),
# which also runs the OSeMOSYS solves in child processes. Built with `docker build .` (CI) or by Cloud Build
# (`gcloud run deploy --source .`, .github/workflows/deploy-cloud-run.yml). Listens on $PORT (Cloud Run sets it;
# default 7860).

# ── 1. the dashboard ──────────────────────────────────────────────────────────
# node:22-slim (a Dockerfile comment must be on its own line)
FROM node:22-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
# build-version.txt is written by the Cloud Run deploy (the glob lets a plain `docker build` go without it)
COPY index.html vite.config.ts tsconfig.json postcss.config.cjs build-version.tx[t] ./
COPY scripts/version.mjs scripts/version.d.mts ./scripts/
COPY src ./src
# the type check reads the JSON Schema export that the schema test compares against
COPY backend/tests/zod-schema.json ./backend/tests/zod-schema.json
RUN npm run build

# ── 2. the API ────────────────────────────────────────────────────────────────
# python:3.12-slim
FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONPATH=/home/user/app/backend \
    STATE_DIR=/tmp/state \
    MAX_ACTIVE_RUNS=1 \
    PORT=7860
# an unprivileged user
RUN useradd -m -u 1000 user
WORKDIR /home/user/app
# dependencies first (cached while only the code changes); backend/constraints.txt pins every package exactly
# (regenerate it as its header says), so two builds of the same commit install the same versions
COPY backend/pyproject.toml backend/constraints.txt backend/
RUN python -c "import tomllib; d = tomllib.load(open('backend/pyproject.toml', 'rb')); print('\n'.join(d['project']['dependencies']))" > /tmp/requirements.txt \
    && pip install -c backend/constraints.txt -r /tmp/requirements.txt
COPY backend/energy_model backend/energy_model
COPY backend/api backend/api
COPY src/data src/data
COPY --from=web /app/dist dist
USER user
EXPOSE 7860
# for local `docker run` / compose: Cloud Run ignores HEALTHCHECK (it probes the port itself)
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s CMD python -c "import os, urllib.request; urllib.request.urlopen('http://localhost:' + os.environ['PORT'] + '/api/health')"
# shell form, so $PORT is expanded; exec hands SIGTERM to uvicorn (the state is pushed to the mirror on shutdown)
CMD exec python -m uvicorn api.main:app --host 0.0.0.0 --port "$PORT" --app-dir backend
