#!/usr/bin/env bash
# Role DDL only in a new cluster. No TCP listener and no inherited connection URI.
set -euo pipefail
export PATH="$(pg_config --bindir):$PATH"
export PGHOST
PGHOST=$(mktemp -d)
export PGUSER=postgres PGPORT=5432
unset PGSERVICE PGSERVICEFILE PGDATABASE
initdb -D "$PGHOST/data" -U postgres --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -h ''" start
trap 'pg_ctl -D "$PGHOST/data" stop' EXIT
uv run --locked python -m tools.verify_worker_roles
