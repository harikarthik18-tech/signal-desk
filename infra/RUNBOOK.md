# SignalDesk AI — Production Runbook

## 1. Start the Production Stack
1. Generate self-signed TLS certificates (or place your CA-signed `fullchain.pem` and `privkey.pem` in `infra/nginx/certs/`):
   ```bash
   ./infra/nginx/generate-self-signed-cert.sh
   ```
2. Set `JWT_SECRET_KEY` and DB/MinIO credentials in `.env` (see `.env.example`).
3. Start services with 2+ API instances, scalable Celery workers, and 1 APScheduler:
   ```bash
   docker compose -f infra/docker-compose.prod.yml --profile monitoring up -d --build --scale worker=2
   ```
4. Migrations run automatically: the backend entrypoint runs `alembic upgrade head` on `api-1` only (`RUN_MIGRATIONS=true` in compose; `api-2` is `false` to avoid concurrent migrations). To run one manually instead:
   ```bash
   docker compose -f infra/docker-compose.prod.yml exec api-1 alembic upgrade head
   ```
5. Ollama models are pulled automatically on container start (`ollama pull` + `ollama serve`, parameterized by `OLLAMA_PRIMARY_MODEL`/`OLLAMA_SECONDARY_MODEL`). To pull manually instead:
   ```bash
   docker compose -f infra/docker-compose.prod.yml exec ollama-primary ollama pull qwen3:4b
   docker compose -f infra/docker-compose.prod.yml exec ollama-secondary ollama pull qwen2.5:3b
   ```
6. Monitoring profile adds Prometheus, Grafana (provisioned `SignalDesk` dashboard), and Alertmanager. Before relying on alerts, replace the placeholder webhook URL (`http://host.docker.internal:5001/alerts`, documented as to-change) in `infra/alertmanager/alertmanager.yml` with a real receiver.

## 2. Failover Verification
- **Stop one API instance (`api-1`):**
  ```bash
  docker compose -f infra/docker-compose.prod.yml stop api-1
  curl -k https://localhost/health
  ```
  Nginx marks `api-1` unhealthy (`max_fails=2`) and routes all traffic to `api-2`.
- **Stop Redis (`redis`):**
  ```bash
  docker compose -f infra/docker-compose.prod.yml stop redis
  curl -k https://localhost/health
  ```
  `/health` reports `"redis": "degraded"` while read/write endpoints fall back directly to PostgreSQL (new background scan jobs wait for Redis recovery).
- **Stop primary Ollama (`ollama-primary`):**
  ```bash
  docker compose -f infra/docker-compose.prod.yml stop ollama-primary
  ```
  `ai_analyzer` falls back to `ollama-secondary` (`qwen2.5:3b`), and if both are stopped, saves `"no_ai"` with raw before/after diff.

## 3. Daily Backups & Tested Restore
- **Run a manual backup (PostgreSQL or SQLite):**
  ```bash
  DATABASE_URL="postgresql+psycopg://signaldesk:signaldesk_dev_password@localhost:5432/signaldesk" \
    ./infra/scripts/backup.sh ./backups
  ```
- **Offsite upload (optional):** set `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, and `BACKUP_S3_SECRET_ACCESS_KEY` (see `.env.example`); `backup.sh` then also uploads the dump + `.sha256` checksum to S3-compatible storage (via `mc`, signed python3 PUT, or unsigned curl PUT as a documented last resort). Unset = local-only, unchanged.
- **Restore from backup and verify integrity:**
  ```bash
  DATABASE_URL="postgresql+psycopg://signaldesk:signaldesk_dev_password@localhost:5432/signaldesk" \
    ./infra/scripts/restore.sh ./backups/signaldesk_<TIMESTAMP>.dump
  ```

## 4. Database Primary Down — Replica Promotion Steps
> Automated equivalent: `CONFIRM_PROMOTE=yes ./infra/scripts/promote-replica.sh` verifies `pg_is_in_recovery()`, runs `SELECT pg_promote(wait => true);`, and re-verifies the replica left recovery. The manual steps below remain the fallback/reference.
1. Confirm primary is unreachable and check replica WAL replay status:
   ```bash
   docker compose -f infra/docker-compose.prod.yml exec postgres-replica \
     psql -U signaldesk -d signaldesk -c "SELECT pg_is_in_recovery(), pg_last_wal_replay_lsn();"
   ```
2. Promote the read replica to primary:
   ```bash
   docker compose -f infra/docker-compose.prod.yml exec postgres-replica \
     psql -U signaldesk -d signaldesk -c "SELECT pg_promote(wait => true);"
   ```
3. Point PgBouncer (`infra/pgbouncer/pgbouncer.ini` / `DB_HOST=postgres-replica`) or `DATABASE_URL` to the promoted instance and reload PgBouncer & API containers:
   ```bash
   docker compose -f infra/docker-compose.prod.yml up -d pgbouncer api-1 api-2 worker scheduler
   ```
4. Once the old primary host is repaired, re-initialize it as a standby replica using `pg_basebackup` before re-attaching.

## 5. Temporal Research Workflows & Optional RabbitMQ Broker
Full design, config, and rollback: `docs/temporal-rabbitmq-integration.md`.
- **Temporal (optional, off by default):** `docker compose --profile temporal up -d temporal-postgres temporal temporal-worker`, set `TEMPORAL_ENABLED=true` on api-1/api-2. Endpoints return 503 while disabled; Celery scans are unaffected either way.
- **RabbitMQ (optional broker):** `docker compose --profile messaging up -d rabbitmq`, set `CELERY_BROKER_URL=amqp://…@rabbitmq:5672//` on api/worker/scheduler and restart them. Redis remains cache/locks/DLQ mirror. To roll back, unset `CELERY_BROKER_URL` (falls back to Redis broker) — drain AMQP queues first via Scan Now re-enqueue.
