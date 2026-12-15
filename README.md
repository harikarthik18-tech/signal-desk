# SignalDesk AI — Master Documentation

**SignalDesk AI** is a full-stack competitor-intelligence platform for founders. It monitors public competitor webpages on a weekly schedule or on-demand scan, extracts clean text, filters out noise (dates, timestamps, whitespace), analyzes meaningful diffs with Ollama LLMs, verifies every AI claim against exact stored quotes, enforces founder review before anything reaches a report, generates approved-only PDF briefs, and provides a source-cited Research Chat powered by PostgreSQL full-text search (with SQLite fallback).

---

## Table of Contents

1. [System Architecture & Core Flow](#1-system-architecture--core-flow)
2. [Directory Structure Overview](#2-directory-structure-overview)
3. [Backend File Reference (`backend/`)](#3-backend-file-reference-backend)
4. [Backend API Endpoints](#4-backend-api-endpoints)
5. [Frontend Page Structure & Use (`frontend/`)](#5-frontend-page-structure--use-frontend)
6. [Infrastructure & Operations (`infra/`)](#6-infrastructure--operations-infra)
7. [Independent Local Setup & Running](#7-independent-local-setup--running)
8. [Environment Variables](#8-environment-variables)
9. [Testing & Build](#9-testing--build)

---

## 1. System Architecture & Core Flow

```text
Weekly APScheduler / Manual "Scan Now"
  │
  ▼  (Redis distributed lock prevents duplicate concurrent scans)
Celery Worker (`app.workers.tasks.scan_page_task`)
  │
  ▼  (SSRF URL guard + robots.txt + domain rate limit + HTTPX / Playwright fallback)
Snapshot Extraction & Storage (`snapshots`)
  │
  ▼  (Hash comparison + noise-stripped unified diff)
Meaningful Change Detection (`changes`)
  │
  ▼  (Ollama primary -> secondary -> no-AI fallback + whitespace-normalized quote check)
AI Insight & Evidence Verification (`insights`) + Pending Review (`reviews`)
  │
  ├──► Review Queue UI (Founder Approves / Edits / Rejects; original AI text preserved)
  │       │
  │       ▼  (Approved & Edited findings only)
  │    PDF Report Generator (`reports` + ReportLab + optional S3/MinIO upload)
  │
  └──► Research Chat (PostgreSQL FTS / SQLite fallback over user-scoped data + citations)
```

**Core Guarantees:**
- **Strict multi-tenant isolation:** Every query and endpoint scopes data by `current_user.id`.
- **SSRF & scraping safety:** Blocks private, loopback, link-local, CGNAT, and cloud metadata IPs (including after redirects), respects `robots.txt`, and enforces per-domain crawl delays.
- **Prompt-injection defense:** Scraped webpage diffs and search excerpts are wrapped inside untrusted data tags (`<untrusted_scraped_diff>`, `<untrusted_source_context>`) with explicit system-prompt isolation.
- **Zero unapproved leakage:** Rejected and pending findings never appear in generated PDF reports.
- **Graceful degradation:** Redis-down direct DB fallback, replica-to-primary DB fallback, HTTPX-to-Playwright-to-last-snapshot fetch fallback, and primary-to-secondary-to-no-AI inference fallback.

---

## 2. Directory Structure Overview

```text
blackout/
├── frontend/                   # Independent React 18 + Vite 6 + Tailwind CSS v4 SPA
│   ├── src/
│   │   ├── api/                # Axios HTTP client, JWT interceptor, endpoint helpers
│   │   ├── components/         # Shared shell layout (sidebar/mobile drawer) & state views
│   │   ├── context/            # React AuthContext (JWT session lifecycle)
│   │   ├── pages/              # Application screens (Login, Dashboard, Competitors, Reviews, Reports, Chat)
│   │   ├── __tests__/          # Vitest + React Testing Library test suite
│   │   ├── App.jsx             # Root auth gate & tab router
│   │   ├── index.css           # Tailwind v4 entrypoint & base font styling
│   │   ├── main.jsx            # React DOM mount point
│   │   └── setupTests.js       # Testing Library setup
│   ├── .dockerignore
│   ├── .env.example            # Frontend env template (VITE_API_BASE_URL only; zero secrets)
│   ├── Dockerfile              # Multi-stage Node 22 build -> Nginx 1.27 static server
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── README.md
│   └── vite.config.js          # Dev server (:5173), /api & /health proxy, Vitest config
│
├── backend/                    # Independent FastAPI + SQLAlchemy + Alembic + Celery service
│   ├── alembic/                # Database migration environment & versioned schema scripts
│   ├── app/
│   │   ├── api/                # Auth dependencies (`deps.py`) & FastAPI route modules
│   │   ├── core/               # Pydantic settings, JSON logging, Prometheus metrics, JWT/bcrypt
│   │   ├── db/                 # Declarative Base, primary + read-replica engine/session routing
│   │   ├── models/             # SQLAlchemy 2.0 ORM models (9 tables)
│   │   ├── schemas/            # Pydantic v2 request/response schemas
│   │   ├── services/           # Scraper, extractor, diffing, AI, verifier, chat, PDF, S3, cache
│   │   ├── workers/            # Celery app, scan tasks, Redis/local scan locks, DLQ, APScheduler
│   │   └── main.py             # FastAPI app factory, CORS, request-ID & metrics middleware
│   ├── tests/                  # Pytest suite (55 tests covering all phases & resilience)
│   ├── .dockerignore
│   ├── .env.example            # Backend environment variable template
│   ├── alembic.ini
│   ├── Dockerfile              # Python 3.12 non-root API/worker image
│   ├── pytest.ini              # Pytest root & pythonpath config
│   ├── README.md
│   └── requirements.txt        # Pinned Python dependencies
│
├── infra/                      # Local & production deployment infrastructure
│   ├── grafana/                # Grafana Prometheus datasource provisioning
│   ├── nginx/                  # TLS edge reverse proxy (`nginx.conf`) & self-signed cert generator
│   ├── pgbouncer/              # PgBouncer transaction-pooling configuration
│   ├── postgres/               # Primary replication init & standby replica `pg_basebackup` scripts
│   ├── prometheus/             # Prometheus scrape targets & alerting rules
│   ├── scripts/                # Automated PostgreSQL/SQLite `backup.sh` & `restore.sh` with SHA-256
│   ├── docker-compose.yml      # Local development Postgres 16 + Redis 7
│   ├── docker-compose.prod.yml # Full HA production stack (Nginx, 2 APIs, Celery, Scheduler, DB, MinIO, Ollama)
│   └── RUNBOOK.md              # Production startup, failover verification, backups, replica promotion
│
├── .github/workflows/ci.yml    # GitHub Actions CI (backend DDL + pytest, frontend test + build)
├── .gitignore
├── dev.sh                      # Convenience script to run backend & frontend concurrently locally
├── PROGRESS.md                 # Phase 1–7 completion log
├── PROJECT.md                  # Original phase-by-phase specification
└── README.md                   # This master documentation
```

---

## 3. Backend File Reference (`backend/`)

### Application Entrypoint & Core (`backend/app/`)
| File | Purpose |
| --- | --- |
| `app/main.py` | FastAPI application factory (`create_app`), `CORSMiddleware`, HTTP request logging middleware (`X-Request-ID`, Prometheus counters/histograms), `/metrics` route, and router registration. |
| `app/core/config.py` | `Settings` (`pydantic-settings`) loading `backend/.env` for DB URLs, read replica, Redis, JWT, `CORS_ORIGINS` (`NoDecode` comma/JSON parsing), fetch limits, Celery/APScheduler, Ollama models/circuit breaker, S3/MinIO, and production JWT secret validation. |
| `app/core/logging.py` | `JsonFormatter` and `configure_logging()` emitting structured single-line JSON logs for app, Uvicorn, and SQLAlchemy. |
| `app/core/metrics.py` | Prometheus metrics (`signaldesk_http_requests_total`, `signaldesk_http_request_duration_seconds`, `signaldesk_cache_events_total`) and `metrics_response()`. |
| `app/core/security.py` | Password hashing/verification (`bcrypt`) and stateless JWT creation/decoding (`PyJWT`). |
| `app/db/base.py` | Shared SQLAlchemy `DeclarativeBase`. |
| `app/db/session.py` | `build_engine()`, primary `SessionLocal`/`get_db()`, and `ReadSessionLocal`/`get_read_db()` with automatic fallback to primary if the read replica fails `SELECT 1`. |
| `app/api/deps.py` | `get_current_user()` Bearer JWT dependency enforcing active user authentication. |

### Database Models (`backend/app/models/`) & Migrations (`backend/alembic/`)
| File | Purpose |
| --- | --- |
| `app/models/user.py` | `User` (`users`): email, `hashed_password`, `full_name`, `is_active`, timestamps. |
| `app/models/competitor.py` | `Competitor` (`competitors`): user-owned company profile (`name`, `domain`, `description`). |
| `app/models/tracked_page.py` | `TrackedPage` (`tracked_pages`): monitored URL (`url`, `page_type`, `is_active`, `last_status`, `last_warning`, `last_checked_at`, `last_content_hash`). |
| `app/models/snapshot.py` | `Snapshot` (`snapshots`): extracted `content_text`, SHA-256 `content_hash`, `fetch_method`, `http_status`, `storage_key` (S3 archive key), `fetched_at`. |
| `app/models/change.py` | `Change` (`changes`): `previous_snapshot_id`, `new_snapshot_id`, `diff_text`, `added_text`, `removed_text`, `status`, `detected_at`. |
| `app/models/insight.py` | `Insight` (`insights`): AI `summary`, `category`, `importance`, `evidence_quote`, `is_verified`, `analysis_status` (`analyzed`, `unanalyzed`, `no_ai`), `model_used`. |
| `app/models/review.py` | `Review` (`reviews`): founder `decision` (`pending`, `approved`, `edited`, `rejected`), `edited_summary`, `original_ai_text`, `reviewer_id`, `reviewer_name`, `notes`, `reviewed_at`. |
| `app/models/report.py` | `Report` (`reports`): generated PDF metadata (`title`, `file_path`, `storage_key`, `finding_count`, `status`). |
| `app/models/dead_letter_job.py` | `DeadLetterJob` (`dead_letter_jobs`): permanently failed background jobs (`task_id`, `task_name`, `queue_name`, `error_message`, `retries`, `payload`). |
| `alembic/versions/0001_initial_schema.py` | Initial tables & foreign keys (`users` through `reports`). |
| `alembic/versions/0002_dead_letter_jobs.py` | Creates `dead_letter_jobs` table. |
| `alembic/versions/0003_fts_indexes.py` | PostgreSQL GIN full-text search indexes for Research Chat. |

### API Routes (`backend/app/api/routes/`) & Schemas (`backend/app/schemas/`)
| Route File | Schema File | Responsibility |
| --- | --- | --- |
| `routes/health.py` | `schemas/health.py` | `/` landing metadata & `/health` DB/replica/Redis check. |
| `routes/auth.py` | `schemas/auth.py` | User registration, login, and `/api/auth/me`. |
| `routes/competitors.py` | `schemas/competitor.py`, `schemas/tracked_page.py` | CRUD for competitors and tracked URLs with Redis cache invalidation. |
| `routes/collection.py` | `schemas/collection.py` | Immediate page collection (`collect_tracked_page`) and snapshot listing/detail. |
| `routes/scans.py` | `schemas/scans.py` | Enqueue async Celery scans (all pages, competitor, single page), list changes, list DLQ jobs. |
| `routes/insights.py` | `schemas/insights.py` | List/get AI insights & trigger manual re-analysis on a change. |
| `routes/reviews.py` | `schemas/reviews.py` | Review Queue listing & decision endpoint (preserving `original_ai_text`). |
| `routes/dashboard.py` | `schemas/dashboard.py` | Aggregated KPI counts, page warnings, recent changes, and 14-day UTC activity series. |
| `routes/reports.py` | `schemas/reports.py` | Approved-only PDF generation, listing, and local/S3 download. |
| `routes/chat.py` | `schemas/chat.py` | Source-grounded Research Chat endpoint. |

### Domain Services (`backend/app/services/`) & Background Workers (`backend/app/workers/`)
| File | Purpose |
| --- | --- |
| `services/url_guard.py` | Validates public URLs and resolves DNS to block private, loopback, link-local, CGNAT, and cloud metadata IPs. |
| `services/robots.py` | Fetches, caches, and evaluates `robots.txt` rules and crawl delays per origin. |
| `services/rate_limiter.py` | Per-domain async rate limiter enforcing minimum request intervals. |
| `services/extractor.py` | Strips scripts/styles/nav/footer/forms with BeautifulSoup (`lxml`) and computes normalized text + SHA-256 hash. |
| `services/collector.py` | Orchestrates safe fetching: HTTPX retries with exponential backoff, redirect validation, Playwright JS fallback, warning/previous-snapshot preservation. |
| `services/change_detector.py` | Strips date/time/copyright/whitespace noise before comparing hashes and generating unified/added/removed diffs. |
| `services/evidence_verifier.py` | Normalizes whitespace and verifies AI `evidence_quote` against the new snapshot (or old snapshot for removed content). |
| `services/circuit_breaker.py` | Thread-safe `CLOSED`/`OPEN`/`HALF_OPEN` circuit breaker protecting Ollama calls. |
| `services/ai_analyzer.py` | Analyzes changed diffs via Ollama (primary -> secondary -> `no_ai` fallback), concurrency semaphore, 2 strict-JSON retries (`unanalyzed`), and creates `Insight` + pending `Review`. |
| `services/report_generator.py` | Builds grouped PDF briefs using ReportLab strictly from `approved`/`edited` reviews, saving locally and optionally to S3. |
| `services/research_chat.py` | Searches user-scoped insights/changes/snapshots via PostgreSQL FTS (`websearch_to_tsquery` / `ts_rank`) or SQLite fallback and synthesizes cited answers. |
| `services/cache.py` | `CacheClient` for Redis JSON caching with Prometheus counters and silent DB fallback when Redis is unavailable. |
| `services/object_storage.py` | `ObjectStorageService` (boto3 S3/MinIO) for stateless PDF storage and `archive_old_snapshots()` gzip archival. |
| `workers/celery_app.py` | Celery configuration with `signaldesk.scans` and `signaldesk.dlq` queues. |
| `workers/locks.py` | `ScanLockManager` using Redis `SET NX EX` (with in-memory fallback) for duplicate-scan protection. |
| `workers/dlq.py` | Persists permanently failed jobs to `dead_letter_jobs` and mirrors to Redis list. |
| `workers/tasks.py` | `scan_page_task` (collect -> diff -> AI analyze -> retry/DLQ), `enqueue_page_scan`, and `dispatch_weekly_scans`. |
| `workers/scheduler.py` | Dedicated single `BlockingScheduler` (APScheduler) running weekly cron scans. |

---

## 4. Backend API Endpoints

| Group | Method & Path | Description |
| --- | --- | --- |
| **Health & Ops** | `GET /` | Service metadata & doc links |
| | `GET /health` | Database, read-replica, Redis & instance ID status |
| | `GET /metrics` | Prometheus metrics (`signaldesk_http_*`, `signaldesk_cache_events_total`) |
| **Auth** | `POST /api/auth/register` | Register account and receive JWT bearer token |
| | `POST /api/auth/login` | Authenticate user and receive JWT bearer token |
| | `GET /api/auth/me` | Current authenticated user profile |
| **Competitors & Pages** | `POST /api/competitors` | Create competitor |
| | `GET /api/competitors` | List user's competitors and tracked pages |
| | `GET /api/competitors/{competitor_id}` | Get single competitor |
| | `PATCH /api/competitors/{competitor_id}` | Update competitor |
| | `DELETE /api/competitors/{competitor_id}` | Delete competitor and cascade pages |
| | `POST /api/competitors/{competitor_id}/pages` | Add tracked URL (`pricing`, `changelog`, `product`, `docs`, `general`) |
| | `GET /api/competitors/{competitor_id}/pages` | List tracked URLs for a competitor |
| | `GET /api/pages/{page_id}` | Get tracked page |
| | `PATCH /api/pages/{page_id}` | Update URL, `page_type`, or `is_active` |
| | `DELETE /api/pages/{page_id}` | Delete tracked page |
| **Collection & Snapshots** | `POST /api/pages/{page_id}/collect` | Fetch page immediately and store snapshot |
| | `GET /api/pages/{page_id}/snapshots` | List snapshots for a tracked page |
| | `GET /api/snapshots/{snapshot_id}` | Retrieve full snapshot text & metadata |
| **Scans, Changes & DLQ** | `POST /api/scans/now` | Queue scans for all active tracked pages |
| | `POST /api/scans/competitors/{competitor_id}` | Queue scans for one competitor's active pages |
| | `POST /api/scans/pages/{page_id}` | Queue single-page scan (`409` if duplicate lock active) |
| | `GET /api/changes` | List detected changes (filterable by `competitor_id`, `page_id`) |
| | `GET /api/changes/{change_id}` | Get single change diff |
| | `GET /api/scans/dlq` | List dead-lettered scan jobs |
| **Insights** | `GET /api/insights` | List AI insights (filterable by `analysis_status`, `verified_only`) |
| | `GET /api/insights/{insight_id}` | Get single insight with diff |
| | `POST /api/changes/{change_id}/analyze` | Run or retry AI analysis for a change |
| **Review Queue** | `GET /api/reviews` | List review items (`decision`: `pending`, `approved`, `edited`, `rejected`, `all`) |
| | `POST /api/reviews/{insight_id}/decide` | Approve, edit (with notes), or reject an insight |
| **Dashboard** | `GET /api/dashboard` | KPI counts, warnings, 10 recent changes, 14-day activity chart |
| **Reports** | `POST /api/reports/generate` | Generate PDF report from approved/edited findings only |
| | `GET /api/reports` | List generated reports |
| | `GET /api/reports/{report_id}/download` | Download PDF from local disk or S3/MinIO |
| **Research Chat** | `POST /api/chat` | Ask questions grounded in user's stored data with cited sources |

---

## 5. Frontend Page Structure & Use (`frontend/`)

The frontend is a dark-themed React SPA styled with Tailwind CSS v4.

### Core Shell & Plumbing
- **`src/main.jsx` & `src/App.jsx`:** Mounts `AuthProvider` and `AuthenticatedShell`. Restores the JWT session on load (`LoadingState`), renders `LoginPage` when unauthenticated, or wraps the active screen in `Layout` with a live pending-reviews badge.
- **`src/context/AuthContext.jsx`:** Manages `user`, `initializing`, `login`, `register`, and `logout`, persisting `signaldesk_token` in `localStorage` and wiring global `401` auto-logout.
- **`src/api/client.js`:** Axios instance (`VITE_API_BASE_URL || ""`) with JWT Bearer injection, `401` interceptor, `extractErrorMessage()`, and typed helper functions for every backend endpoint.
- **`src/components/Layout.jsx`:** Persistent desktop sidebar (`md:w-64`), responsive mobile header + slide-over navigation drawer, user profile + Sign out footer, and centered `max-w-6xl` content area.
- **`src/components/StateViews.jsx`:** Reusable `LoadingState`, `EmptyState`, and `ErrorBanner` (with retry button) components.

### Pages (`frontend/src/pages/`)

| Page | File | Purpose & Key Capabilities |
| --- | --- | --- |
| **Login / Register** | `LoginPage.jsx` | Authentication gate allowing founders to sign in or create a new account (with minimum 8-character password validation on registration). |
| **Dashboard** | `DashboardPage.jsx` | Executive overview displaying 4 KPI cards (`Competitors`, `Tracked URLs`, `Pending Reviews`, `Approved Findings`), a 14-day Recharts `AreaChart` of snapshots & changes, active `Collection Warnings`, `Recent Changes` feed with verification/decision badges, and `Refresh` / `Scan Now` actions. |
| **Competitors** | `CompetitorsPage.jsx` | Full competitor & URL management: create/edit/delete competitors, attach URLs by `page_type` (`pricing`, `changelog`, `product`, `docs`, `general`), trigger instant `Fetch` (collection only) or `Scan` (queued pipeline), pause/resume tracking, and view per-URL status/warnings. |
| **Review Queue** | `ReviewQueuePage.jsx` | Human-in-the-loop verification screen: filter by `Pending`, `Approved`, `Edited`, `Rejected`, or `All`; inspect side-by-side `Before` / `After` diffs, AI summary, verification badge, and quoted evidence; `Approve`, `Edit` (with reviewer notes while preserving `original_ai_text`), or `Reject` findings. |
| **Reports** | `ReportsPage.jsx` | Approved-only PDF reporting center: optionally filter by competitor and set a custom title, generate PDFs containing strictly `approved`/`edited` findings grouped by competitor, view finding counts, and download PDFs. |
| **Research Chat** | `ResearchChatPage.jsx` | Natural-language Q&A over the founder's own competitor snapshots and insights, with starter prompts, strict grounding (explicitly states when no answer is found), and clickable numbered source citations (`[1]`, `[2]`) linking to the original competitor URLs. |

---

## 6. Infrastructure & Operations (`infra/`)

| Path | Purpose |
| --- | --- |
| `infra/docker-compose.yml` | Local dev PostgreSQL 16 and Redis 7 containers. |
| `infra/docker-compose.prod.yml` | Full production topology: `nginx` (TLS edge proxy), `frontend`, `api-1` & `api-2` (stateless replicas), `worker` (scalable Celery), `scheduler` (single APScheduler), `postgres-primary`, `postgres-replica`, `pgbouncer`, `redis`, `minio` + `minio-init`, `ollama-primary`, `ollama-secondary`, `backup` (daily dump), and optional `monitoring` profile (`prometheus` + `grafana`). |
| `infra/nginx/nginx.conf` & `generate-self-signed-cert.sh` | HTTPS (TLS 1.2/1.3) termination, `least_conn` load balancing across `api-1`/`api-2`, `/api/` & `/health` & `/docs` proxying, and static frontend routing. |
| `infra/pgbouncer/pgbouncer.ini` | Transaction-mode connection pooling (`max_client_conn = 200`, `default_pool_size = 25`). |
| `infra/postgres/init-primary.sh` & `init-replica.sh` | Streaming replication user/slot setup and `pg_basebackup` standby bootstrap. |
| `infra/prometheus/prometheus.yml`, `alerts.yml`, `grafana/` | Metrics scraping of API instances and alerting rules. |
| `infra/scripts/backup.sh` & `restore.sh` | Automated PostgreSQL (`pg_dump`) / SQLite (`sqlite3 .backup`) backups with SHA-256 verification and retention cleanup. |
| `infra/RUNBOOK.md` | Production startup, failover verification, manual backup/restore, and replica-promotion runbook. |

---

## 7. Independent Local Setup & Running

### Option A: Run Both Concurrently (One Command)

After installing dependencies in both `backend/` and `frontend/`:

```bash
./dev.sh
```

Starts Backend on `http://127.0.0.1:8000` and Frontend on `http://localhost:5173`.

### Option B: Run Backend Independently

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # Defaults to local SQLite; edit for PostgreSQL/Redis/Ollama
alembic upgrade head
uvicorn app.main:app --reload
```

Optional background worker & scheduler (requires Redis):

```bash
cd backend
celery -A app.workers.celery_app:celery_app worker -Q signaldesk.scans,signaldesk.dlq -l info
python -m app.workers.scheduler
```

### Option C: Run Frontend Independently

```bash
cd frontend
npm install
cp .env.example .env          # Optional: leave VITE_API_BASE_URL empty to use Vite dev proxy
npm run dev
```

---

## 8. Environment Variables

### Backend (`backend/.env.example`)
- **App & Logging:** `APP_NAME`, `APP_ENV`, `LOG_LEVEL`
- **Database:** `DATABASE_URL` (defaults to `sqlite:///./signaldesk_dev.db`), `DATABASE_READ_URL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
- **Redis:** `REDIS_URL`, `REDIS_CACHE_TTL_SECONDS`
- **Security & CORS:** `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `CORS_ORIGINS` (defaults to `localhost` & `127.0.0.1` on ports `5173` and `3000`)
- **AI (Ollama):** `OLLAMA_BASE_URL`, `OLLAMA_SECONDARY_URL`, `OLLAMA_PRIMARY_MODEL`, `OLLAMA_SECONDARY_MODEL`, `OLLAMA_TIMEOUT_SECONDS`, `OLLAMA_MAX_CONCURRENCY`, `OLLAMA_JSON_MAX_RETRIES`, `OLLAMA_CB_FAILURE_THRESHOLD`, `OLLAMA_CB_RECOVERY_SECONDS`
- **Object Storage (MinIO / S3):** `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION`, `S3_USE_SSL`, `SNAPSHOT_ARCHIVE_DAYS`

### Frontend (`frontend/.env.example`)
- `VITE_API_BASE_URL` — Optional backend URL override; keep empty when using Vite's `/api` dev proxy or same-origin Nginx in production.

---

## 9. Testing & Build

```bash
# Backend unit, migration & resilience suite (55 tests)
cd backend
pytest -v

# Frontend Vitest suite (3 tests) & Vite production build
cd frontend
npm test
npm run build
```

CI runs automatically on `main` via [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (`backend-tests` and `frontend-tests`).
