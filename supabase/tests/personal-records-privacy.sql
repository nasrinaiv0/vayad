-- Run only in the disposable rehearsal after tools.verify_draft_storage.
begin;

do $$ begin
  if has_function_privilege('authenticated',
    'vayad_private.delete_complete_draft(uuid,uuid,text,uuid)', 'execute')
    or has_function_privilege('anon',
      'vayad_private.export_personal_page(uuid,uuid,text,text,uuid)', 'execute')
    or has_function_privilege('vayad_draft_api', 'vayad_private.account_deletion_preflight(uuid)', 'execute')
    or has_table_privilege('vayad_draft_api', 'vayad_private.deleted_draft_revisions', 'select') then
    raise exception 'Privacy routines or deleted identifiers are available to an unrelated role';
  end if;
end $$;

insert into public.workspace_clients(id, owner_id, name)
select format('96000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid,
       '91000000-0000-4000-8000-000000000001', 'Synthetic contact'
from generate_series(1, 7) n;

-- Link the source and generate a distinct draft before deleting the chain.
insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
values ('91000000-0000-4000-8000-000000000001', '93000000-0000-4000-8000-000000000001', 'weekly', 'UTC',
        (statement_timestamp() at time zone 'UTC')::date);
select vayad_private.run_recurring_draft_rules(statement_timestamp());

set local role vayad_draft_api;
do $$
declare
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  other constant uuid := '91000000-0000-4000-8000-000000000002';
  owner_session constant uuid := '92000000-0000-4000-8000-000000000001';
  other_session constant uuid := '92000000-0000-4000-8000-000000000002';
  root constant uuid := '93000000-0000-4000-8000-000000000001';
  revision uuid;
  stored jsonb;
begin
  if (select count(*) from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'clients', null)) <> 6
    or (select count(*) from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'clients',
          '96000000-0000-4000-8000-000000000005')) <> 2
    or exists (select from vayad_private.export_personal_page(other, other_session, 'aal1', 'clients', null)) then
    raise exception 'Bounded export pagination or client tenancy failed';
  end if;
  if (select payload#>>'{profile,name}' from
      vayad_private.export_personal_page(other, other_session, 'aal1', 'business_profile', null))
        is distinct from 'Historical studio'
    or exists (select from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'business_profile', null)) then
    raise exception 'Profile export leaked or omitted data';
  end if;
  begin
    perform vayad_private.export_personal_page(owner, other_session, 'aal1', 'drafts', null);
    raise exception 'Draft export accepted another account session';
  exception when insufficient_privilege then null; end;

  select snapshot, next_draft_id into stored, revision
    from vayad_private.read_complete_draft(owner, owner_session, 'aal1', root);
  if revision is null
    or vayad_private.delete_complete_draft(other, other_session, 'aal1', revision) <> 'missing'
    or vayad_private.delete_complete_draft(owner, owner_session, 'aal1', root) <> 'stale'
    or vayad_private.delete_complete_draft(owner, owner_session, 'aal1', revision) <> 'deleted'
    or vayad_private.delete_complete_draft(owner, owner_session, 'aal1', revision) <> 'deleted'
    or exists (select from vayad_private.read_complete_draft(owner, owner_session, 'aal1', root))
    or exists (select from vayad_private.read_complete_draft(owner, owner_session, 'aal1', revision)) then
    raise exception 'Complete draft deletion, stale check or retry failed';
  end if;
  begin
    perform vayad_private.persist_complete_draft(owner, owner_session, 'aal1', root, stored);
    raise exception 'Retried save recreated a deleted draft';
  exception when unique_violation then null; end;
  if exists (select from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'recurring_drafts', null))
    or (select count(*) from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'recurring_runs', null)) <> 1
    or (select count(*) from vayad_private.export_personal_page(owner, owner_session, 'aal1', 'drafts', null)) <> 1 then
    raise exception 'Deleting the source did not preserve the independent copy or cancel future runs';
  end if;
end $$;
reset role;

insert into auth.users(id) values ('97000000-0000-4000-8000-000000000001');
insert into auth.sessions(id,user_id,aal) values
  ('97000000-0000-4000-8000-000000000002','97000000-0000-4000-8000-000000000001','aal1');
insert into public.privacy_requests(id,requester_id,kind) values
  ('97000000-0000-4000-8000-000000000003','97000000-0000-4000-8000-000000000001','account_deletion');
set local role vayad_privacy_reviewer;
update public.privacy_requests set status = 'in_review' where id = '97000000-0000-4000-8000-000000000003';
do $$
declare request constant uuid := '97000000-0000-4000-8000-000000000003';
begin
  if (select active_sessions from vayad_private.account_deletion_preflight(request)) is distinct from 1 then
    raise exception 'Reviewer failed to identify an active account session';
  end if;
  begin
    update public.privacy_requests set status = 'completed' where id = request;
    raise exception 'Reviewer could complete a still-live account';
  exception when check_violation then null; end;
end $$;
reset role;
-- Simulate the authorized Auth operation for this fictional identity only.
delete from auth.sessions where user_id = '97000000-0000-4000-8000-000000000001';
delete from auth.users where id = '97000000-0000-4000-8000-000000000001';
set local role vayad_privacy_reviewer;
update public.privacy_requests set status = 'completed' where id = '97000000-0000-4000-8000-000000000003';
do $$ begin
  if not exists (select from public.privacy_requests
    where id = '97000000-0000-4000-8000-000000000003' and requester_id is null and status = 'completed') then
    raise exception 'Verified account deletion did not complete';
  end if;
end $$;
rollback;
