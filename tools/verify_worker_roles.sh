#!/usr/bin/env bash
# Role DDL only in a new cluster. No TCP listener and no inherited connection URI.
set -euo pipefail
export PATH="$(pg_config --bindir):$PATH"
export PGHOST
PGHOST=$(mktemp -d)
export PGUSER=postgres PGPORT=5432
unset PGSERVICE PGSERVICEFILE PGDATABASE PGHOSTADDR PGOPTIONS
initdb -D "$PGHOST/data" -U postgres --auth-local=trust --auth-host=reject >/dev/null
pg_ctl -D "$PGHOST/data" -l "$PGHOST/log" -o "-k $PGHOST -h ''" start
trap 'pg_ctl -D "$PGHOST/data" stop' EXIT
uv run --locked python -m tools.verify_worker_roles

# These roles exist only in this disposable socket-only cluster. Exercise the
# operator's exact psql commands with generated credentials and no shell output.
psql -X -v ON_ERROR_STOP=1 -q -d postgres <<'SQL'
create role vayad_mailbox_api nologin;
create role vayad_follow_up_runner nologin;
create role vayad_store_runner nologin createdb;
create role vayad_deletion_runner nologin;
SQL
provision() {
  local key
  key=$(openssl rand -hex 32)
  printf '%s\n%s\n' "$key" "${key}${2-}" |
    setsid --wait psql -X -q -v "service=$1" -d postgres -f supabase/operations/provision-release-login.psql
}
if provision store 2>/dev/null; then
  echo "The operator script granted an elevated role." >&2
  exit 1
fi
psql -X -q -v ON_ERROR_STOP=1 -d postgres -c 'alter role vayad_store_runner nocreatedb'
if provision store mismatch 2>/dev/null; then
  echo "The operator script accepted a mismatched credential." >&2
  exit 1
fi
for component in mailbox follow-ups deletion store; do
  provision "$component"
done
if provision store 2>/dev/null || provision unknown 2>/dev/null; then
  echo "The operator script admitted an unknown or existing login." >&2
  exit 1
fi
report=$(psql -X -qAt -v ON_ERROR_STOP=1 -d postgres -f supabase/operations/release-access-check.sql)
test "$(grep -c '|scoped$' <<< "$report")" = 4
echo "Disposable release login and membership checks passed."
