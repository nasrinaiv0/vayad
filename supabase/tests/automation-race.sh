#!/usr/bin/env bash
# Two-session concurrency tests on a disposable, migrated PostgreSQL (CI draft-isolation job).
# Usage: automation-race.sh <psql connection args...>
#   1. Due-job claim: SKIP LOCKED hands each job to exactly one worker.
#   2. Expired-lease recovery: each crashed lease is recovered by exactly one worker, and
#      dispatch_pending jobs stay dispatch_pending so the provider is checked before any resend.
#   3. Invoice numbering: concurrent issuers get distinct, contiguous numbers; a rolled-back
#      allocation is reused instead of leaving a gap.
#   4. Webhook replay: the same provider event delivered twice at once credits the invoice once.
set -euo pipefail
PSQL=(psql -X -v ON_ERROR_STOP=1 -q "$@")
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
WS=aaaaaaaa-0000-4000-8000-0000000000ff
OWNER=a0000000-0000-4000-8000-00000000000a
fail() { echo "FAIL: $*" >&2; exit 1; }
sql() { "${PSQL[@]}" -At -c "$1"; }
wait_for() { # condition SQL returning t, description -> waits up to 10 s
  for _ in $(seq 200); do
    [ "$(sql "$1")" = t ] && return 0
    sleep 0.05
  done
  fail "timed out waiting for $2"
}
sleeping() { echo "select exists (select from pg_stat_activity where application_name = '$1' and wait_event = 'PgSleep')"; }
blocked() { echo "select exists (select from pg_stat_activity where application_name = '$1' and wait_event_type = 'Lock')"; }

"${PSQL[@]}" <<SQL
insert into auth.users(id) values ('$OWNER') on conflict do nothing;
insert into public.workspaces(id, name, created_by) values ('$WS', 'Race', '$OWNER');
insert into public.workspace_members values ('$WS', '$OWNER', 'owner');
insert into public.workspace_clients(id, owner_id, workspace_id, name) values ('ca000000-0000-4000-8000-0000000000ff', '$OWNER', '$WS', 'Race client');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
  values ('1a000000-0000-4000-8000-0000000000ff', '$WS', 'ca000000-0000-4000-8000-0000000000ff', 'INV-0000', 'PHP', 100, '2027-01-01', '2027-01-20', '{}', repeat('f', 64));
insert into public.email_connections(id, workspace_id, provider, sender) values ('e0000000-0000-4000-8000-0000000000ff', '$WS', 'fake', 'r@example.test');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values ('rv_ffffffffffffffffffffffff', '$WS', '{}', repeat('f', 64), '$OWNER');
insert into public.automation_assignments(id, workspace_id, invoice_id, rule_version_id, connection_id) values ('a5000000-0000-4000-8000-0000000000ff', '$WS', '1a000000-0000-4000-8000-0000000000ff', 'rv_ffffffffffffffffffffffff', 'e0000000-0000-4000-8000-0000000000ff');
SQL

jobs_sql() { # count, state, salt -> insert statement
  local lease="null, null"
  if [ "$2" != scheduled ]; then lease="'crashed', '2027-01-01 00:05+00'"; fi
  echo "insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key, state, lease_owner, lease_until)
    select '$WS', '1a000000-0000-4000-8000-0000000000ff', 'a5000000-0000-4000-8000-0000000000ff', 'rv_ffffffffffffffffffffffff', 0, '2027-01-01', 'x', encode(sha256(('$3' || g)::bytea), 'hex'), '$2', $lease
    from generate_series(1, $1) g"
}
claim() { # worker name, limit -> claimed ids; holds the transaction open so the other worker races it
  "${PSQL[@]}" -At <<SQL
begin;
set local role vayad_worker;
select id from vayad_private.claim_jobs('$1', '2027-02-01 00:00+00', interval '5 minutes', $2);
select pg_sleep(1.5);
commit;
SQL
}
race_claim() { # expected total -> prints counts, checks no duplicates and both workers progressed
  claim w1 "$2" > "$OUT/w1" & local a=$!
  claim w2 "$2" > "$OUT/w2" & local b=$!
  wait "$a" "$b"
  local n1 n2 dup
  n1=$(grep -c . "$OUT/w1" || true); n2=$(grep -c . "$OUT/w2" || true)
  dup=$(sort "$OUT/w1" "$OUT/w2" | uniq -d | grep -c . || true)
  echo "  worker1 claimed $n1, worker2 claimed $n2, duplicates $dup"
  [ "$dup" -eq 0 ] || fail "a job was claimed by both workers"
  [ $((n1 + n2)) -eq "$1" ] || fail "expected $1 claims, got $((n1 + n2))"
  [ "$n1" -gt 0 ] && [ "$n2" -gt 0 ] || fail "one worker was starved"
}

echo "1. Due-job claim race (40 jobs, two workers)"
sql "$(jobs_sql 40 scheduled due)" >/dev/null
race_claim 40 25
sql "delete from public.automation_jobs where workspace_id = '$WS'" >/dev/null

