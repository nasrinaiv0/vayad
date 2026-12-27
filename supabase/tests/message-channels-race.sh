#!/usr/bin/env bash
# Two runs at once, in a disposable database with the Vayad migrations installed: one message goes out once.
set -euo pipefail
PSQL=(psql -X -v ON_ERROR_STOP=1 -qAt "$@")
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
person=7a000000-0000-4000-8000-000000000001

"${PSQL[@]}" -v person="$person" <<'SQL'
begin;
select set_config('vayad.zone', (select name from pg_timezone_names where name ~ '^Etc/GMT[+-][0-9]+$' and extract(hour from now() at time zone name) = 12 order by name limit 1), true) \g /dev/null
insert into auth.users(id, email, created_at) values (:'person', 'race@example.test', now());
insert into auth.sessions(id, user_id, aal) values (:'person', :'person', 'aal1');
insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (:'person', 'annual', now() - interval '1 day', now() + interval '1 year');
insert into public.business_profiles(owner_id, profile) values (:'person', '{"schemaVersion":1,"use":"business","name":"Luna Studio"}');
insert into public.workspace_clients(id, owner_id, name) select md5('race client ' || n)::uuid, :'person', 'Race ' || n from generate_series(1, 2) n;
insert into vayad_private.message_accounts(id, owner_id, channel, provider, name, address, credential, waiting)
  values (md5('race account')::uuid, :'person', 'telegram', 'telegram', 'Luna', '@luna_bot', decode(repeat('ab', 40), 'hex'), false);
insert into vayad_private.message_agreements(id, owner_id, client_id, channel, sender, reaches, token_digest, state, time_zone, wording, agreed_at)
  select md5('race yes ' || n)::uuid, :'person', md5('race client ' || n)::uuid, 'telegram', '@luna_bot', '77' || n, sha256(convert_to('race ' || n, 'UTF8')), 'agreed', current_setting('vayad.zone'), 'v1', now()
    from generate_series(1, 2) n;
-- Two invoices of one client, each with a reminder that is due now, and one of another client.
select vayad_private.persist_complete_draft(:'person', :'person', 'aal1', md5('race invoice ' || n)::uuid, jsonb_build_object('version', 1, 'totals', '{"total":"10.00"}'::jsonb,
  'content', jsonb_build_object('client_name', 'Race ' || (n + 1) / 2, 'draft_number', 'RACE-' || n, 'payment_terms_days', 30, 'customer', '{"email":""}'::jsonb, 'invoice',
    '{"currency":"PHP","issue_date":"2026-12-01","due_date":"2026-12-31","items":[{"quantity":"1","unit_price":"10.00"}]}'::jsonb))) from generate_series(1, 3) n \g /dev/null
select vayad_private.start_message_plan(:'person', :'person', 'aal1', md5('race plan ' || n)::uuid, md5('race invoice ' || n)::uuid, current_setting('vayad.zone'),
  jsonb_build_array(jsonb_build_object('send_on', (now() at time zone current_setting('vayad.zone'))::date, 'channel', 'telegram', 'words', 'Hello'))) from generate_series(1, 3) n \g /dev/null
insert into vayad_private.message_approvals(plan_id, owner_id, client_id, positions, wording, digest)
  select m.id, m.owner_id, vayad_private.message_plan_client(m.id), '{1}', 'v1', vayad_private.message_fingerprint(m.id, 'v1') from vayad_private.message_plans m where m.owner_id = :'person';
commit;
SQL

# Each run takes and decides until nothing is left, the way the job does.
for run in 1 2 3 4; do
  "${PSQL[@]}" > "$out/$run" <<'SQL' &
set role vayad_message_runner;
create temp table mine(send text);
do $$
declare t record; going jsonb;
begin
  for turn in 1..6 loop
    select * into t from vayad_private.take_message('{telegram}', 'v1');
    commit;
    if t.plan_id is not null then
      perform pg_sleep(0.05);
      going := vayad_private.decide_message(t.plan_id, t.lease, t.position, '{telegram}', 'v1');
      commit;
      if going is not null then insert into mine values (going->>'to'); end if;
    end if;
    perform pg_sleep(0.02);
  end loop;
end $$;
select send from mine;
SQL
done
wait
result=$(sort "$out"/* | tr '\n' ' ')
"${PSQL[@]}" -v person="$person" <<< "delete from auth.users where id = :'person';"
if [ "$result" != "771 772 " ]; then
  echo "Expected one message for each client, got: $result" >&2
  exit 1
fi
echo "Two runs at once send each message once, and one a day to each client."
