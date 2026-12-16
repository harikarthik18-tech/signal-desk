#!/usr/bin/env bash
set -euo pipefail

# SignalDesk AI Backup Script
# Supports PostgreSQL (pg_dump custom format) and TiDB/MySQL (mysqldump).
# SQLite is strictly disallowed.
# Usage:
#   DATABASE_URL=mysql+pymysql://... ./backup.sh [backup_dir]
#   DATABASE_URL=postgresql+psycopg://... ./backup.sh [backup_dir]

BACKUP_DIR="${1:-${BACKUP_DIR:-./backups}}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

DB_URL="${DATABASE_URL:-}"
if [ -z "$DB_URL" ]; then
  echo "ERROR: DATABASE_URL must be set." >&2
  exit 1
fi

if [[ "$DB_URL" == sqlite:* ]]; then
  echo "ERROR: SQLite is strictly disabled." >&2
  exit 1
elif [[ "$DB_URL" == mysql* ]]; then
  OUT_FILE="$BACKUP_DIR/signaldesk_${TIMESTAMP}.sql.gz"
  python3 - "$DB_URL" "$OUT_FILE" <<'PY'
import gzip, subprocess, sys
from urllib.parse import urlparse
p = urlparse(sys.argv[1].replace("mysql+pymysql://", "mysql://"))
cmd = [
    "mysqldump",
    f"-h{p.hostname}",
    f"-P{p.port or 4000}",
    f"-u{p.username}",
    f"-p{p.password or ''}",
    "--single-transaction",
    p.path.lstrip("/"),
]
raw = subprocess.check_output(cmd)
with gzip.open(sys.argv[2], "wb") as fh:
    fh.write(raw)
PY
else
  # Strip SQLAlchemy driver suffix (+psycopg / +psycopg2) for pg_dump
  PG_URL="${DB_URL/postgresql+psycopg:\/\//postgresql://}"
  PG_URL="${PG_URL/postgresql+psycopg2:\/\//postgresql://}"
  OUT_FILE="$BACKUP_DIR/signaldesk_${TIMESTAMP}.dump"
  pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$OUT_FILE" "$PG_URL"
fi

(cd "$(dirname "$OUT_FILE")" && sha256sum "$(basename "$OUT_FILE")" > "$(basename "${OUT_FILE}.sha256")")

# Optional offsite upload to S3-compatible storage.
# Enabled only when BACKUP_S3_ENDPOINT and BACKUP_S3_BUCKET are set; when they
# are unset the local-only behaviour above is unchanged.
# Upload method, in order of preference:
#   1. `mc` (MinIO client) if available on PATH.
#   2. Signed (AWS SigV4, path-style) PUT via python3 stdlib if credentials are
#      set (python3 is installed in the backup compose service).
#   3. Unsigned `curl --upload-file` PUT as a last resort — most S3/MinIO
#      servers will reject this with 403 unless the bucket allows anonymous
#      PUT or BACKUP_S3_ENDPOINT is a pre-signed URL endpoint. Prefer 1 or 2.
if [ -n "${BACKUP_S3_ENDPOINT:-}" ] && [ -n "${BACKUP_S3_BUCKET:-}" ]; then
  S3_PREFIX="${BACKUP_S3_PREFIX:-backups}"
  S3_ACCESS_KEY="${BACKUP_S3_ACCESS_KEY_ID:-${MINIO_ROOT_USER:-}}"
  S3_SECRET_KEY="${BACKUP_S3_SECRET_ACCESS_KEY:-${MINIO_ROOT_PASSWORD:-}}"
  for UPLOAD_FILE in "$OUT_FILE" "${OUT_FILE}.sha256"; do
    S3_KEY="${S3_PREFIX}/$(basename "$UPLOAD_FILE")"
    if command -v mc >/dev/null 2>&1 && [ -n "$S3_ACCESS_KEY" ] && [ -n "$S3_SECRET_KEY" ]; then
      mc alias set signaldesk-backup "$BACKUP_S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
      mc cp "$UPLOAD_FILE" "signaldesk-backup/${BACKUP_S3_BUCKET}/${S3_KEY}"
    elif command -v python3 >/dev/null 2>&1 && [ -n "$S3_ACCESS_KEY" ] && [ -n "$S3_SECRET_KEY" ]; then
      BACKUP_S3_ACCESS_KEY_ID="$S3_ACCESS_KEY" BACKUP_S3_SECRET_ACCESS_KEY="$S3_SECRET_KEY" \
        python3 - "$UPLOAD_FILE" "$S3_KEY" <<'PY'
import datetime, hashlib, hmac, os, sys, urllib.parse, urllib.request

file_path, key = sys.argv[1], sys.argv[2]
endpoint = os.environ["BACKUP_S3_ENDPOINT"].rstrip("/")
bucket = os.environ["BACKUP_S3_BUCKET"]
region = os.environ.get("BACKUP_S3_REGION") or "us-east-1"
access = os.environ["BACKUP_S3_ACCESS_KEY_ID"]
secret = os.environ["BACKUP_S3_SECRET_ACCESS_KEY"]
with open(file_path, "rb") as fh:
    data = fh.read()
payload_hash = hashlib.sha256(data).hexdigest()
host = urllib.parse.urlparse(endpoint).netloc
uri = "/" + "/".join(
    urllib.parse.quote(part, safe="-_.~") for part in f"{bucket}/{key}".split("/")
)
now = datetime.datetime.now(datetime.timezone.utc)
amz_date = now.strftime("%Y%m%dT%H%M%SZ")
date_stamp = now.strftime("%Y%m%d")
canonical_headers = f"host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n"
signed_headers = "host;x-amz-content-sha256;x-amz-date"
canonical_request = f"PUT\n{uri}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}"
scope = f"{date_stamp}/{region}/s3/aws4_request"
string_to_sign = (
    f"AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n"
    f"{hashlib.sha256(canonical_request.encode()).hexdigest()}"
)

def _sign(key_bytes, message):
    return hmac.new(key_bytes, message.encode(), hashlib.sha256).digest()

signing_key = _sign(("AWS4" + secret).encode(), date_stamp)
signing_key = _sign(signing_key, region)
signing_key = _sign(signing_key, "s3")
signing_key = _sign(signing_key, "aws4_request")
signature = hmac.new(
    signing_key, string_to_sign.encode(), hashlib.sha256
).hexdigest()
auth = (
    f"AWS4-HMAC-SHA256 Credential={access}/{scope}, "
    f"SignedHeaders={signed_headers}, Signature={signature}"
)
request = urllib.request.Request(
    endpoint + uri,
    data=data,
    method="PUT",
    headers={
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
        "Authorization": auth,
    },
)
with urllib.request.urlopen(request) as response:
    print(f"S3 upload: {key} -> HTTP {response.status}")
PY
    elif command -v curl >/dev/null 2>&1; then
      echo "WARNING: BACKUP_S3_* credentials/mc unavailable; attempting unsigned curl PUT (may be rejected 403)." >&2
      curl --fail --upload-file "$UPLOAD_FILE" \
        "${BACKUP_S3_ENDPOINT%/}/${BACKUP_S3_BUCKET}/${S3_KEY}"
    else
      echo "ERROR: BACKUP_S3_* set but neither mc, python3+credentials, nor curl is available." >&2
      exit 1
    fi
  done
fi

# Optional prune of old backups
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "signaldesk_*.dump*" -o -name "signaldesk_*.sqlite.gz*" \) -mtime "+${RETENTION_DAYS}" -delete

echo "BACKUP_CREATED=$OUT_FILE"
