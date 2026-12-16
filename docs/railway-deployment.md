# Deploying SignalDesk AI to Railway (Production)

SignalDesk AI runs as two Railway services from the same GitHub repository (auto-deploying on push):

## 1. Backend Service (`backend/` root directory)
- **Root Directory**: `backend` (uses [backend/railway.json](../backend/railway.json) and [backend/Dockerfile](../backend/Dockerfile))
- **Healthcheck Path**: `/health`
- **Database**: TiDB Cloud production schema `/signaldesk` (strictly no SQLite)

### Required Backend Environment Variables in Railway
| Variable | Value / Notes |
| --- | --- |
| `APP_ENV` | `production` |
| `RUN_MIGRATIONS` | `true` (runs `alembic upgrade head` automatically on boot) |
| `DATABASE_URL` | `mysql+pymysql://<user>:<password>@<host>:4000/signaldesk` |
| `UPSTASH_REDIS_REST_URL` | Your Upstash REST URL (`https://...upstash.io`) |
| `UPSTASH_REDIS_REST_TOKEN` | Your Upstash token (auto-resolves `rediss://default:<token>@<host>:6379`) |
| `CELERY_TASK_ALWAYS_EAGER` | `true` (if running single API service without a separate Celery worker; set `false` if you deploy a separate `celery` worker service) |
| `JWT_SECRET_KEY` | Strong 64+ char random secret (must not contain `change-me`) |
| `CORS_ORIGINS` | `https://<your-frontend-service>.up.railway.app` |
| `GROQ_API_KEY` | Your Groq API key |
| `TAVILY_API_KEY` | Your Tavily API key |
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Your Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Your Cloudinary API secret |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USERNAME` | Your Gmail address |
| `SMTP_PASSWORD` | Your Gmail App Password |
| `SMTP_FROM` | Your Gmail address |
| `SMTP_USE_TLS` | `true` |

> **Optional Worker Service**: If you want background/scheduled Celery scans separate from the API web service, add a second Railway service pointing to `backend/` with `RUN_MIGRATIONS=false`, `CELERY_TASK_ALWAYS_EAGER=false`, and custom Start Command:
> `celery -A app.workers.celery_app:celery_app worker -Q signaldesk.scans,signaldesk.dlq -l info --concurrency=2`

## 2. Frontend Service (`frontend/` root directory)
- **Root Directory**: `frontend` (uses [frontend/railway.json](../frontend/railway.json) and [frontend/Dockerfile](../frontend/Dockerfile))
- **Healthcheck Path**: `/`

### Required Frontend Environment Variables in Railway
| Variable | Value / Notes |
| --- | --- |
| `VITE_API_BASE_URL` | `https://<your-backend-service>.up.railway.app` (baked at build time via `ARG VITE_API_BASE_URL`) |

> After the frontend deploys, copy its public Railway URL into the backend's `CORS_ORIGINS` variable.