echo "2. Expired-lease recovery race (12 leased + 8 dispatch_pending after a crash)"
sql "$(jobs_sql 12 leased lease)" >/dev/null
sql "$(jobs_sql 8 dispatch_pending pending)" >/dev/null
race_claim 20 15
summary=$(sql "select count(*) filter (where state = 'leased'), count(*) filter (where state = 'dispatch_pending'),
  count(*) filter (where lease_owner in ('w1', 'w2') and reason = 'lease recovered' and lease_until = '2027-02-01 00:05+00')
  from public.automation_jobs where workspace_id = '$WS'")
echo "  leased|dispatch_pending|recovered = $summary"
[ "$summary" = "12|8|20" ] || fail "lease recovery changed states or missed jobs ($summary)"
sql "delete from public.automation_jobs where workspace_id = '$WS'" >/dev/null

echo "3. Concurrent invoice numbering (two issuers x 25, then a rolled-back allocation)"
allocate() { # issuer label -> allocated numbers, one short transaction each
  { echo "set role authenticated; select set_config('request.jwt.claim.sub', '$OWNER', false);"
    for _ in $(seq 25); do
      echo "begin; select vayad_private.allocate_invoice_number('$WS'); select pg_sleep(0.01); commit;"
    done; } | "${PSQL[@]}" -At | grep '^INV-' || true
}
allocate i1 > "$OUT/n1" & a=$!
allocate i2 > "$OUT/n2" & b=$!
wait "$a" "$b"
sort "$OUT/n1" "$OUT/n2" > "$OUT/all"
seq -f 'INV-%04g' 1 50 > "$OUT/expected"
echo "  issuer1 $(grep -c . "$OUT/n1"), issuer2 $(grep -c . "$OUT/n2"), distinct $(sort -u "$OUT/all" | grep -c .)"
grep -q . "$OUT/n1" && grep -q . "$OUT/n2" || fail "one issuer allocated nothing"
cmp -s "$OUT/all" "$OUT/expected" || fail "numbers are not exactly INV-0001..INV-0050: $(diff "$OUT/all" "$OUT/expected" | head -5 | tr '\n' ' ')"
# Issuer 1 allocates and aborts while holding the counter; issuer 2 waits and gets that number.
PGAPPNAME=vayad-abort "${PSQL[@]}" -At > "$OUT/aborted" <<SQL &
set role authenticated; select set_config('request.jwt.claim.sub', '$OWNER', false);
begin; select vayad_private.allocate_invoice_number('$WS'); select pg_sleep(2); rollback;
SQL
a=$!
wait_for "$(sleeping vayad-abort)" "issuer 1 to hold the counter"
PGAPPNAME=vayad-next "${PSQL[@]}" -At > "$OUT/after" <<SQL &
set role authenticated; select set_config('request.jwt.claim.sub', '$OWNER', false);
select vayad_private.allocate_invoice_number('$WS');
SQL
b=$!
wait_for "$(blocked vayad-next)" "issuer 2 to queue behind issuer 1"
wait "$a" "$b"
aborted=$(grep '^INV-' "$OUT/aborted"); after=$(grep '^INV-' "$OUT/after")
echo "  aborted transaction held $aborted; waiting issuer received $after"
[ "$aborted" = INV-0051 ] && [ "$after" = INV-0051 ] || fail "rolled-back number was not reused ($aborted / $after)"

echo "4. Same webhook event delivered twice at once"
deliver() { # application name -> webhook handler transaction: dedupe on the event id, credit once
  PGAPPNAME=$1 "${PSQL[@]}" -At 2>&1 <<SQL
begin;
set local role vayad_worker;
do \$\$
declare won int;
begin
  insert into public.payment_events(provider, event_id, workspace_id, type, outcome)
  values ('fake', 'evt_race', '$WS', 'payment.paid', 'applied') on conflict do nothing;
  get diagnostics won = row_count;
  if won = 1 then
    perform pg_sleep(1); -- keep the winning transaction open while the replay arrives
    insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor)
    values ('pay_race', '$WS', '1a000000-0000-4000-8000-0000000000ff', 'paid', 100);
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('$WS', '1a000000-0000-4000-8000-0000000000ff', 'pay_race', 'payment', 100);
  end if;
  raise notice 'applied=%', won;
end \$\$;
commit;
SQL
}
# The replay arrives while the first delivery's transaction is still open: it must wait on the
# uncommitted event row and then apply nothing.
deliver vayad-deliver-1 > "$OUT/d1" & a=$!
wait_for "$(sleeping vayad-deliver-1)" "the first delivery to hold the event"
deliver vayad-deliver-2 > "$OUT/d2" & b=$!
wait_for "$(blocked vayad-deliver-2)" "the replay to wait on the first delivery"
wait "$a" "$b"
outcomes="$(grep -o 'applied=[01]' "$OUT/d1") $(grep -o 'applied=[01]' "$OUT/d2")"
ledger=$(sql "select (select count(*) from public.payment_events where event_id = 'evt_race'),
  (select count(*) from public.payment_allocations where payment_id = 'pay_race'),
  (select coalesce(sum(amount_minor), 0) from public.payment_allocations where invoice_id = '1a000000-0000-4000-8000-0000000000ff')")
echo "  deliveries: $outcomes; events|allocations|credited = $ledger"
[ "$outcomes" = "applied=1 applied=0" ] || fail "expected the first delivery to apply and the replay not to ($outcomes)"
[ "$ledger" = "1|1|100" ] || fail "replay double-credited the invoice ($ledger)"

echo "All concurrency checks passed"
