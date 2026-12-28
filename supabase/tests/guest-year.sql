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
