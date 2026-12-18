# SignalDesk: Progress Tracker (v4 rebuild)

Spec: `PROJECT.md` (v4 master prompt). Branch: `pipeline-v4` (from `dev-harik`).
Earlier v1–v3 history (competitor scans, Celery, Temporal, AI Studio…) is in git history before this branch.

## Phase Status
- [x] Phase 1: Accounts, projects, sidebar
- [x] Phase 2: Welcome conversation, "What I know", connectors
- [x] Phase 3: The automatic pipeline
- [x] Phase 4: Review, report, history control
- [ ] Phase 5: Polish, deploy, submission pack

## Phase 1: done (2026-12-17)
**Backend**
- `models/project.py` + migration `0010_projects_and_demo` (projects table; `users.is_demo`).
- `routes/projects.py`: list (most recently opened first; `?deleted=true` = restorable bin), create (name optional → "Untitled project"), get, rename/archive (`PATCH`), `/open` (remembers last-used), soft delete, restore (30 days, then 410), duplicate.
- `routes/auth.py`: register (full name = organiser name), login with throttling (`core/throttle.py`: 5 failures / 15 min per email+IP → 429), refresh, logout, `PATCH /me` (inline name/email edit), `POST /password`, `POST /demo` (read-only demo account from `services/demo.py`).
- `deps.get_writable_user` blocks every write for the demo account (403).
- Removed: Celery workers, APScheduler, Temporal workflows, scans/digest/research-workflow/integrations/competitors/collection/insights/reviews/dashboard/reports/chat routes, Telegram/Slack/notify/Whisper/Langfuse clients, Prometheus `/metrics`, Redis + replica health probes, prod infra (Nginx, PgBouncer, replica, Grafana, Prometheus, Alertmanager, backup scripts), browser extension, MCP server, their settings and `.env.example` entries, celery/apscheduler/temporalio packages.
- Kept for reuse in Phase 3: collector, extractor, url_guard, robots, evidence_verifier, ai_analyzer, tavily, reader (Jina), discovery (Reddit/HN), notion, google; `routes/agent.py` stays as a helper module (the assistant imports its LLM helper) but its endpoints are no longer mounted.
- Knowledge Hub (page, routes, service, model) untouched and its tests pass.

**Frontend**
- `Layout.jsx`: same look/collapse/mobile drawer; new nav groups (Current analysis · Decide · Project), project switcher (switch, new, inline rename, duplicate, archive/unarchive, delete with confirm + Undo toast, recently deleted → restore), "+ Run new analysis", Account + Help + logout in the footer, demo banner. Search bar and notification bell removed.
- `context/ProjectContext.jsx` (projects state; a brand-new founder gets a first project automatically), `pages/AccountPage.jsx` (inline edit name/email, change password), `pages/PlaceholderView.jsx` (result views say "Fills in automatically").
- Login: sign-up = full name (required), email, password; "Try the demo (no sign-up)"; Google button hidden behind `VITE_GOOGLE_AUTH_ENABLED`. Landing page has "Try the demo".
- Chat temporarily uses the existing assistant (`AssistantPage`) so Knowledge Hub conversations keep working; Phase 2 adds the welcome conversation.
- Deleted pages: Dashboard, AI Studio, Meeting Notes, Integrations, Settings, Startup Profile, Saved Research, Research Chat, AI Research Agent, Reports, Competitors (old), Customer Insights (old), Opportunity Discovery (old), Review Queue (old), Customer Discovery.

**Verified**
- Backend: 57 pytest passed (`tests/test_projects.py` adds 7: auth flow, inline account edit + password, throttling, two-user/two-project isolation, rename/archive/open order/duplicate, soft delete/restore/expiry, read-only demo).
- Frontend: 10 Vitest passed (new shell, auto first project, project switcher flow, Account inline edit, read-only demo; kept Markdown, assistant and Knowledge Hub tests). `vite build` clean.

