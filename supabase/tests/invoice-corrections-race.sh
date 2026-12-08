#!/usr/bin/env bash
# Run after the correction proposal on the disposable restored CI database.
set -euo pipefail
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
psql_args=(-X -qAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$@")
workspace=98100000-0000-4000-8000-000000000001
client=98100000-0000-4000-8000-000000000002
invoice=98100000-0000-4000-8000-000000000003
actor=91000000-0000-4000-8000-000000000001
session=92000000-0000-4000-8000-000000000001
first_id=98100000-0000-4000-8000-000000000004
other_id=98100000-0000-4000-8000-000000000005
arguments="'$workspace', '$invoice', '$actor', '$session', 'aal1'"

psql "${psql_args[@]}" <<SQL
insert into public.workspaces(id, name, created_by) values ('$workspace','Synthetic correction race','$actor');
insert into public.workspace_members values ('$workspace','$actor','owner');
insert into public.workspace_clients(id, owner_id, workspace_id, name) values ('$client','$actor','$workspace','Synthetic client');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
  values ('$invoice','$workspace','$client','INV-0001','PHP',10000,current_date,current_date,'{}',repeat('1',64));
insert into vayad_private.workspace_issuance_releases(workspace_id, market, review_reference, expires_at, corrections_enabled)
  values ('$workspace','PH','Synthetic clearance',clock_timestamp() + interval '1 hour',true);
SQL

psql "${psql_args[@]}" > "$scratch/first" <<SQL &
begin;
set local role vayad_invoice_issuer;
select outstanding_after_minor from vayad_private.record_invoice_correction(
  $arguments,'$first_id','credit','PHP',7000,'pricing');
\! touch '$scratch/first-locked'
select pg_sleep(1);
commit;
SQL
first=$!
for attempt in {1..100}; do
  [[ ! -f "$scratch/first-locked" ]] || break
  sleep 0.02
done
test -f "$scratch/first-locked"

if psql "${psql_args[@]}" > "$scratch/other" 2>&1 <<SQL
begin;
set local role vayad_invoice_issuer;
select outstanding_after_minor from vayad_private.record_invoice_correction(
  $arguments,'$other_id','credit','PHP',7000,'pricing');
commit;
SQL
then
  echo 'Concurrent credit exceeded the receivable' >&2
  exit 1
fi
wait "$first"
grep -q '23514' "$scratch/other"
test "$(psql "${psql_args[@]}" -c "select count(*) || ':' || sum(reduction_minor) from vayad_private.invoice_corrections where invoice_id = '$invoice'")" = 1:7000
echo 'Concurrent correction preserved the outstanding balance.'
