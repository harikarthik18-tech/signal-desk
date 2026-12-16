#!/usr/bin/env bash
set -euo pipefail

# SignalDesk AI — promote the PostgreSQL read replica to primary.
#
# Automates the pg_promote steps in infra/RUNBOOK.md section 4:
#   1. Verify the replica is still in recovery (pg_is_in_recovery() = true).
#   2. Run SELECT pg_promote(wait => true).
#   3. Verify it is no longer in recovery.
#
# Safety: this is destructive/irreversible for the replica's standby role, so
# it refuses to run unless CONFIRM_PROMOTE=yes is set explicitly:
#   CONFIRM_PROMOTE=yes ./infra/scripts/promote-replica.sh
#
# Optional env overrides:
#   COMPOSE_FILE      (default: infra/docker-compose.prod.yml, relative to CWD;
#                      falls back to ../docker-compose.prod.yml next to this script)
#   REPLICA_SERVICE   (default: postgres-replica)
#   POSTGRES_USER     (default: signaldesk)
#   POSTGRES_DB       (default: signaldesk)

if [ "${CONFIRM_PROMOTE:-}" != "yes" ]; then
  echo "ERROR: refusing to promote without confirmation." >&2
  echo "Re-run with CONFIRM_PROMOTE=yes after confirming the primary is down." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker-compose.prod.yml}"
if [ ! -f "$COMPOSE_FILE" ]; then
  COMPOSE_FILE="$SCRIPT_DIR/../docker-compose.prod.yml"
fi
REPLICA_SERVICE="${REPLICA_SERVICE:-postgres-replica}"
POSTGRES_USER="${POSTGRES_USER:-signaldesk}"
POSTGRES_DB="${POSTGRES_DB:-signaldesk}"

psql_exec() {
  docker compose -f "$COMPOSE_FILE" exec -T "$REPLICA_SERVICE" \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "$1"
}

echo "Checking replica recovery status on $REPLICA_SERVICE..."
IN_RECOVERY="$(psql_exec "SELECT pg_is_in_recovery();")"
case "$IN_RECOVERY" in
  t|true|True|TRUE|1) ;;
  *)
    echo "ERROR: replica is not in recovery (pg_is_in_recovery()='$IN_RECOVERY'); refusing to promote." >&2
    exit 1
    ;;
esac

echo "Promoting replica to primary (pg_promote)..."
psql_exec "SELECT pg_promote(wait => true);"

IN_RECOVERY="$(psql_exec "SELECT pg_is_in_recovery();")"
case "$IN_RECOVERY" in
  f|false|False|FALSE|0) ;;
  *)
    echo "ERROR: promotion unverified; replica still reports pg_is_in_recovery()='$IN_RECOVERY'." >&2
    exit 1
    ;;
esac

echo "Replica promoted to primary."
echo "Next: point PgBouncer/DATABASE_URL at the promoted instance and restart"
echo "      pgbouncer + api-1/api-2 + worker + scheduler (see RUNBOOK section 4)."
