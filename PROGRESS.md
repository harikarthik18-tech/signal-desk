# SignalDesk AI — Progress Tracker

## Current Phase
- **Phase 4: AI Analysis and Evidence Check** — Completed (awaiting `NEXT` to start Phase 5)

## Phase Status
- [x] Phase 1: Foundation
- [x] Phase 2: Page Collection
- [x] Phase 3: Change Detection and Jobs
- [x] Phase 4: AI Analysis and Evidence Check
- [ ] Phase 5: Dashboard and Review Queue
- [ ] Phase 6: Reports and Research Chat
- [ ] Phase 7: Production Setup

## Phase 4 Summary
- Added Ollama settings to `backend/app/core/config.py` and `.env.example` (`qwen3:4b` primary, `qwen2.5:3b` secondary, timeout, concurrency limit, 2 JSON retries, circuit breaker thresholds).
- Implemented `backend/app/services/evidence_verifier.py` to normalize whitespace and verify AI `evidence_quote` against the new snapshot (or old snapshot for removed content), marking fabricated quotes unverified (`is_verified=False`).
- Implemented `backend/app/services/circuit_breaker.py` (`CLOSED` / `OPEN` / `HALF_OPEN`) and `backend/app/services/ai_analyzer.py` (diff-only prompt with untrusted-data framing, JSON schema validation, 2 stricter-prompt retries -> `unanalyzed`, primary -> secondary -> `no_ai` fallback preserving raw diff, and per-loop concurrency semaphore).
- Wired `analyze_change_sync` into `scan_page_task` (`backend/app/workers/tasks.py`) and added `GET /api/insights`, `GET /api/insights/{insight_id}`, and `POST /api/changes/{change_id}/analyze` (`backend/app/api/routes/insights.py`).
- Verified 46/46 pytest tests passing plus live Ollama integration test (`qwen3:4b` -> `qwen2.5:3b` fallback with `is_verified=True`).
