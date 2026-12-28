-- Only for isolated fixtures. Nothing in this transaction survives the test.
begin;
alter table auth.users add column if not exists email_confirmed_at timestamptz;

insert into auth.users(id,email,email_confirmed_at) values
('7a000000-0000-4000-8000-000000000001','review-11111111111111111111111111111111@review.vayad.invalid',now()),
('7a000000-0000-4000-8000-000000000002','review-22222222222222222222222222222222@review.vayad.invalid',now()),
('7a000000-0000-4000-8000-000000000003','review-33333333333333333333333333333333@review.vayad.invalid',null);
insert into auth.sessions(id,user_id,aal) values
('7b000000-0000-4000-8000-000000000001','7a000000-0000-4000-8000-000000000001','aal1'),
('7b000000-0000-4000-8000-000000000002','7a000000-0000-4000-8000-000000000002','aal1'),
('7b000000-0000-4000-8000-000000000003','7a000000-0000-4000-8000-000000000003','aal1');
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
values ('7a000000-0000-4000-8000-000000000002','monthly',now()-interval '2 days',now()+interval '5 days');

do $$ declare
  fn constant text := 'vayad_private.claim_guest_year(uuid,uuid,text,text)';
  role_name text;
begin
  foreach role_name in array array['anon','authenticated','vayad_draft_api'] loop
    if has_table_privilege(role_name,'vayad_private.guest_year_redemption','select,insert,update,delete,truncate,references,trigger')
      then raise exception 'redeem table readable by %',role_name; end if;
    if has_function_privilege(role_name,fn,'execute') is distinct from (role_name='vayad_draft_api')
      then raise exception 'unexpected redeem grant %',role_name; end if;
  end loop;
end $$;
-- The invitation starts off, and a caller cannot skip the switch or use the original function.
insert into auth.users(id,email) values ('7c000000-0000-4000-8000-000000000001','console@example.test');
insert into auth.sessions(id,user_id,aal) values
 ('7d000000-0000-4000-8000-000000000001','7c000000-0000-4000-8000-000000000001','aal2');
insert into vayad_private.console_owners(user_id) values ('7c000000-0000-4000-8000-000000000001');
do $$ begin
  if has_function_privilege('vayad_draft_api','vayad_private.redeem_review_year(uuid,uuid,text,text)','execute')
    or has_function_privilege('anon','public.console_set_review_access(boolean,integer)','execute')
    or has_table_privilege('authenticated','vayad_private.review_control','select,insert,update,delete')
    then raise exception 'review controls are not isolated'; end if;
end $$;
set local role vayad_draft_api;
do $$ begin
  if vayad_private.review_enabled() is distinct from false then raise exception 'default must be off'; end if;
  if vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000001','7b000000-0000-4000-8000-000000000001',
    'aal1','review-11111111111111111111111111111111@review.vayad.invalid') is not null
    then raise exception 'disabled invitation was accepted'; end if;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='7a000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"7b000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  begin perform public.console_set_review_access(true,0); raise exception 'customer allowed';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='7c000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"7d000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  begin perform public.console_set_review_access(true,0); raise exception 'MFA not required';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"session_id":"7d000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ begin
  perform public.console_set_review_access(true,0);
  if public.console_read() #>> '{review,enabled}' is distinct from 'true' then raise exception 'switch still off'; end if;
  begin perform public.console_set_review_access(false,0); raise exception 'stale toggle won';
  exception when serialization_failure then null; end;
end $$;
reset role;
set local role vayad_draft_api;
do $$ declare
  account constant uuid := '7a000000-0000-4000-8000-000000000001';
  token constant uuid := '7b000000-0000-4000-8000-000000000001';
  expires timestamptz;