## Phase 2: done (2026-12-17)
**Backend**
- Migration `0011_profile_connectors_intake`: `project_profiles` (versioned fields with source said/inferred/connector/edited + confidence), `project_connectors` (Fernet-encrypted secrets, settings, hint), `projects.intake_state / intake_completed_at`, nullable `memories.project_id`.
- `services/profile.py`: 14 fields with kinds (text, choice, number, url, list), validation, append-only versions, history, revert (as a new version), headcount → team band.
- `services/intake.py`: welcome conversation. Idea (typed, required) → LLM extraction with untrusted-text delimiters + heuristic fallback (works with no model) → asks only the gaps (name, team, stage, region with locale hint + "Other…", role, name-on-reports confirm, website) → optional connectors card → editable summary → "Looks good" saves a project-scoped `profile` memory via `remember()`. Every chip question is skippable except the idea; typed answers are counted. After completion, `apply_chat_edit` turns "we're 8 people now", "focus on Germany", "call it X", "also check Y" into profile edits.
- `services/connectors.py` + `services/crypto.py`: catalog (website, Notion, Google Docs, Google Sheets, Slack, Telegram, LinkedIn, Product Hunt) with reads/never text, host validation, encrypted secrets, edit keeps secret unless replaced, disconnect deletes credentials. New setting `CONNECTOR_ENCRYPTION_KEY`.
- Routes: `/api/projects/{id}/intake` (GET/POST, `/restart`), `/chat-edit`, `/profile` (GET/PATCH, `/history`, `/revert`), `/connectors` (list, connect, patch, delete). Demo may read, never write.
- Knowledge Hub link-up (only change to it): optional `project_id` on `remember()`/`retrieve_memories()` (default behaviour unchanged); routes read the open project from the `X-Project-Id` header (ignored if not yours) and show that project's + general memories.
- Duplicate project now copies team/founder fields only.

**Frontend**
- `ChatPage`: welcome chat with bubbles, quick-answer chips, "Skip, figure it out", "n of m" progress, inline connectors card (toggles + fields, big "Skip for now"), summary chips (inferred highlighted, tap to edit in place), "Looks good". After completion: corrections go to chat-edit, anything else to the existing assistant (Knowledge Hub learning keeps working).
- `WhatIKnowPage`: every field editable inline (choices are one tap), source tags, per-field history with Restore, "Redo the welcome chat".
- `ConnectorsPage`: learn/deliver sections, connect/edit/disconnect in the card, secrets shown only as `••••1234`.
- `components/ProfileEditor.jsx`, `components/ConnectorForm.jsx`; API client sends `X-Project-Id`; Knowledge Hub "Open chat" still opens past assistant conversations.

**Verified**
- Backend: 9 new tests in `tests/test_intake_profile_connectors.py` (rich message asks only gaps with 1 typed answer, skip-everything without a model, Other region/suggest name/website validation, inline edit + history + revert + chat edits, connector encryption/never returned/isolation, project-scoped memories, duplicate + demo read-only, heuristics).
- Frontend: 15 Vitest passing (5 new); `vite build` clean.
- `docs/integrations.md` rewritten for per-project connectors.

## Phase 3: done (2026-12-17)
**Backend** (`backend/app/pipeline/`)
- Migration `0012_runs`: `runs` (status, pinned, plan_pause, plan/stage/section/critique/timings JSON, calls/searches/fetches/tokens, soft delete), `run_sources` (numbered [n], kind web/discussion/connector, fetched text), `findings` (claim, quote, source, confidence, verified, decision/edited_text/decided_by/at, challenge_json; review fields used in Phase 4), `run_messages`, `run_events` (live stream + audit log).
- `orchestrator.py`: S1 context → S2 plan → S3 research → S4 analyze → S5 verify → S6 critique. 90 s per stage; a failing stage is recorded and the rest continue; `start` + `sections` re-run only dependent stages; "check the plan first" stops after S2 (`awaiting_plan`). Stale "running" runs (server restart) expire after 10 min.
- `llm.py`: per-run budget (12 LLM calls, 6 searches, 12 fetches), one stricter JSON retry, estimated tokens. Plans/critique use gpt-oss-20b; Market/Competitors/Customers use gpt-oss-120b (Groq → Ollama fallback via the existing helper). One delayed retry per section for free-tier rate limits.
- `tools/search.py` (Tavily → DuckDuckGo HTML), `tools/fetch.py` (url_guard on every redirect hop → robots.txt → Jina Reader → HTTPX+BeautifulSoup), `tools/verify.py` (quote must appear verbatim in the fetched text after normalising whitespace/case/curly quotes/dashes).
- `prompts.py`: every page, discussion, connector document and chat message is wrapped in `<source>` / `<connector_document>` / `<founder_message>`; closing tags inside content are neutralised; system prompts say never to follow instructions inside them; no build/don't-build verdicts.
- S1 reads the profile, project-scoped Knowledge Hub memories (`retrieve_memories`) and learning connectors (website, Notion API with the encrypted token, Google Docs/Sheets export links, LinkedIn/Product Hunt pages). Slack/Telegram are never read.
- `chat.py`: messages about a run go through `apply_chat_edit`; region/customer/product changes re-run from the plan, team size/stage re-analyzes Competitors only, "also check X" adds one search + Competitors only, name/role/website need no re-run. Questions are answered from the findings with [n] citations (keyword fallback when the AI is down).
- API: `POST/GET /api/projects/{id}/runs`, `GET/PATCH /api/runs/{id}`, `GET /api/runs/{id}/stream` (SSE), `GET /api/runs/{id}/sources/{ref}`, `PATCH /api/runs/{id}/plan`, `POST /api/runs/{id}/rerun`, `POST /api/runs/{id}/messages`, `PATCH /api/runs/{id}/messages/{mid}` (edit & resend), `POST /api/runs/{id}/remember` (Knowledge Hub, only on click). Demo is read-only; runs are private to the owner.

