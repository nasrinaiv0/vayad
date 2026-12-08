#!/usr/bin/env bash
# Run on the disposable CI database after the issuance migration.
set -euo pipefail
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
psql_args=(-X -qAt -v ON_ERROR_STOP=1 "$@")
workspace=92000000-0000-4000-8000-000000000010
client=93000000-0000-4000-8000-000000000010
actor=91000000-0000-4000-8000-000000000010
invoice=94000000-0000-4000-8000-000000000010
arguments="'$workspace', '$client', '$actor', '$invoice'"

psql "${psql_args[@]}" <<SQL
insert into auth.users(id) values ('$actor');
insert into public.workspaces(id, name, created_by) values ('$workspace', 'Issuance race', '$actor');
insert into public.workspace_members values ('$workspace', '$actor', 'admin');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email)
  values ('$client', '$actor', '$workspace', 'Fixture client', 'race@example.test');
insert into public.invoice_sequences(workspace_id) values ('$workspace');
insert into vayad_private.workspace_issuance_releases(workspace_id, market, review_reference, expires_at)
  values ('$workspace', 'PH', 'Fictional test clearance', clock_timestamp() + interval '1 hour');
SQL

(
psql "${psql_args[@]}" >"$scratch/first" <<SQL
begin;
set local role vayad_invoice_issuer;
select vayad_private.persist_issued_invoice($arguments, jsonb_build_object(
    'number', 'INV-0001', 'workspace_id', '$workspace', 'client_id', '$client',
    'draft', '{"currency":"JPY","issue_date":"2026-12-07","due_date":"2026-12-27"}'::jsonb,
    'totals', '{"currency":"JPY","total":"120"}'::jsonb,
    'issued_at', '2026-12-07T09:00:00Z'
  )::text, 120);
\! touch '$scratch/first-locked'
select pg_sleep(1);
commit;
SQL
) &
first=$!

for attempt in {1..50}; do
  [[ ! -f "$scratch/first-locked" ]] || break
  sleep 0.02
done
test -f "$scratch/first-locked"

seen=$(psql "${psql_args[@]}" <<SQL
begin;
set local role vayad_invoice_issuer;
select next_value || ':' || existing_number
  from vayad_private.lock_invoice_issuance($arguments);
commit;
SQL
)
wait "$first"
[[ $seen == 2:INV-0001 ]]
[[ $(psql "${psql_args[@]}" -c "select count(*) from public.invoices where id = '$invoice'") == 1 ]]
[[ $(psql "${psql_args[@]}" -c "select count(*) from public.audit_events where detail->>'invoice_id' = '$invoice'") == 1 ]]
echo 'Concurrent issuance retried the same invoice with one number and one audit event.'
