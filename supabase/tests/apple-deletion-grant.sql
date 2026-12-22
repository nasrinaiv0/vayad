-- Run only in a disposable database, after the apple-deletion-grant proposal.
begin;

insert into auth.users(id) values
  ('a1000000-0000-4000-8000-000000000001'), ('a1000000-0000-4000-8000-000000000002');
insert into auth.sessions(id, user_id, aal) values
  ('a2000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'aal1'),
  ('a2000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000002', 'aal1');
insert into auth.identities(provider_id, user_id, provider) values
  ('001.owner', 'a1000000-0000-4000-8000-000000000001', 'apple'),
  ('002.other', 'a1000000-0000-4000-8000-000000000002', 'apple'),
  ('001.google', 'a1000000-0000-4000-8000-000000000001', 'google');
insert into public.privacy_requests(id, requester_id, kind) values
  ('a3000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', 'account_deletion'),
  ('a3000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001', 'access');

do $$
declare
  store constant text := 'vayad_private.store_apple_deletion_grant(uuid,uuid,text,uuid,text,bytea)';
  take constant text := 'vayad_private.read_apple_deletion_grant(uuid)';
  forget constant text := 'vayad_private.forget_apple_deletion_grant(uuid)';
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'vayad_draft_api', 'vayad_privacy_reviewer'] loop
    if has_table_privilege(r, 'vayad_private.apple_deletion_grants', 'select, insert, update, delete') then
      raise exception '% can use the stored grants directly', r;
    end if;
    if has_function_privilege(r, store, 'execute') is distinct from (r = 'vayad_draft_api')
      or has_function_privilege(r, take, 'execute') is distinct from (r = 'vayad_privacy_reviewer')
      or has_function_privilege(r, forget, 'execute') is distinct from (r = 'vayad_privacy_reviewer') then
      raise exception '% has the wrong Apple deletion routines', r;
    end if;
  end loop;
end $$;

set local role vayad_draft_api;
do $$
declare
  owner constant uuid := 'a1000000-0000-4000-8000-000000000001';
  session constant uuid := 'a2000000-0000-4000-8000-000000000001';
  other constant uuid := 'a1000000-0000-4000-8000-000000000002';
  other_session constant uuid := 'a2000000-0000-4000-8000-000000000002';
  request constant uuid := 'a3000000-0000-4000-8000-000000000001';
  access_request constant uuid := 'a3000000-0000-4000-8000-000000000002';
  sealed constant bytea := decode(repeat('ab', 64), 'hex');
begin
  if vayad_private.store_apple_deletion_grant(owner, session, 'aal1', request, '002.other', sealed)
    or vayad_private.store_apple_deletion_grant(owner, session, 'aal1', request, '001.google', sealed) then
    raise exception 'A different Apple account was accepted';
  end if;
  if vayad_private.store_apple_deletion_grant(other, other_session, 'aal1', request, '002.other', sealed) then
    raise exception 'Another person attached Apple to this request';
  end if;
  if vayad_private.store_apple_deletion_grant(owner, session, 'aal1', access_request, '001.owner', sealed) then
    raise exception 'A request that is not a deletion accepted a grant';
  end if;
  begin
    perform vayad_private.store_apple_deletion_grant(owner, other_session, 'aal1', request, '001.owner', sealed);
    raise exception 'Another account session was accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.store_apple_deletion_grant(owner, session, 'aal1', request, '001.owner', '\x00'::bytea);
    raise exception 'An unsealed value was accepted';
  exception when check_violation then null; end;
  if not vayad_private.store_apple_deletion_grant(owner, session, 'aal1', request, '001.owner', sealed)
    or not vayad_private.store_apple_deletion_grant(owner, session, 'aal1', request, '001.owner', sealed || '\x01') then
    raise exception 'The matching Apple account could not be saved or renewed';
  end if;
end $$;
reset role;

-- A request that has not been accepted for review exposes nothing.
set local role vayad_privacy_reviewer;
do $$ begin
  if vayad_private.read_apple_deletion_grant('a3000000-0000-4000-8000-000000000001') is not null then
    raise exception 'A grant was readable before review';
  end if;
end $$;
reset role;

-- Cancelling erases the grant.
savepoint before_cancel;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"role":"authenticated","aal":"aal1","is_anonymous":false,"session_id":"a2000000-0000-4000-8000-000000000001"}', true);
set local role authenticated;
update public.privacy_requests set status = 'cancelled' where id = 'a3000000-0000-4000-8000-000000000001';
reset role;
do $$ begin
  if exists (select from vayad_private.apple_deletion_grants)
    or not exists (select from public.privacy_requests
      where id = 'a3000000-0000-4000-8000-000000000001' and status = 'cancelled') then
    raise exception 'Cancelling kept the Apple grant';
  end if;
end $$;
rollback to before_cancel;

set local role vayad_privacy_reviewer;
update public.privacy_requests set status = 'in_review' where id = 'a3000000-0000-4000-8000-000000000001';
do $$ begin
  if vayad_private.read_apple_deletion_grant('a3000000-0000-4000-8000-000000000001')
      is distinct from decode(repeat('ab', 64), 'hex') || '\x01' then
    raise exception 'The reviewer could not read the latest grant';
  end if;
end $$;
reset role;
delete from auth.users where id = 'a1000000-0000-4000-8000-000000000001';
set local role vayad_privacy_reviewer;
do $$
declare request constant uuid := 'a3000000-0000-4000-8000-000000000001';
begin
  begin
    update public.privacy_requests set status = 'completed' where id = request;
    raise exception 'Deletion completed before Apple was disconnected';
  exception when check_violation then null; end;
  -- Removing the account must not lose the only means of disconnecting Apple.
  if vayad_private.read_apple_deletion_grant(request) is null
    or not vayad_private.forget_apple_deletion_grant(request)
    or vayad_private.forget_apple_deletion_grant(request) then
    raise exception 'The grant was lost or not erased exactly once';
  end if;
  update public.privacy_requests set status = 'completed' where id = request;
end $$;
reset role;
do $$ begin
  if exists (select from vayad_private.apple_deletion_grants) or not exists (select from public.privacy_requests
      where id = 'a3000000-0000-4000-8000-000000000001' and status = 'completed') then
    raise exception 'Deletion did not complete cleanly';
  end if;
end $$;
rollback;
