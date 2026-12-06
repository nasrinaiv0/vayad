#!/usr/bin/env bash
# Two concurrent sessions claim from the same queue: SKIP LOCKED must hand each job to
# exactly one worker. Usage: automation-race.sh <psql args...> (database already migrated).
set -euo pipefail
PSQL=(psql -X -v ON_ERROR_STOP=1 -q "$@")
"${PSQL[@]}" <<'SQL'
insert into auth.users(id) values ('a0000000-0000-4000-8000-00000000000a') on conflict do nothing;
insert into public.workspaces(id, name, created_by) values ('aaaaaaaa-0000-4000-8000-0000000000ff', 'Race', 'a0000000-0000-4000-8000-00000000000a');
insert into public.workspace_clients(id, owner_id, workspace_id, name) values ('ca000000-0000-4000-8000-0000000000ff', 'a0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-0000000000ff', 'Race client');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
  values ('1a000000-0000-4000-8000-0000000000ff', 'aaaaaaaa-0000-4000-8000-0000000000ff', 'ca000000-0000-4000-8000-0000000000ff', 'INV-0001', 'PHP', 100, '2027-01-01', '2027-01-20', '{}', repeat('f', 64));
insert into public.email_connections(id, workspace_id, provider, sender) values ('e0000000-0000-4000-8000-0000000000ff', 'aaaaaaaa-0000-4000-8000-0000000000ff', 'fake', 'r@example.test');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values ('rv_ffffffffffffffffffffffff', 'aaaaaaaa-0000-4000-8000-0000000000ff', '{}', repeat('f', 64), 'a0000000-0000-4000-8000-00000000000a');
insert into public.automation_assignments(id, workspace_id, invoice_id, rule_version_id, connection_id) values ('a5000000-0000-4000-8000-0000000000ff', 'aaaaaaaa-0000-4000-8000-0000000000ff', '1a000000-0000-4000-8000-0000000000ff', 'rv_ffffffffffffffffffffffff', 'e0000000-0000-4000-8000-0000000000ff');
insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key)
  select 'aaaaaaaa-0000-4000-8000-0000000000ff', '1a000000-0000-4000-8000-0000000000ff', 'a5000000-0000-4000-8000-0000000000ff', 'rv_ffffffffffffffffffffffff', 0, '2027-01-01', 'x', encode(sha256(g::text::bytea), 'hex')
  from generate_series(1, 40) g;
SQL
claim() { # worker name -> claimed ids, holding the transaction open so the other worker races it
  "${PSQL[@]}" -At <<SQL
begin;
set local role vayad_worker;
select id from vayad_private.claim_jobs('$1', '2027-02-01 00:00+00', interval '5 minutes', 25);
select pg_sleep(1.5);
commit;
SQL
}
claim w1 > /tmp/vayad-race-w1 & first=$!
claim w2 > /tmp/vayad-race-w2 & second=$!
wait "$first" "$second"
w1=$(grep -c . /tmp/vayad-race-w1 || true); w2=$(grep -c . /tmp/vayad-race-w2 || true)
dup=$(sort /tmp/vayad-race-w1 /tmp/vayad-race-w2 | uniq -d | grep -c . || true)
echo "worker1 claimed $w1, worker2 claimed $w2, duplicates $dup"
test "$dup" -eq 0 && test $((w1 + w2)) -eq 40 && test "$w1" -gt 0 && test "$w2" -gt 0
"${PSQL[@]}" -c "delete from public.automation_jobs where workspace_id = 'aaaaaaaa-0000-4000-8000-0000000000ff'"
