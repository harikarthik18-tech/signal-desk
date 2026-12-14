# SignalDesk AI — Progress Tracker

## Current Phase
- **Phase 6: Reports and Research Chat** — Completed (awaiting `NEXT` to start Phase 7)

## Phase Status
- [x] Phase 1: Foundation
- [x] Phase 2: Page Collection
- [x] Phase 3: Change Detection and Jobs
- [x] Phase 4: AI Analysis and Evidence Check
- [x] Phase 5: Dashboard and Review Queue
- [x] Phase 6: Reports and Research Chat
- [ ] Phase 7: Production Setup

## Phase 6 Summary
- Added `reportlab` and `pypdf` to `backend/requirements.txt` and installed into `backend/.venv`.
- Added Alembic migration `0003_fts_indexes` (`backend/alembic/versions/0003_fts_indexes.py`) creating PostgreSQL full-text search GIN indexes on `insights` and `snapshots`.
- Implemented PDF report generator (`backend/app/services/report_generator.py`) and endpoints (`backend/app/api/routes/reports.py`): generates PDFs exclusively from `approved` and `edited` findings grouped by competitor with dates and sources; `rejected` and `pending` findings are excluded (`POST /api/reports/generate`, `GET /api/reports`, `GET /api/reports/{id}/download`).
- Implemented Research Chat (`backend/app/services/research_chat.py`, `backend/app/api/routes/chat.py`): uses PostgreSQL FTS (`to_tsvector` / `websearch_to_tsquery` / `ts_rank`) with SQLite fallback over the user's own data, answers only from retrieved sources with source links, and explicitly reports when the answer is not in tracked data (`POST /api/chat`).
- Built `ReportsPage.jsx` and `ResearchChatPage.jsx` in `frontend/src/pages/` and enabled both tabs in `Layout.jsx` and `App.jsx`.
- Verified **50 passed** in backend pytest (`tests/test_reports_and_chat.py` + Phases 1–5), **3 passed** in frontend Vitest, clean `vite build`, and PostgreSQL GIN index DDL generation.
