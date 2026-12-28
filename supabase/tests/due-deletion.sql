-- Disposable only. Simulate the passage of time by moving only the synthetic schedules.
begin;
create function pg_temp.must(ok boolean, problem text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%', problem; end if; end $$;
create function pg_temp.key(n integer) returns uuid language sql as $$
  select ('abdf0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.blocked(cmd text) returns boolean language plpgsql as $$
begin execute cmd; return false; exception when object_not_in_prerequisite_state then return true; end $$;

-- The only new authority is six queue calls. Raw data, the manual override and the browser roles stay separate.
do $$
declare
  runner constant text := 'vayad_deletion_runner';
  allowed constant text[] := array['claim_due_deletion','due_apple_grant','due_mailboxes','due_message_accounts',
    'fail_due_deletion','finish_due_deletion'];
begin
  perform pg_temp.must(exists (select from pg_roles where rolname = runner and not (rolcanlogin or rolsuper or
    rolcreatedb or rolcreaterole or rolbypassrls or rolreplication)), 'Missing or unsafe job role');
  perform pg_temp.must((select count(*) = 6 and bool_and(p.proname = any(allowed) and p.prosecdef
    and p.proconfig = array['search_path=""'] and not has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('vayad_privacy_reviewer', p.oid, 'execute'))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','vayad_private')
      and has_function_privilege(runner, p.oid, 'execute')), 'Job privileges overlap another role');
  perform pg_temp.must(not exists (select from pg_class t join pg_namespace n on n.oid = t.relnamespace
    where n.nspname in ('public','vayad_private','auth') and t.relkind in ('r','v')
      and has_table_privilege(runner,t.oid,'select,insert,update,delete,truncate,references,trigger')), 'The job can use a table');
  perform pg_temp.must(not exists (select from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public','vayad_private') and p.proname in ('account_deletion_status','schedule_account_deletion','reactivate_account')
      and (not has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))),
    'Incorrect Data API access');
end $$;

-- A transaction-local synthetic login has exactly the job membership. It
-- must select its runner role inside each transaction, even on a pooled login.
create role recovery_fixture_job login noinherit;
grant vayad_deletion_runner to recovery_fixture_job with admin false, inherit false, set true;
set local session authorization recovery_fixture_job;
do $$ begin
  begin
    perform vayad_private.claim_due_deletion();
    raise exception 'The login could poll without selecting its role';
  exception when insufficient_privilege then null; end;
end $$;
set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.claim_due_deletion() is null, 'The scoped login could not poll');
reset role;
reset session authorization;

insert into auth.users(id, email) select pg_temp.key(n), 'due-' || n || '@example.test' from generate_series(1, 6) n;
insert into auth.sessions(id, user_id, aal) select pg_temp.key(n), pg_temp.key(n), 'aal1' from generate_series(1, 5) n;
insert into auth.identities(provider_id, user_id, provider) values ('due.apple', pg_temp.key(1), 'apple');
insert into public.business_profiles(owner_id,profile) select pg_temp.key(n),
  '{"schemaVersion":1,"use":"business","name":"Studio"}' from generate_series(1,2) n;
insert into public.workspace_clients(id,owner_id,name) values
  (pg_temp.key(21),pg_temp.key(1),'Mine'),(pg_temp.key(22),pg_temp.key(2),'Unrelated');
insert into public.invoice_drafts(id,owner_id,currency,items)
  values (pg_temp.key(31),pg_temp.key(1),'PHP','[{"quantity":"1","unit_price":"42.00"}]');
insert into vayad_private.personal_mailboxes(id,owner_id,provider,address,credential)
  select pg_temp.key(40+n),pg_temp.key(n),'gmail','mail-' || n || '@example.test',decode(repeat('ab',40),'hex') from generate_series(1,2) n;
insert into vayad_private.message_accounts(id,owner_id,channel,provider,name,address,credential,waiting)
  values (pg_temp.key(51),pg_temp.key(1),'telegram','telegram','Studio','@studio_bot',decode(repeat('bc',40),'hex'),false);
