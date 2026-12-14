#!/usr/bin/env bash
# Run only against the disposable CI database, after the quota migration.
set -euo pipefail
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
reservation='vayad_private.reserve_design_attempt'
with_receipts=false
if [[ ${1:-} == --provider-receipts ]]; then
  reservation='status from vayad_private.reserve_design_generation'
  with_receipts=true
  shift
fi
psql_args=(-X -qAt -v ON_ERROR_STOP=1 "$@")
account_a=a1000000-0000-4000-8000-000000000001
account_b=a1000000-0000-4000-8000-000000000002
account_c=a1000000-0000-4000-8000-000000000003

psql "${psql_args[@]}" <<SQL
update vayad_private.design_generation_budget set daily_attempt_limit = 7 where singleton;
set role vayad_design_api;
select $reservation('$account_a');
select $reservation('$account_a');
select $reservation('$account_a');
select $reservation('$account_a');
select $reservation('$account_a');
SQL

race() {
  local first_account=$1 second_account=$2 expected_second=$3 first attempt seen
  rm -f "$scratch/first-reserved"
  psql "${psql_args[@]}" >"$scratch/first" <<SQL &
begin;
set local role vayad_design_api;
select $reservation('$first_account');
\! touch '$scratch/first-reserved'
select pg_sleep(1);
commit;
SQL
  first=$!
  for attempt in {1..100}; do
    [[ ! -f "$scratch/first-reserved" ]] || break
    sleep 0.02
  done
  test -f "$scratch/first-reserved"
  seen=$(psql "${psql_args[@]}" <<SQL
begin;
set local role vayad_design_api;
select $reservation('$second_account');
commit;
SQL
)
  wait "$first"
  [[ $(cat "$scratch/first") == allowed ]]
  [[ $seen == "$expected_second" ]]
}

race "$account_a" "$account_a" account_limit
race "$account_b" "$account_c" service_limit
[[ $(psql "${psql_args[@]}" -c 'select count(*) from vayad_private.design_generation_attempts') == 7 ]]
if $with_receipts; then
  [[ $(psql "${psql_args[@]}" -c 'select count(*) from vayad_private.design_provider_outcomes') == 7 ]]
  psql "${psql_args[@]}" -c 'delete from vayad_private.design_provider_outcomes'
fi
psql "${psql_args[@]}" <<SQL
delete from vayad_private.design_generation_attempts;
update vayad_private.design_generation_budget set daily_attempt_limit = null where singleton;
SQL
echo 'Concurrent workers enforced the shared account and provider budgets.'
