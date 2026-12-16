# SignalDesk AI — Progress Tracker

## Current Phase
- **Phase 7: Production Setup** — Completed (All 7 Phases Complete)

## Phase Status
- [x] Phase 1: Foundation
- [x] Phase 2: Page Collection
- [x] Phase 3: Change Detection and Jobs
- [x] Phase 4: AI Analysis and Evidence Check
- [x] Phase 5: Dashboard and Review Queue
- [x] Phase 6: Reports and Research Chat
- [x] Phase 7: Production Setup

## Phase 7 Summary
- Added `boto3` and `prometheus-client` to `backend/requirements.txt` and installed into `backend/.venv`.
- Added read-replica routing (`get_read_db` with automatic primary fallback in `backend/app/db/session.py`), Redis JSON cache with direct database fallback (`backend/app/services/cache.py`), S3-compatible object storage + gzip snapshot archival (`backend/app/services/object_storage.py`), and Prometheus `/metrics` (`backend/app/core/metrics.py`).
- Created `backend/Dockerfile` and `frontend/Dockerfile`.
- Created production infrastructure in `infra/`:
  - `infra/docker-compose.prod.yml` (Nginx TLS edge proxy, 2 stateless API instances, scalable Celery workers, 1 APScheduler, PgBouncer, PostgreSQL primary + streaming read replica, Redis, MinIO object storage, 2 Ollama instances, daily backup service, optional Prometheus + Grafana)
  - `infra/nginx/nginx.conf` & `infra/nginx/generate-self-signed-cert.sh`
  - `infra/pgbouncer/pgbouncer.ini` & `infra/postgres/init-primary.sh` / `init-replica.sh`
  - `infra/prometheus/prometheus.yml`, `infra/prometheus/alerts.yml`, `infra/grafana/provisioning/datasources/prometheus.yml`
  - `infra/scripts/backup.sh`, `infra/scripts/restore.sh`, and `infra/RUNBOOK.md` (with replica-promotion steps).
- Verified **54 passed** in backend pytest (including Redis-down DB fallback, S3 snapshot archival & stateless PDF download, YAML/bash validation, and backup/restore roundtrip), **3 passed** in frontend Vitest, and clean `vite build`.

## Post-Phase Hardening (architecture audit fixes)
- AI tier: per-model circuit breakers (registry keyed by purpose/URL/model, env-configured thresholds), invalid-JSON now falls through to the secondary model before "unanalyzed", Redis-backed global Ollama concurrency slots with asyncio fallback, Ollama latency/breaker Prometheus metrics.
- Jobs: DLQ replay endpoint + dashboard requeue UI, Redis single-instance scheduler lock, weekly Celery-beat snapshot archival to object storage.
- Security: SSRF validation at tracked-page creation (unresolvable hosts deferred to collection-time checks), robots.txt fail-closed, immutable `review_events` audit history (model + migration 0004 + events endpoint), JWT refresh endpoint.
- Infra: Playwright Chromium installed in backend image, migration entrypoint (api-1 only), PgBouncer ini mounted + 6432 healthcheck, Ollama auto-pull + healthchecks, nginx API/auth rate limits + CSP/Referrer/Permissions headers, Alertmanager + Grafana dashboard provisioning, Redis AOF + optional password, offsite backup upload in `backup.sh`, replica-promotion script, CI now runs frontend tests/build + Docker image builds.
- Verified: 54 backend pytest + 4 frontend Vitest passing, `vite build` clean, prod compose renders/validates (live container run still pending a Docker host).

## Advanced Features (post-hardening)
- Screenshot diffing: Playwright full-page screenshots stored per snapshot with 8×8 average-hash; visual-only changes (Hamming > 10/64, text unchanged) create review findings; `GET /api/snapshots/{id}/screenshot` (header or `?token=`), `screenshot_url` in change/insight/review responses, screenshot shown in Review Queue.
- Price extraction: monetary amounts extracted per snapshot (`price_observations`, migration 0006) with tier labels; `GET /api/competitors/{id}/price-history`; dashboard Price History chart.
- Alert digest: per-user webhook + enable flag (migration 0007), weekly Celery digest of high-importance findings via webhook/SMTP (env-configured), preview/send-now/preferences endpoints, dashboard digest card.
- Verified: 59 backend pytest (incl. 5 new advanced-feature tests) + 4 frontend Vitest passing, migrations 0005–0007 chain clean single head. Docker/prod-stack live run intentionally skipped per user instruction.

## Startup Intelligence Platform adaptation (frontend-first)
- Sidebar rebuilt to spec groups (MAIN/WORKSPACE/PREFERENCES/SUPPORT) with all 13 items working, desktop collapse/expand, mobile slide-out drawer, notifications dropdown (pending reviews + agent drafts).
- New pages: AI Research Agent (10-step workflow, stop/retry, prefilled from Startup Profile), Customer Insights (paste/CSV feedback → themes, sentiment, feature requests, personas, evidence examples), Opportunity Discovery (suggestions from approved findings + customer themes, save/investigate/reject with evidence + uncertainty), Saved Research (search, notes, remove), My Startup Profile, Settings (account, password validation, AI provider/model info, notification prefs, baseline minutes, JSON export, delete local data), Help & Support (guides + FAQ).
- Dashboard stats now follow the spec (Research Projects, Competitors Analyzed, Customer Problems, Opportunities Found, Time Saved, Pending Human Reviews) — all from API counts or measured local records; time-saved uses measured AI+review seconds vs configurable estimated baseline, reported separately.
- Human Review Center: reject now requires a reason (sent as notes), plus Request More Research / Mark for Verification actions (persisted), confidence + limitations display when present.
- Frontend-first: new modules try future backend endpoints and fall back to local generators/storage (researchStore.js), so the full flow works before the extra backend endpoints are added. Existing stack retained (React JS, tab routing, free self-hosted Ollama models) rather than a TS/Router/Groq rewrite.
- Verified: 7 frontend Vitest passing, `vite build` clean. Backend unchanged this round (59 pytest still passing from previous commit).

## Temporal + RabbitMQ integration (optional, documented)
- Temporal (feature-flagged, off by default) orchestrates only the long-running Research Agent workflow (10 steps, durable human-review wait with approve/reject/edit/request-more/verify signals, stop/retry via cancel). Activities reuse existing services; Celery+Redis still run all competitor scans/scheduler/digest.
- API: `POST/GET /api/research/workflows…` (503 when disabled, owner-scoped by workflow-id prefix); worker entrypoint `python -m app.workflows.worker`; compose adds `temporal` profile (temporal-postgres + auto-setup server + temporal-worker).
- RabbitMQ is an optional Celery broker (`messaging` profile; set `CELERY_BROKER_URL=amqp://…`): Redis stays as cache/locks/DLQ mirror and default broker.
- Docs: `docs/temporal-rabbitmq-integration.md` (design, config, failure modes, rollback) + RUNBOOK §5. Tests: `tests/test_temporal_integration.py` (7 tests). Live Temporal/RabbitMQ round-trip not run locally (profile-gated).

## Environment Note
- `docker` is not installed on this host, so container startup (`docker-compose.prod.yml`) was validated via YAML schema/service checks rather than live Docker container execution on this machine; backup/restore roundtrip, Redis fallback, S3 archival, and `/metrics` were executed and verified locally.