insert into public.workspaces(id,name,created_by) values (pg_temp.key(60),'Shared',pg_temp.key(4));
insert into public.workspace_members(workspace_id,user_id,role)
  values (pg_temp.key(60),pg_temp.key(4),'owner'),(pg_temp.key(60),pg_temp.key(6),'member');
insert into public.privacy_requests(id,requester_id,kind) values (pg_temp.key(70),pg_temp.key(3),'erasure');
create schema storage;
create table storage.objects(owner_id text);
insert into storage.objects values (pg_temp.key(5)::text);
set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.claim_due_deletion() is null, 'An empty queue returned a job');
reset role;
set local role authenticated;
do $$ begin
  for n in 1..5 loop
    perform set_config('request.jwt.claim.sub', pg_temp.key(n)::text, true),
      set_config('request.jwt.claims',jsonb_build_object('role','authenticated','is_anonymous',false,
        'session_id',pg_temp.key(n),'aal','aal1')::text,true);
    perform public.schedule_account_deletion();
  end loop;
end $$;
reset role;
select id as request from public.privacy_requests where requester_id = pg_temp.key(1) \gset
set local role vayad_draft_api;
select pg_temp.must(vayad_private.store_apple_deletion_grant(pg_temp.key(1),pg_temp.key(1),'aal1',:'request',
  'due.apple',decode(repeat('ab',64),'hex')), 'Apple grant was not saved');
reset role;
set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.claim_due_deletion() is null and
  pg_temp.blocked(format('select vayad_private.due_apple_grant(%L,null)', :'request')),
  'A future schedule was accessible');
reset role;

-- A previous hold even on another request, sole ownership, or a stored object prevents provider work.
update vayad_private.privacy_cases set hold_reason = 'legal_duty', hold_set_at = now(), hold_until = current_date - 1
  where request_id = pg_temp.key(70);
update vayad_private.privacy_cases c set delete_at = clock_timestamp() - interval '1 hour'
  from public.privacy_requests r where r.id = c.request_id and r.requester_id in (pg_temp.key(3),pg_temp.key(4),pg_temp.key(5))
  and r.kind = 'account_deletion';
update vayad_private.privacy_cases set delete_at = clock_timestamp() where request_id = :'request';
insert into auth.sessions(id,user_id,aal) values (pg_temp.key(11),pg_temp.key(1),'aal1');
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.key(1)::text,true),
  set_config('request.jwt.claims',jsonb_build_object('role','authenticated','is_anonymous',false,
    'session_id',pg_temp.key(11),'aal','aal1')::text,true);
select pg_temp.must(public.account_deletion_status() @> '{"status":"processing","can_reactivate":false}'
  and not public.reactivate_account(:'request') and public.verify_workspace_access('personal') = '["deleting",false]'::jsonb,
  'The deadline did not end recovery');
reset role;
set local role vayad_draft_api;
select pg_temp.must(not vayad_private.store_apple_deletion_grant(pg_temp.key(1),pg_temp.key(11),'aal1',:'request',
  'due.apple',decode(repeat('cc',64),'hex')), 'An expired schedule allowed an Apple grant change');
reset role;

set local role vayad_deletion_runner;
select vayad_private.claim_due_deletion() as job \gset
select (:'job'::jsonb->>'lease')::uuid as lease \gset
select pg_temp.must(:'job'::jsonb->>'request_id' = :'request' and vayad_private.claim_due_deletion() is null,
  'A blocked request was claimed or starved an eligible job');
select pg_temp.must(pg_temp.blocked(format('select * from vayad_private.due_mailboxes(%L,gen_random_uuid())', :'request'))
  and pg_temp.blocked(format('select * from vayad_private.due_message_accounts(gen_random_uuid(),%L)', :'lease'))
  and not vayad_private.finish_due_deletion(:'request', null, null), 'Invalid lease could read or erase');
select pg_temp.must(vayad_private.due_apple_grant(:'request',:'lease') = decode(repeat('ab',64),'hex')
  and (select count(*) = 1 and bool_and(owner_id = pg_temp.key(1) and not held_elsewhere and provider = 'gmail')
    from vayad_private.due_mailboxes(:'request',:'lease'))
  and (select count(*) = 1 and bool_and(owner_id = pg_temp.key(1) and not held_elsewhere and provider = 'telegram')
    from vayad_private.due_message_accounts(:'request',:'lease')), 'Wrong provider records supplied');
