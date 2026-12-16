#!/bin/sh
# SignalDesk container entrypoint.
# Runs Alembic migrations only when RUN_MIGRATIONS=true (set on exactly one
# API instance in production compose to avoid concurrent migrations), then
# execs the container command so signals/PIDs behave.
set -e

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  echo "entrypoint: RUN_MIGRATIONS=true, running alembic upgrade head"
  alembic upgrade head
fi

exec "$@"
