-- Synthetic accounts only. All calls use their real Data API, operator or job role.
begin;
set local time zone 'America/New_York';
create function pg_temp.must(ok boolean, problem text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%', problem; end if; end $$;
create function pg_temp.key(n integer) returns uuid language sql as $$
  select ('abde0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid
$$;
create function pg_temp.sign_in(person int, session int, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.key(person)::text, true),
    set_config('request.jwt.claims', jsonb_build_object('role','authenticated', 'is_anonymous',false,
      'session_id',pg_temp.key(session),'aal',aal)::text, true)
$$;
create function pg_temp.refused(command text, expected text) returns boolean language plpgsql as $$
begin execute command; return false; exception when others then return sqlstate = expected; end $$;

insert into auth.users(id, email) select pg_temp.key(n), 'recovery-' || n || '@example.test' from generate_series(1, 4) n;
insert into auth.sessions(id, user_id, aal) select pg_temp.key(n), pg_temp.key(n),
  case when n = 4 then 'aal2' else 'aal1' end from generate_series(1, 4) n;
insert into auth.identities(provider_id, user_id, provider) values ('recovery.apple', pg_temp.key(1), 'apple');
insert into vayad_private.console_owners(user_id) values (pg_temp.key(4));
insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until)
  values (pg_temp.key(1), 'annual', now() - interval '1 day', now() + interval '1 year');
insert into public.workspace_clients(id,owner_id,name) values (pg_temp.key(10),pg_temp.key(1),'Keep until due');
insert into public.workspaces(id,name,created_by) values (pg_temp.key(20),'Shared business',pg_temp.key(1));
insert into public.workspace_members(workspace_id,user_id,role) values (pg_temp.key(20),pg_temp.key(1),'owner');
insert into public.privacy_requests(id,requester_id,kind,created_at)
  values (pg_temp.key(30), pg_temp.key(3), 'account_deletion', now() - interval '2 months');
update vayad_private.privacy_intake set enabled = false;

-- Free account, no worker. A disconnected job must not start a countdown.
set local role authenticated;
select pg_temp.sign_in(2, 2);
select pg_temp.must(public.account_deletion_status() =
  '{"status":"active","request_id":null,"delete_at":null,"can_reactivate":false,"ready":false}'::jsonb,
  'The worker appeared ready before its first check');
select pg_temp.must(pg_temp.refused('select public.schedule_account_deletion()', '55000'), 'Accepted a request without a worker');
select pg_temp.sign_in(1, 2);
select pg_temp.must(pg_temp.refused('select public.account_deletion_status()', '42501')
  and pg_temp.refused('select public.schedule_account_deletion()', '42501')
  and pg_temp.refused('select public.reactivate_account(null)', '42501'), 'Another person’s session was accepted');
reset role;
set local role vayad_deletion_runner;
select pg_temp.must(vayad_private.claim_due_deletion() is null, 'An older manual request was automatically enrolled');
reset role;

set local role authenticated;
select pg_temp.sign_in(3,3);
select pg_temp.must(public.account_deletion_status()->>'status' = 'active'
  and pg_temp.refused('select public.schedule_account_deletion()', '23505'), 'Replaced a manual request');
select pg_temp.sign_in(2,2);
select pg_temp.must(public.schedule_account_deletion()->>'status' = 'pending', 'A free account could not leave');
select pg_temp.sign_in(1,1);
select pg_temp.must(public.verify_workspace_access('personal') = '["owner",true]'::jsonb
  and (select count(*) from public.workspace_clients) = 1, 'The original account cannot see its client');
select public.schedule_account_deletion() as scheduled \gset
select (:'scheduled'::jsonb->>'request_id')::uuid as request \gset
select pg_temp.must(:'scheduled'::jsonb = public.schedule_account_deletion()
  and :'scheduled'::jsonb = public.account_deletion_status()
  and :'scheduled'::jsonb @> '{"status":"pending","can_reactivate":false,"ready":true}'
  and right(:'scheduled'::jsonb->>'delete_at', 1) = 'Z', 'Retry changed the deadline or sign-in was enough to reactivate');
select pg_temp.must(public.verify_workspace_access('personal') = '["deleting",false]'::jsonb
  and public.verify_workspace_identity('personal') is null and public.verify_workspace_access(pg_temp.key(20)::text) is null
  and not exists (select from public.workspace_clients) and not exists (select from public.privacy_requests)
  and pg_temp.refused('select public.export_personal_records()', '42501'), 'The paused workspace was reachable');
update public.privacy_requests set status = 'cancelled' where id = :'request';
select pg_temp.must(not public.reactivate_account(:'request') and public.account_deletion_status()->>'status' = 'pending',
  'An old session reactivated the account');
select pg_temp.sign_in(2,2);
select pg_temp.must(not public.reactivate_account(:'request')
  and public.account_deletion_status()->>'request_id' <> :'request', 'Another account could see or change the request');
reset role;
select pg_temp.must((select extract(epoch from c.delete_at - r.created_at) = 2592000
  and c.delete_at = (:'scheduled'::jsonb->>'delete_at')::timestamptz
  from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id where r.id = :'request'),
  'The server did not allow precisely 720 hours');
select pg_temp.must(vayad_private.leaving(pg_temp.key(1)) and not vayad_private.collection_plan_active(pg_temp.key(1)),
  'Scheduled jobs did not pause');

set local role vayad_draft_api;
select pg_temp.must(pg_temp.refused($test$select vayad_private.read_next_invoice_number(pg_temp.key(1),pg_temp.key(1),'aal1')$test$, '42501'),
  'A private API could still read invoices');
select pg_temp.must(vayad_private.store_apple_deletion_grant(pg_temp.key(1),pg_temp.key(1),'aal1',:'request',
  'recovery.apple',decode(repeat('ab',64),'hex')), 'Could not disconnect Apple while the workspace was paused');
reset role;
set local role vayad_privacy_reviewer;
select pg_temp.must(pg_temp.refused(format('update public.privacy_requests set status = ''in_review'' where id = %L', :'request'), '23514')
  and pg_temp.refused(format('select vayad_private.erase_account(%L, true)', :'request'), '55000')
  and not vayad_private.forget_apple_deletion_grant(:'request'), 'A manual reviewer bypassed the recovery window');
reset role;
set local role authenticated;
select pg_temp.sign_in(4,4,'aal2');
select pg_temp.must(pg_temp.refused(format('select public.console_move_request(%L,''received'',''in_review'')', :'request'), '23514'),
  'The console bypassed the recovery window');
select public.console_hold_request(:'request','legal_duty',(now() at time zone 'UTC')::date + 1);
reset role;

-- A fresh login still needs MFA, then a deliberate choice for this exact request. A stale job cannot prevent recovery.
insert into auth.mfa_factors(user_id,status) values (pg_temp.key(1),'verified');
insert into auth.sessions(id,user_id,aal) values (pg_temp.key(11),pg_temp.key(1),'aal1');
update vayad_private.deletion_worker_state set last_run_at = clock_timestamp() - interval '2 hours';
set local role authenticated;
select pg_temp.sign_in(1,11);
select pg_temp.must(pg_temp.refused(format('select public.reactivate_account(%L)', :'request'),'42501')
  and public.verify_workspace_access('personal') is null, 'Missing second factor accepted');
select pg_temp.sign_in(1,11,'aal2');
select pg_temp.must(pg_temp.refused('select public.account_deletion_status()', '42501'), 'A forged second factor was accepted');
reset role;
update auth.sessions set aal = 'aal2' where id = pg_temp.key(11);
set local role authenticated;
select pg_temp.must(public.account_deletion_status() @> '{"status":"pending","can_reactivate":true,"ready":false}'
  and not public.reactivate_account(pg_temp.key(99)) and public.verify_workspace_identity('personal') is null,
  'New sign-in implicitly cancelled or a stale heartbeat hid the request');
select pg_temp.must(public.reactivate_account(:'request'), 'Fresh sign-in could not reactivate');
select pg_temp.must(public.account_deletion_status()->>'status' = 'active' and not public.reactivate_account(:'request')
  and (select count(*) from public.workspace_clients) = 1 and public.verify_workspace_access('personal') = '["owner",true]'::jsonb,
  'Reactivation did not restore the original workspace');
reset role;
select pg_temp.must(not vayad_private.leaving(pg_temp.key(1)) and vayad_private.collection_plan_active(pg_temp.key(1))
  and (select status = 'cancelled' from public.privacy_requests where id = :'request')
  and not exists (select from vayad_private.apple_deletion_grants where request_id = :'request')
  and (select notify_address is null from vayad_private.privacy_cases where request_id = :'request'),
  'Cancellation retained provider access or left the account paused');
rollback;
