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

if [[ "$BACKUP_FILE" == *.sqlite.gz ]] || [[ "$DB_URL" == sqlite:///* ]]; then
  TARGET_PATH="${DB_URL#sqlite:///}"
  mkdir -p "$(dirname "$TARGET_PATH")"
  TMP_RESTORE="${TARGET_PATH}.restoring.$$"
  gzip -dc "$BACKUP_FILE" > "$TMP_RESTORE"
  python3 - "$TMP_RESTORE" "$TARGET_PATH" <<'PY'
import sqlite3, sys
check = sqlite3.connect(sys.argv[1])
res = check.execute("PRAGMA integrity_check;").fetchone()
check.close()
if not res or res[0] != "ok":
    raise SystemExit(f"SQLite integrity_check failed: {res}")
PY
  mv "$TMP_RESTORE" "$TARGET_PATH"
  echo "RESTORE_OK=$TARGET_PATH"
else
  PG_URL="${DB_URL/postgresql+psycopg:\/\//postgresql://}"
  PG_URL="${PG_URL/postgresql+psycopg2:\/\//postgresql://}"
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PG_URL" "$BACKUP_FILE"
  echo "RESTORE_OK=$PG_URL"
fi
