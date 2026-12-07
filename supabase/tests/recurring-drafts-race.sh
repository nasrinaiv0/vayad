#!/usr/bin/env bash
# Requires a disposable database with the Vayad migrations already installed.
set -euo pipefail
PSQL=(psql -X -v ON_ERROR_STOP=1 -qAt "$@")
output=$(mktemp)
trap 'rm -f "$output"' EXIT

"${PSQL[@]}" <<'SQL'
insert into auth.users values ('73000000-0000-4000-8000-000000000001');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('74000000-0000-4000-8000-000000000001', '73000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"1","unit_price":"10.00"}]');
insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
  values ('73000000-0000-4000-8000-000000000001', '74000000-0000-4000-8000-000000000001', 'weekly', 'UTC', (now() at time zone 'UTC')::date);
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
[ "$("${PSQL[@]}" -c "select count(*) from public.invoice_drafts where owner_id = '73000000-0000-4000-8000-000000000001'")" = 2 ]
[ "$("${PSQL[@]}" -c "select count(*) from public.recurring_draft_runs where owner_id = '73000000-0000-4000-8000-000000000001'")" = 1 ]
echo 'Concurrent runners created exactly one draft for the due rule.'
