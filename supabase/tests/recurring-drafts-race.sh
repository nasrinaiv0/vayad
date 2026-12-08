#!/usr/bin/env bash
# Requires a disposable database with the Vayad migrations already installed.
set -euo pipefail
complete=false
if [ "${1:-}" = "--complete" ]; then
  complete=true
  shift
fi
PSQL=(psql -X -v ON_ERROR_STOP=1 -qAt "$@")
output=$(mktemp)
trap 'rm -f "$output"' EXIT

owner=73000000-0000-4000-8000-000000000001
source=74000000-0000-4000-8000-000000000001
if [ "$complete" = true ]; then
  # Created and validated by tools.verify_draft_storage in the restored database.
  owner=91000000-0000-4000-8000-000000000001
  source=93000000-0000-4000-8000-000000000001
else
  "${PSQL[@]}" <<'SQL'
insert into auth.users values ('73000000-0000-4000-8000-000000000001');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('74000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"1","unit_price":"10.00"}]');
SQL
fi

initial_drafts=$("${PSQL[@]}" -v owner="$owner" <<'SQL'
select count(*) from public.invoice_drafts where owner_id = :'owner';
SQL
)

"${PSQL[@]}" -v owner="$owner" -v source="$source" <<'SQL'
insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
  values (:'owner', :'source', 'weekly', 'UTC', (now() at time zone 'UTC')::date);
SQL

PGAPPNAME=vayad-recurring-lock "${PSQL[@]}" > "$output" <<'SQL' &
begin;
set local role vayad_worker;
select vayad_private.run_recurring_draft_rules(statement_timestamp());
select pg_sleep(1.5);
commit;
SQL
worker=$!
locked=false
for _ in $(seq 1 40); do
  if [ "$("${PSQL[@]}" -c "select exists (select from pg_stat_activity where application_name = 'vayad-recurring-lock' and wait_event = 'PgSleep')")" = t ]; then
    locked=true
    break
  fi
  sleep 0.05
done
[ "$locked" = true ]
second=$("${PSQL[@]}" <<'SQL'
set role vayad_worker;
select vayad_private.run_recurring_draft_rules(statement_timestamp());
SQL
)
wait "$worker"
[ "$(sed -n '1p' "$output")" = 1 ]
[ "$second" = 0 ]
[ "$("${PSQL[@]}" -v owner="$owner" <<'SQL'
select count(*) from public.invoice_drafts where owner_id = :'owner';
SQL
)" = "$((initial_drafts + 1))" ]
[ "$("${PSQL[@]}" -v owner="$owner" <<'SQL'
select count(*) from public.recurring_draft_runs where owner_id = :'owner';
SQL
)" = 1 ]
if [ "$complete" = true ]; then
  [ "$("${PSQL[@]}" -v owner="$owner" <<'SQL'
select count(*) from public.recurring_draft_runs
join public.invoice_draft_snapshots using (draft_id, owner_id)
where owner_id = :'owner' and snapshot #>> '{totals,total}' = '1008.00';
SQL
)" = 1 ]
fi
echo 'Concurrent runners created exactly one draft for the due rule.'