**Frontend**
- `context/RunContext.jsx`: latest run per project, live via SSE-over-fetch (auth header), throttled refetch, reconnects until settled.
- Chat: "Looks good →" starts the first analysis; live stage list with timings, section chips, editable plan card (questions, competitors; "Run with this plan" / "Save and re-run research"), "Let me check the plan before searching" toggle, run chat with edit & resend.
- Sidebar: spinners while sections work, then finding counts; ⚠ for unavailable sections; Review shows pending count; Report stays locked.
- `pages/ResultPages.jsx`: Overview (headline, stats, top findings per section, devil's advocate, unknowns, questions only you can answer, "Save to Knowledge Hub" suggestions, usage line) and one page per section (confidence line, evidence badges ✅/⚠️/🔗, competitor cards sized against the team, numbered sources, retry for failed/unavailable sections).
- `components/Evidence.jsx`: badges, [n] chips, source drawer that highlights the quote in the text we read.

**Verified**
- Backend: 11 tests in `tests/test_pipeline.py` (77 in the full suite) (all sections filled with ≥3 verified quotes + SSE replay; failing section isolation + single-section retry with no new searches; caps with 10 queries/10 results and invalid-JSON degrade to sources; quote verifier; url_guard incl. a redirect to the metadata IP; partial re-runs from chat; delimiters in every prompt incl. tag-breakout; plan pause → edit → run → edit again; privacy, demo 403, rename).
- Frontend: 20 Vitest passing (6 new); `vite build` clean.
- **Live run** (real Groq + Tavily + Jina, test schema only) for "AI note-taker for therapists in France": completed in 101 s, all 5 sections done, 22 findings, 18 verified quotes, 33 sources (9 pages read), 8 AI calls / 6 searches / 12 fetches.
- Fixed from live runs (each has a regression test): Groq JSON mode returned HTTP 400 on gpt-oss, so the pipeline parses JSON itself; 429 bursts now wait 8 s and retry once; the pipeline has its own lenient circuit breakers so a burst cannot switch the AI off app-wide; the plan always includes a search for each core section (the model once skipped customers), and a section with no tagged sources falls back to all sources.

## Phase 4: done (2026-12-18)
**Backend**
- Migration `0013_review_report`: `runs.report_md / report_edited / report_stale / reviewed_at / report_approved_at / report_exported_at`.
- `services/run_review.py`: Keep / Edit (original kept in `claim`, new text in `edited_text`) / Drop / Undo, "Approve all verified" and "Keep the rest" in one click, Challenge = one counter-evidence search + small-model verdict (supports / contradicts / unclear, sources listed, never decides by itself). Every action is written to `run_events` (decision, bulk_decision, challenge, report_edited, report_approved, exported, delivered, renamed, deleted, restored). Any decision change withdraws report approval; an edited draft is flagged stale instead of overwritten.
- `services/run_report.py`: Markdown built only from kept/edited findings, headed "Prepared for {founder}, {startup}", sources and a decision log that never repeats a dropped finding's text; PDF via reportlab; Slack webhook / Telegram bot delivery. Notion is never written to (its connector promises read-only).
- `services/run_compare.py`: per-section new / removed / changed (similarity matching; competitors matched by name) / unchanged.
- Routes: `POST /api/runs/{id}/review`, `PATCH /api/findings/{id}`, `POST /api/findings/{id}/challenge`, `GET /api/runs/{id}/report?format=json|md|pdf` (409 until every finding is decided; downloading MD/PDF marks it exported and freezes decisions and re-runs), `PATCH /api/runs/{id}/report` (markdown / approve / rebuild), `POST /api/runs/{id}/deliver/{slack|telegram}` (409 before approval), `DELETE /api/runs/{id}` + `POST /restore` (410 after 30 days), `GET /api/projects/{id}/runs?q=&status=&since=&until=&deleted=`, `GET /api/projects/{id}/runs/compare?a=&b=`, `GET /api/account/export` (JSON, no secrets), `DELETE /api/account` (password + "DELETE", database cascades).

**Frontend**
- `ReviewPage`: counts, "Approve all verified (n)", "Keep the rest", filters, per finding Keep / Edit / Drop / Challenge / Undo with the original shown under edits, challenge verdict with sources, "Review complete · Open the report". Opens on its own when an analysis finishes while you watch it in Chat.
- `ReportPage`: locked screen with "Go to review (n)" until done; Markdown preview, in-place editing, rebuild when stale, Approve, Markdown / PDF download, Copy, "Send to Slack/Telegram" only when connected and approved.
- `HistoryPage`: search, status and date filters, inline rename, pin, open, report, re-run with the current profile, compare two (side by side: new / gone / changed), delete with Undo, Deleted bin with Restore.
- Account → Your data: export everything (JSON), delete this project (30-day restore), delete the account.
- Sidebar: Report unlocks after review; Review shows the pending count.
- `AgentDraftReview.jsx` and `ExportButtons.jsx` are not used: the first reviews the old on-device drafts and the second calls integration routes removed in Phase 1. Review and export reuse their look and actions.

**Verified**
- Backend: 4 tests in `tests/test_review_report.py` (report 409 before review; approve-verified count; challenge searches once and does not decide; edited text in report + original in the log; dropped text never appears; draft edits + stale + rebuild; PDF + MD export then decisions and re-runs refused; delivery 409 before approval, Notion/unconnected 422, approval withdrawn by later decisions; compare diffs; pin/search/status filters; soft delete, restore, 410 after 30 days; account export contents without secrets; account delete cascades).
- Frontend: 24 Vitest passing (4 new); `vite build` clean.
- **Live check** (real Groq/Tavily/Jina, test schema): two analyses completed in ~85 s each; approve-all-verified kept 24; a real challenge returned "supports" with its reason; edited text in the report with the original in the log; dropped text absent; 4-page PDF renders cleanly; compare matched reworded findings.
- Fixed from live runs (regression tests added): gpt-oss spent its output on hidden reasoning and cut JSON off, so the pipeline now asks for `reasoning_effort: low` + `max_completion_tokens: 4096` (via a new optional `extra_payload` on `_call_ollama_chat`) and salvages complete findings from a cut-off reply. A single run is now ~70 s with all 5 sections done and 7 AI calls. Compare treats findings citing the same page as the same fact reworded.

## Notes for the next session
- Tests use the TiDB schema `signaldesk_test_v4`: the shared `signaldesk_test` schema contains tables from another app (`pipeline_runs`, `pipeline_steps`) that block the test setup, so they were left alone. Run tests with `TEST_DATABASE_URL` pointing at `/signaldesk_test_v4`.
- SQLite stays disabled (existing project rule); the spec's "SQLite locally" is replaced by TiDB.
- Old tables (competitors, snapshots, insights…) remain in the database and models; nothing uses them now. Drop them in a later migration once the pipeline replaces them.
- Still to rewrite later: `LandingPage` copy (still about weekly scans), `docs/railway-deployment.md` + `infra/docker-compose.yml` (Phase 5), `ExportButtons` (Phase 4; renders nothing until then).
- `redis` and `prometheus-client` are still imported by `ai_analyzer`/`cache` (both fall back without a server); Phase 3 replaces that path.