begin
  begin
    perform vayad_private.claim_guest_year(account,gen_random_uuid(),'aal1','review-11111111111111111111111111111111@review.vayad.invalid');
    raise exception 'unknown session accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.claim_guest_year(account,token,'aal1','old@example.test');
    raise exception 'outdated JWT accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000003','7b000000-0000-4000-8000-000000000003',
      'aal1','review-33333333333333333333333333333333@review.vayad.invalid');
    raise exception 'unconfirmed account accepted';
  exception when insufficient_privilege then null; end;
  if vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000002','7b000000-0000-4000-8000-000000000002',
    'aal1','review-22222222222222222222222222222222@review.vayad.invalid') is not null then raise exception 'existing plan overwritten'; end if;
  expires := vayad_private.claim_guest_year(account,token,'aal1','review-11111111111111111111111111111111@review.vayad.invalid');
  if expires is null or expires is distinct from ((statement_timestamp() at time zone 'UTC' + interval '1 year') at time zone 'UTC')
    then raise exception 'incorrect end date'; end if;
  if expires is distinct from vayad_private.claim_guest_year(account,token,'aal1','review-11111111111111111111111111111111@review.vayad.invalid')
    then raise exception 'renewed on retry'; end if;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claim.sub='7a000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"7b000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  if public.verify_workspace_access('personal') is distinct from '["owner",true]'::jsonb
    then raise exception 'subscription did not unlock'; end if;
end $$;
reset role;
do $$ begin
  if exists (select from vayad_private.console_owners where user_id='7a000000-0000-4000-8000-000000000001')
    then raise exception 'subscription conferred console powers'; end if;
  if (select count(*) from vayad_private.guest_year_redemption) <> 1 then raise exception 'duplicate grant'; end if;
  if not exists(select from vayad_private.subscription_entitlements where owner_id='7a000000-0000-4000-8000-000000000002'
    and plan='monthly') then raise exception 'other plan changed'; end if;
end $$;
-- Pausing blocks existing Premium use and any racing new claim. Resumption keeps the exact deadline.
set local role authenticated;
set local request.jwt.claim.sub='7c000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"7d000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
select public.console_set_review_access(false,1);
reset role;
do $$ begin
  if not exists(select from vayad_private.subscription_entitlements where owner_id='7a000000-0000-4000-8000-000000000001'
      and revoked_at is not null) or exists(select from vayad_private.subscription_entitlements
      where owner_id='7a000000-0000-4000-8000-000000000002' and revoked_at is not null)
      then raise exception 'wrong subscription paused'; end if;
  if vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000001','7b000000-0000-4000-8000-000000000001',
    'aal1','review-11111111111111111111111111111111@review.vayad.invalid') is not null
    then raise exception 'paused review was admitted'; end if;
  perform public.console_set_review_access(true,2);
  if not exists(select from vayad_private.subscription_entitlements s join vayad_private.guest_year_redemption r
      on s.owner_id=r.owner_id and s.valid_until=r.valid_until and s.starts_at=r.starts_at where s.revoked_at is null)
    then raise exception 'review year was changed'; end if;
  if (select count(*) from vayad_private.console_history where action in ('review_on','review_off')) <> 3
    then raise exception 'missing history'; end if;
end $$;
insert into vayad_private.console_owners(user_id) values ('7a000000-0000-4000-8000-000000000001');
set local role vayad_draft_api;
do $$ begin
  begin
    perform vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000001','7b000000-0000-4000-8000-000000000001',
      'aal1','review-11111111111111111111111111111111@review.vayad.invalid');
    raise exception 'console account accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from vayad_private.console_owners where user_id='7a000000-0000-4000-8000-000000000001';
update vayad_private.subscription_entitlements set revoked_at=now() where owner_id='7a000000-0000-4000-8000-000000000001';
select public.console_set_review_access(false,3);
select public.console_set_review_access(true,4);
set local role vayad_draft_api;
do $$ begin
  if vayad_private.claim_guest_year('7a000000-0000-4000-8000-000000000001','7b000000-0000-4000-8000-000000000001',
    'aal1','review-11111111111111111111111111111111@review.vayad.invalid') is not null then raise exception 'revocation bypassed'; end if;
end $$;
reset role;
delete from auth.users where id='7a000000-0000-4000-8000-000000000001';
do $$ begin
  if not exists (select from vayad_private.guest_year_redemption where owner_id is null)
    or exists(select from vayad_private.subscription_entitlements where owner_id='7a000000-0000-4000-8000-000000000001')
    then raise exception 'account deletion did not separate the used pass from the owner'; end if;
end $$;
rollback;
