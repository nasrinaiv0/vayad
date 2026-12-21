-- Run after the group lifecycle rehearsal. The saved third version has
-- a different name and has never been approved.
begin;
do $$
declare
  signature text := 'vayad_private.read_group_collection_approval(uuid,uuid,uuid,text,uuid)';
begin
  if has_function_privilege('anon',signature,'execute')
    or has_function_privilege('authenticated',signature,'execute')
    or has_function_privilege('vayad_worker',signature,'execute')
    or has_function_privilege('vayad_collection_runner',signature,'execute')
    or not has_function_privilege('vayad_group_collection_api',signature,'execute') then
    raise exception 'Unexpected approval reader';
  end if;
end $$;
set local role vayad_group_collection_api;
do $$
declare
  ws uuid := '98700000-0000-4000-8000-000000000001';
  actor uuid := '91000000-0000-4000-8000-000000000001';
  token uuid := '92000000-0000-4000-8000-000000000001';
  workflow uuid := '98700000-0000-4000-8000-000000000015';
  snapshot jsonb;
begin
  snapshot := vayad_private.read_group_collection_approval(ws,actor,token,'aal1',workflow);
  if snapshot->>'id' is distinct from workflow::text
    or snapshot->>'status' is distinct from 'stopped'
    or snapshot->>'revision' is distinct from '3'
    or snapshot->>'active_revision' is distinct from '2'
    or snapshot#>>'{approval,revision}' is distinct from '2'
    or snapshot#>>'{approval,approved_at}' is null
    or snapshot#>>'{approval,rule,name}' is distinct from 'Group Invoice Collection'
    or snapshot#>>'{approval,scope,all_clients}' is distinct from 'false'
    or snapshot#>>'{approval,scope,all_folders}' is distinct from 'false'
    or snapshot#>>'{approval,connection_id}' is distinct from '98700000-0000-4000-8000-000000000002'
    or snapshot::text ~ 'approved_by|rule_version_id|digest|session_id|workspace_id|@' then
    raise exception 'Approval does not reference the original approved version';
  end if;
  if vayad_private.read_group_collection_approval(ws,actor,token,'aal1',gen_random_uuid()) is not null then
    raise exception 'Unknown workflow returned an approval';
  end if;
  begin
    perform vayad_private.read_group_collection_approval('98800000-0000-4000-8000-000000000001',actor,token,'aal1',workflow);
    raise exception 'Wrong workspace disclosed an approval';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.read_group_collection_approval(ws,actor,'92000000-0000-4000-8000-000000000002','aal1',workflow);
    raise exception 'Wrong session disclosed an approval';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.read_group_collection_approval(ws,'91000000-0000-4000-8000-000000000002',
      '92000000-0000-4000-8000-000000000002','aal1',workflow);
    raise exception 'Unsubscribed manager saw an approval';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
