#!/usr/bin/env bash
set -euo pipefail

# SignalDesk AI Backup Script
# Supports PostgreSQL (pg_dump custom format) and SQLite (consistent .backup).
# Usage:
#   DATABASE_URL=postgresql+psycopg://... ./backup.sh [backup_dir]
#   DATABASE_URL=sqlite:///./signaldesk_dev.db ./backup.sh [backup_dir]

BACKUP_DIR="${1:-${BACKUP_DIR:-./backups}}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

DB_URL="${DATABASE_URL:-}"
if [ -z "$DB_URL" ]; then
  echo "ERROR: DATABASE_URL must be set." >&2
  exit 1
fi

if [[ "$DB_URL" == sqlite:///* ]]; then
  SQLITE_PATH="${DB_URL#sqlite:///}"
  if [ ! -f "$SQLITE_PATH" ]; then
    echo "ERROR: SQLite file not found: $SQLITE_PATH" >&2
    exit 1
  fi
  OUT_FILE="$BACKUP_DIR/signaldesk_${TIMESTAMP}.sqlite.gz"
  TMP_COPY="$BACKUP_DIR/.tmp_${TIMESTAMP}.sqlite"
  python3 - "$SQLITE_PATH" "$TMP_COPY" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
dst.close()
src.close()
PY
  gzip -c "$TMP_COPY" > "$OUT_FILE"
  rm -f "$TMP_COPY"
else
  # Strip SQLAlchemy driver suffix (+psycopg / +psycopg2) for pg_dump
  PG_URL="${DB_URL/postgresql+psycopg:\/\//postgresql://}"
  PG_URL="${PG_URL/postgresql+psycopg2:\/\//postgresql://}"
  OUT_FILE="$BACKUP_DIR/signaldesk_${TIMESTAMP}.dump"
  pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$OUT_FILE" "$PG_URL"
fi

(cd "$(dirname "$OUT_FILE")" && sha256sum "$(basename "$OUT_FILE")" > "$(basename "${OUT_FILE}.sha256")")

# Optional prune of old backups
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "signaldesk_*.dump*" -o -name "signaldesk_*.sqlite.gz*" \) -mtime "+${RETENTION_DAYS}" -delete

echo "BACKUP_CREATED=$OUT_FILE"
