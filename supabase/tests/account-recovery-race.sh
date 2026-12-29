#!/usr/bin/env bash
# Disposable database only. Keep the first transaction open until the second
# connection really is waiting. A timing delay alone can miss both races.
set -euo pipefail
first=abdc0000-0000-4000-8000-000000000001
second=abdc0000-0000-4000-8000-000000000002
member=abdc0000-0000-4000-8000-000000000003
business=abdc0000-0000-4000-8000-000000000004
db=(psql -XqAt -v ON_ERROR_STOP=1 -v first="$first" -v second="$second" -v member="$member" -v business="$business" "$@")
"${db[@]}" <<'SQL'
begin;
do $$ begin
  if exists (select from vayad_private.privacy_cases where delete_at is not null)
    or exists (select from vayad_private.deletion_worker_state where last_run_at is not null) then
    raise exception 'The race requires an unused test queue';
  end if;
end $$;
insert into auth.users(id) values (:'first'),(:'second'),(:'member');
insert into auth.sessions(id,user_id,aal) values (:'first',:'first','aal1'),(:'second',:'second','aal1');
insert into public.workspaces(id,name,created_by) values (:'business','Two owners',:'first');
insert into public.workspace_members(workspace_id,user_id,role)
  values (:'business',:'first','owner'),(:'business',:'second','owner'),(:'business',:'member','member');
insert into public.workspace_clients(workspace_id,owner_id,name) values (:'business',:'first','Shared client');
set local role vayad_deletion_runner;
select vayad_private.claim_due_deletion() \g /dev/null
commit;
SQL

# psql reads one command at a time. A result on its pipe proves that all
# preceding commands have executed, without committing the open transaction.
coproc primary { "${db[@]}"; }
send_primary() { printf '%s\n' "$1" >&"${primary[1]}"; }
receive_primary() { read -r -t 10 "$1" <&"${primary[0]}"; }
wait_for_peer() {
  "${db[@]}" <<'SQL'
do $$
declare deadline timestamptz := clock_timestamp() + interval '5 seconds';
begin
  loop
    perform pg_stat_clear_snapshot();
    exit when exists (select from pg_stat_activity where datname = current_database()
      and application_name = 'recovery-peer' and wait_event_type = 'Lock');
    if clock_timestamp() > deadline then raise exception 'Concurrent operation did not wait'; end if;
    perform pg_sleep(0.01);
  end loop;
end $$;
SQL
}

session_sql() {
  printf "set local role authenticated; set local request.jwt.claim.sub = '%s'; set local request.jwt.claims = '{\"role\":\"authenticated\",\"is_anonymous\":false,\"session_id\":\"%s\",\"aal\":\"aal1\"}';" "$1" "$1"
}
schedule="select public.schedule_account_deletion()->>'request_id';"
send_primary "begin; $(session_sql "$first") $schedule"
receive_primary request
PGAPPNAME=recovery-peer "${db[@]}" <<SQL &
begin;
$(session_sql "$first")
do \$\$ begin
  if public.schedule_account_deletion()->>'request_id' is distinct from '$request' then
    raise exception 'Concurrent scheduling replaced the first request';
  end if;
end \$\$;
commit;
SQL
peer=$!
wait_for_peer
send_primary "commit;"
wait "$peer"
other=$("${db[@]}" -c "begin; $(session_sql "$second") $schedule commit;")
"${db[@]}" -v request="$request" -v other="$other" <<'SQL'
update vayad_private.privacy_cases set delete_at = now() - interval '2 minutes' where request_id = :'request';
update vayad_private.privacy_cases set delete_at = now() - interval '1 minute' where request_id = :'other';
SQL

# The second worker must skip the locked row, even while the first heartbeat
# is uncommitted. Compare both lease tokens and ensure no more work is visible.
claim="select job->>'request_id',job->>'lease' from (select vayad_private.claim_due_deletion() job) q;"
send_primary "begin; set local role vayad_deletion_runner; $claim"
receive_primary claimed
[[ ${claimed%|*} == "$request" ]]
another=$("${db[@]}" -c "set statement_timeout='3s'; set role vayad_deletion_runner; $claim")
[[ ${another%|*} == "$other" && ${claimed#*|} != "${another#*|}" ]]
send_primary "commit; begin; set local role vayad_deletion_runner;
  select vayad_private.claim_due_deletion() is null;
  select vayad_private.finish_due_deletion('$request','${claimed#*|}',null);"
receive_primary empty
receive_primary erased
[[ $empty == t && $erased == t ]]

# Both were owners at claim time. After the first deletion, the second has
# to remain an owner for the other member and the shared client.
PGAPPNAME=recovery-peer "${db[@]}" <<SQL &
set role vayad_deletion_runner;
do \$\$ begin
  if vayad_private.finish_due_deletion('$other','${another#*|}',null) is distinct from false then
    raise exception 'A concurrent deletion left a member without an owner';
  end if;
end \$\$;
SQL
peer=$!
wait_for_peer
send_primary "commit; select 1;"
receive_primary finished
wait "$peer"
send_primary '\q'
"${db[@]}" -v request="$request" -v other="$other" <<'SQL'
select (not exists (select from auth.users where id = :'first')
    and exists (select from public.workspace_members where workspace_id = :'business' and user_id = :'second' and role = 'owner')
    and exists (select from public.workspace_members where workspace_id = :'business' and user_id = :'member')
    and exists (select from public.workspace_clients where workspace_id = :'business' and owner_id is null)) as preserved \gset
\if :preserved
\else
  do $$ begin raise exception 'Shared client or workspace membership lost'; end $$;
\endif
begin;
delete from public.privacy_requests where id in (:'request',:'other');
delete from public.workspaces where id = :'business';
delete from auth.users where id in (:'second',:'member');
update vayad_private.deletion_worker_state set last_run_at = null;
commit;
SQL
echo "Concurrent schedules shared one deadline, two jobs took different requests, and the final owner stayed."
