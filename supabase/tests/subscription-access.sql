-- Disposable identities only. Confirm a real session, cross-tenant isolation,
-- paid access, immediate revocation, expiry and denial of direct Data API writes.
begin;
insert into auth.users(id) values ('fc000000-0000-4000-8000-000000000001'), ('fc000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
('fd000000-0000-4000-8000-000000000001','fc000000-0000-4000-8000-000000000001','aal1'),
('fd000000-0000-4000-8000-000000000002','fc000000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(owner_id,name) values
('fc000000-0000-4000-8000-000000000001','Personal contact');
insert into public.workspace_clients(id,owner_id,name) values
('fe000000-0000-4000-8000-000000000002','fc000000-0000-4000-8000-000000000002','Other contact');
set local role authenticated;
set local request.jwt.claim.sub='fc000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"fd000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1","user_metadata":{"premium":true}}';
do $$ begin
  if exists (select from public.workspace_clients) then raise exception 'Free can read cloud contacts'; end if;
  if public.verify_workspace_access('personal') is distinct from '["owner",false]'::jsonb then
    raise exception 'Free principal was not resolved'; end if;
  if has_table_privilege('authenticated','vayad_private.subscription_entitlements','select,insert,update,delete')
    or has_function_privilege('anon','public.verify_workspace_access(text)','execute') then
    raise exception 'Unexpected access to entitlements'; end if;
  begin insert into public.workspace_clients(name) values ('No subscription');
    raise exception 'Free created a cloud client'; exception when insufficient_privilege then null; end;
  begin insert into public.business_profiles(profile) values ('{"use":"business"}');
    raise exception 'Free saved a business profile'; exception when insufficient_privilege then null; end;
  begin perform vayad_private.create_workspace('No subscription');
    raise exception 'Free created a workspace'; exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until) values
('fc000000-0000-4000-8000-000000000001','monthly',now()-interval '1 day',now()+interval '1 day');
set local role authenticated;
do $$ begin
  if public.verify_workspace_access('personal') is distinct from '["owner",true]'::jsonb
    or (select count(*) from public.workspace_clients) <> 1 then raise exception 'Paid isolation failed'; end if;
  insert into public.workspace_clients(name) values ('My new client');
  -- People can delete their own personal contacts and nothing else.
  insert into public.workspace_clients(name) values ('Contact to delete');
  delete from public.workspace_clients where name = 'Contact to delete';
  if (select count(*) from public.workspace_clients) <> 2 then raise exception 'Own contact was not deleted'; end if;
  delete from public.workspace_clients where id = 'fe000000-0000-4000-8000-000000000002';
  insert into public.business_profiles(profile) values ('{"use":"business"}');
  perform vayad_private.create_workspace('My workspace');
end $$;
reset role;
do $$ begin
  if not exists (select from public.workspace_clients where id = 'fe000000-0000-4000-8000-000000000002') then
    raise exception 'Deleted another account''s contact'; end if;
  if has_table_privilege('anon', 'public.workspace_clients', 'delete') then raise exception 'Anonymous delete granted'; end if;
end $$;
-- A contact shared with a business stays, even for the person who added it as the owner.
insert into public.workspace_clients(id,owner_id,workspace_id,name)
select 'fe000000-0000-4000-8000-000000000003','fc000000-0000-4000-8000-000000000001',id,'Shared contact'
  from public.workspaces where created_by = 'fc000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if not exists (select from public.workspace_clients where id = 'fe000000-0000-4000-8000-000000000003') then
    raise exception 'Shared contact fixture is not visible'; end if;
  delete from public.workspace_clients where id = 'fe000000-0000-4000-8000-000000000003';
  if not exists (select from public.workspace_clients where id = 'fe000000-0000-4000-8000-000000000003') then
    raise exception 'A shared business contact was deleted'; end if;
end $$;
reset role;
update vayad_private.subscription_entitlements set revoked_at=now() where owner_id='fc000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if public.verify_workspace_access('personal') is distinct from '["owner",false]'::jsonb
    or exists(select from public.business_profiles) then raise exception 'Revoked access persisted'; end if;
end $$;
reset role;
update vayad_private.subscription_entitlements set revoked_at=null,valid_until=now()-interval '1 hour'
 where owner_id='fc000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if exists(select from public.workspace_clients) then raise exception 'Expired plan unlocked storage'; end if;
  if jsonb_array_length(public.export_personal_records()->'clients') is distinct from 2 then
    raise exception 'Subscription expiry changed the personal export';
  end if;
  if to_regprocedure('vayad_private.export_personal_records()') is not null
    or has_function_privilege('anon','vayad_private.export_verified_personal_records()','execute')
    or (select prosecdef from pg_proc where oid='public.export_personal_records()'::regprocedure) then
    raise exception 'Export grants or public security mode changed';
  end if;
end $$;
reset role;
update vayad_private.subscription_entitlements set valid_until=now()+interval '1 day' where owner_id='fc000000-0000-4000-8000-000000000001';
delete from auth.sessions where id='fd000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if public.verify_workspace_access('personal') is not null or exists(select from public.workspace_clients)
    then raise exception 'Revoked session retained access'; end if;
  begin
    perform public.export_personal_records();
    raise exception 'Revoked session could export';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
