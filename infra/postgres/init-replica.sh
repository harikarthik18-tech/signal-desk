#!/usr/bin/env bash
set -euo pipefail

PRIMARY_HOST="${POSTGRES_PRIMARY_HOST:-postgres-primary}"
PRIMARY_PORT="${POSTGRES_PRIMARY_PORT:-5432}"
REPLICATION_USER="${POSTGRES_REPLICATION_USER:-replicator}"
export PGPASSWORD="${POSTGRES_REPLICATION_PASSWORD:-replicator_dev_password}"

if [ ! -s "$PGDATA/PG_VERSION" ]; then
  until pg_isready -h "$PRIMARY_HOST" -p "$PRIMARY_PORT" -U "${POSTGRES_USER:-signaldesk}"; do
    echo "Waiting for PostgreSQL primary at $PRIMARY_HOST:$PRIMARY_PORT..."
    sleep 2
  done

  rm -rf "${PGDATA:?}/"*
  pg_basebackup -h "$PRIMARY_HOST" -p "$PRIMARY_PORT" -U "$REPLICATION_USER" \
    -D "$PGDATA" -Fp -Xs -P -R -S replica_slot_1
  chmod 0700 "$PGDATA"
fi

exec docker-entrypoint.sh postgres -c hot_standby=on
