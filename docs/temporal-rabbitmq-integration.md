# Temporal + RabbitMQ Integration — SignalDesk AI

## Decision summary

| Concern | Decision |
|---|---|
| Competitor scans, scheduler, archival, digest | **Stay on Celery + Redis** (proven, tested) |
| Long-running Research Agent workflow (10 steps + human approval wait) | **Temporal** (feature-flagged, off by default) |
| RabbitMQ | **Optional alternate Celery broker** behind the `messaging` compose profile; Redis remains cache/locks/DLQ mirror. Not required by the default stack |
| System of record | PostgreSQL (unchanged) |

Rationale: Temporal's value is *durable orchestration* — a research task that
must survive worker/server restarts while waiting days for founder review.
Celery is the right tool for short, idempotent scan tasks. Running the same
job through both would create two control planes for one pipeline, so their
scopes are deliberately disjoint.

## Architecture after integration

```
Browser ──► Nginx ──► FastAPI api-1/api-2 ──┬─► Celery workers (Redis broker) ──► scan pipeline
                                            │     (collector → diff → AI → review → report)
                                            │
                                            ├─► Temporal Client ──► Temporal Server (profile: temporal)
                                            │        ▲                      │
                                            │        │ start/signal/query   ▼
                                            │        │              temporal-worker (ResearchAgentWorkflow)
                                            │        │                      │ activities
                                            │        │                      ▼
                                            │        │              existing services
                                            │        │              (collect/analyze/generate + SSRF guard)
                                            ▼
                              PostgreSQL primary/replica · Redis cache/locks ·
                              MinIO/S3 · Ollama primary/secondary · Prometheus/Grafana/Alertmanager

Optional: RabbitMQ (profile: messaging) as AMQP broker for Celery
(CELERY_BROKER_URL=amqp://...@rabbitmq:5672//). Redis still provides
cache, dedup/scheduler locks, and the DLQ list mirror.
```

## Temporal workflow design

- **Workflow:** `ResearchAgentWorkflow` (`backend/app/workflows/research.py`)
  - Activities (deterministic units in `backend/app/services/research_activities.py`):
    `understand_objective → identify_information → collect_sources →
     analyze_information → identify_trends → identify_competitors →
     identify_customer_problems → discover_opportunities → generate_findings`
  - `collect_sources` validates every URL with the existing SSRF guard;
    rejected/missing sources are recorded, never fatal.
  - Durable human-review wait: `workflow.wait_condition(...)` with a
    configurable review timeout (`TEMPORAL_REVIEW_TIMEOUT_DAYS`, default 7).
    Worker/server restarts do not lose the wait.
  - `request_more_research` re-runs analysis once, then waits again.
  - Timeout completes the workflow with decision `timeout` (draft kept, not approved).
- **Signals** (`POST /api/research/workflows/{id}/signal`):
  `approve`, `reject` (reason required → 422 without notes), `edit`,
  `request_more_research`, `mark_for_verification`
- **Query:** `get_status` returns status, current/completed steps, findings,
  output, sources, verified flag, and decision — the frontend polls this.
- **Worker:** `python -m app.workflows.worker` (`backend/app/workflows/worker.py`),
  task queue `signaldesk-research` (configurable).

## API endpoints

| Endpoint | Behaviour |
|---|---|
| `POST /api/research/workflows` | Starts a workflow; returns `{workflow_id, status: "running"}` (202). Workflow id is `research-{user_id}-{uuid}` — ownership is enforced from the prefix |
| `GET /api/research/workflows/{workflow_id}` | Status query; completed workflows return their result |
| `POST /api/research/workflows/{workflow_id}/signal` | Founder decision signal (validates signal name; reject requires a reason) |
| `POST /api/research/workflows/{workflow_id}/cancel` | Cancels the workflow (frontend Stop action) |

All four return **503** when `TEMPORAL_ENABLED=false` (the default), and
**401** unauthenticated. With Temporal off, the frontend Research Agent page
falls back to its local generator — the demo never breaks.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `TEMPORAL_ENABLED` | `false` | Master switch for the Temporal routes + worker |
| `TEMPORAL_ADDRESS` | `localhost:7233` (compose: `temporal:7233`) | Temporal frontend address |
| `TEMPORAL_NAMESPACE` | `default` | Temporal namespace |
| `TEMPORAL_TASK_QUEUE` | `signaldesk-research` | Worker task queue |
| `TEMPORAL_REVIEW_TIMEOUT_DAYS` | `7` | How long a draft may wait for review |
| `CELERY_BROKER_URL` | empty (= Redis URL) | Set to an `amqp://…@rabbitmq:5672//` URL to use RabbitMQ as broker |
| `RABBITMQ_USER` / `RABBITMQ_PASSWORD` | `signaldesk` / dev password | RabbitMQ credentials (compose profile `messaging`) |

## Running it

```bash
# Temporal (server + dedicated Postgres + research worker)
docker compose --profile temporal up -d temporal-postgres temporal temporal-worker
TEMPORAL_ENABLED=true   # on api-1/api-2 (compose env already reads this)

# RabbitMQ broker (optional)
docker compose --profile messaging up -d rabbitmq
# then set CELERY_BROKER_URL=amqp://signaldesk:<password>@rabbitmq:5672//
# on api/worker/scheduler services and restart them (result backend stays Redis)

# Local worker without Docker (Temporal server still required):
pip install -r backend/requirements.txt
TEMPORAL_ENABLED=true python -m app.workflows.worker   # from backend/
```

## Failure modes & rollback

- **Temporal/server down:** start/status endpoints error → frontend falls back
  to local generation; scans (Celery) unaffected.
- **Worker down:** workflows pause durably; they resume when a worker rejoins
  the same task queue. No state is lost.
- **Bad activity:** recorded in `collect_sources` results (rejected/missing),
  the workflow continues and surfaces limitations in its output.
- **Rollback:** set `TEMPORAL_ENABLED=false` and stop the `temporal*` services.
  No database migration is involved — Temporal has its own Postgres
  (`temporal-postgres` service/volume), so rollback is a config change only.
- **RabbitMQ rollback:** unset `CELERY_BROKER_URL` (broker falls back to Redis)
  and stop the `rabbitmq` service. Queued AMQP jobs must be drained or
  re-enqueued via Scan Now before shutdown.

## Testing

- `tests/test_temporal_integration.py` — activities as plain functions,
  URL validation (private/metadata rejected), disabled-by-default 503s,
  auth enforcement, worker/workflow imports, RabbitMQ broker URL resolution.
- Not covered locally: a live Temporal server round-trip (needs the
  `temporal` compose profile) and a live RabbitMQ broker switch; both are
  profile-gated so the default stack and CI remain unaffected.

## Future work (explicitly not in this change)

- Persist completed workflow results into the `agent_runs` table and switch
  the frontend Research Agent page to poll Temporal first (it already
  tolerates the current local path).
- Native RabbitMQ dead-letter exchange replacing the Redis DLQ list mirror.
- Per-model AI token-usage accounting inside workflow activities.
