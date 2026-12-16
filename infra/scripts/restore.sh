#!/usr/bin/env bash
set -euo pipefail

# SignalDesk AI Restore Script
# Usage:
#   DATABASE_URL=postgresql+psycopg://... ./restore.sh /path/to/signaldesk_....dump
#   DATABASE_URL=sqlite:///./restored.db ./restore.sh /path/to/signaldesk_....sqlite.gz

BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo "ERROR: Backup file argument is required and must exist." >&2
  exit 1
fi

if [ -f "${BACKUP_FILE}.sha256" ]; then
  (cd "$(dirname "$BACKUP_FILE")" && sha256sum -c "$(basename "${BACKUP_FILE}.sha256")")
fi

DB_URL="${DATABASE_URL:-}"
if [ -z "$DB_URL" ]; then
  echo "ERROR: DATABASE_URL must be set." >&2
  exit 1
fi

if [[ "$BACKUP_FILE" == *.sqlite.gz ]] || [[ "$DB_URL" == sqlite:* ]]; then
  echo "ERROR: SQLite is strictly disabled." >&2
  exit 1
elif [[ "$DB_URL" == mysql* ]]; then
  python3 - "$DB_URL" "$BACKUP_FILE" <<'PY'
import gzip, subprocess, sys
from urllib.parse import urlparse
p = urlparse(sys.argv[1].replace("mysql+pymysql://", "mysql://"))
with gzip.open(sys.argv[2], "rb") as fh:
    subprocess.run(
        ["mysql", f"-h{p.hostname}", f"-P{p.port or 4000}", f"-u{p.username}", f"-p{p.password or ''}", p.path.lstrip("/")],
        input=fh.read(),
        check=True,
    )
PY
  echo "RESTORE_OK=$DB_URL"
else
  PG_URL="${DB_URL/postgresql+psycopg:\/\//postgresql://}"
  PG_URL="${PG_URL/postgresql+psycopg2:\/\//postgresql://}"
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PG_URL" "$BACKUP_FILE"
  echo "RESTORE_OK=$PG_URL"
fi
