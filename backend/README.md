# SignalDesk AI — Backend

FastAPI + SQLAlchemy + Alembic + Celery backend API and worker service for SignalDesk AI.

## Setup & Installation

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

For quick local development without PostgreSQL, leave `DATABASE_URL` unset (defaults to `sqlite:///./signaldesk_dev.db`) or set `DATABASE_URL=sqlite:///./signaldesk_dev.db` in `backend/.env`.

## Database Migrations

```bash
cd backend
alembic upgrade head
```

## Run the API Server

```bash
cd backend
uvicorn app.main:app --reload
```

- API root: `http://127.0.0.1:8000`
- Interactive Swagger docs: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`

## Run Background Workers (Optional)

```bash
cd backend
celery -A app.workers.celery_app:celery_app worker -Q signaldesk.scans,signaldesk.dlq -l info
python -m app.workers.scheduler
```

## Run Tests

```bash
cd backend
pytest -v
```
