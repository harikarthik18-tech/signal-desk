# SignalDesk AI — Progress Tracker

## Current Phase
- **Phase 2: Page Collection** — Completed (awaiting `NEXT` to start Phase 3)

## Phase Status
- [x] Phase 1: Foundation
- [x] Phase 2: Page Collection
- [ ] Phase 3: Change Detection and Jobs
- [ ] Phase 4: AI Analysis and Evidence Check
- [ ] Phase 5: Dashboard and Review Queue
- [ ] Phase 6: Reports and Research Chat
- [ ] Phase 7: Production Setup

## Phase 2 Summary
- Added `beautifulsoup4`, `lxml`, and `playwright` to `backend/requirements.txt` and installed into `backend/.venv`.
- Added fetcher, `robots.txt`, rate-limit, and Playwright settings to `backend/app/core/config.py`.
- Implemented SSRF protection (`backend/app/services/url_guard.py`) blocking private, loopback, link-local/cloud-metadata, CGNAT, and non-HTTP(S) URLs, including after DNS resolution and redirects.
- Implemented `robots.txt` checker with TTL caching and `Crawl-delay` support (`backend/app/services/robots.py`) and per-domain async rate limiting (`backend/app/services/rate_limiter.py`).
- Implemented BeautifulSoup HTML cleaner (`backend/app/services/extractor.py`) removing `nav`, `footer`, `header`, `aside`, `script`, `style`, etc., and computing SHA-256 content hashes.
- Implemented async HTTPX collector (`backend/app/services/collector.py`) with manual SSRF-checked redirect hops, exponential backoff retries, optional Playwright fallback (with route SSRF filtering), and warning fallback that preserves the last good snapshot.
- Added per-user collection endpoints (`POST /api/pages/{page_id}/collect`, `GET /api/pages/{page_id}/snapshots`, `GET /api/snapshots/{snapshot_id}`).
- Verified 29/29 pytest tests passing plus live fetch verification against `https://example.com/` and 404 fallback preservation.

## Environment Notes
- `docker`, `psql`, and `redis-server` are not installed on this host (sudo requires interactive password). Local prototype and tests run using SQLite via `DATABASE_URL`; PostgreSQL + Redis services are defined in `infra/docker-compose.yml` for Docker-enabled hosts.