select pg_temp.must(not vayad_private.finish_due_deletion(:'request',:'lease',null)
  and not vayad_private.finish_due_deletion(:'request',:'lease',decode(repeat('bb',64),'hex')), 'A missing or stale Apple grant erased the account');
reset role;
select pg_temp.must((select retry_at between clock_timestamp() + interval '4 minutes' and clock_timestamp() + interval '5 minutes'
  from vayad_private.privacy_cases where request_id = :'request'), 'Lease did not last five minutes');

-- A hold set after claiming must block both the next credential and the final transaction.
update vayad_private.privacy_cases set hold_reason = 'security', hold_set_at = now(), hold_until = current_date
  where request_id = :'request';
set local role vayad_deletion_runner;
select pg_temp.must(pg_temp.blocked(format('select vayad_private.due_apple_grant(%L,%L)', :'request', :'lease'))
  and not vayad_private.finish_due_deletion(:'request',:'lease',decode(repeat('ab',64),'hex')), 'Ignored a new hold');
reset role;
update vayad_private.privacy_cases set hold_reason = null, hold_set_at = null, hold_until = null where request_id = :'request';
set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.fail_due_deletion(:'request',:'lease'), 'Failure was not recorded');
select pg_temp.must(vayad_private.claim_due_deletion() is null
  and not vayad_private.fail_due_deletion(:'request',:'lease'), 'Failure did not back off');
reset role;
update vayad_private.privacy_cases set retry_at = now() where request_id = :'request';
set local role vayad_deletion_runner;
select (vayad_private.claim_due_deletion()->>'lease')::uuid as replacement \gset
reset role;
update vayad_private.privacy_cases set retry_at = now() where request_id = :'request';
set local role vayad_deletion_runner;
select pg_temp.must(not vayad_private.finish_due_deletion(:'request',:'replacement',decode(repeat('ab',64),'hex')),
  'An expired lease erased the account');
select (vayad_private.claim_due_deletion()->>'lease')::uuid as last \gset
select pg_temp.must(:'last' <> :'replacement' and :'last' <> :'lease'
  and not vayad_private.fail_due_deletion(:'request',:'replacement'), 'A stale worker changed a newer attempt');
reset role;
insert into storage.objects values (pg_temp.key(1)::text);
set local role vayad_deletion_runner;
select pg_temp.must(not vayad_private.finish_due_deletion(:'request',:'last',decode(repeat('ab',64),'hex')), 'Ignored a new stored file');
reset role;
delete from storage.objects where owner_id = pg_temp.key(1)::text;

set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.finish_due_deletion(:'request',:'last',decode(repeat('ab',64),'hex')), 'The due account was not erased');
select pg_temp.must(not vayad_private.finish_due_deletion(:'request',:'last',null), 'A finished lease could be replayed');
reset role;
select pg_temp.must((select status = 'completed' and requester_id is null from public.privacy_requests where id = :'request')
  and (select notify_address is null and lease is null and retry_at is null from vayad_private.privacy_cases where request_id = :'request')
  and not exists (select from vayad_private.apple_deletion_grants where request_id = :'request')
  and not exists (select from auth.users where id = pg_temp.key(1))
  and not exists (select from auth.sessions where user_id = pg_temp.key(1))
  and not exists (select from public.invoice_drafts where owner_id = pg_temp.key(1))
  and not exists (select from public.workspace_clients where owner_id = pg_temp.key(1))
  and not exists (select from public.business_profiles where owner_id = pg_temp.key(1))
  and not exists (select from vayad_private.personal_mailboxes where owner_id = pg_temp.key(1))
  and not exists (select from vayad_private.message_accounts where owner_id = pg_temp.key(1))
  and (select count(*) from auth.users where id in (pg_temp.key(2),pg_temp.key(3),pg_temp.key(4),pg_temp.key(5))) = 4
  and exists (select from public.workspace_clients where owner_id = pg_temp.key(2))
  and exists (select from vayad_private.personal_mailboxes where owner_id = pg_temp.key(2)),
  'Erasure retained private data or removed the wrong person');
rollback;
