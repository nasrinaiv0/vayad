-- A newer approval applies to new collections. A group pause and resume
-- also affect the original v2 enrollment, without rewriting its recipients.
begin;
set local role vayad_group_collection_api;
do $$
declare
  ws constant uuid := '98700000-0000-4000-8000-000000000001';
  manager constant uuid := '91000000-0000-4000-8000-000000000001';
  auth_session constant uuid := '92000000-0000-4000-8000-000000000001';
  workflow constant uuid := '98700000-0000-4000-8000-000000000015';
begin
  perform vayad_private.control_group_collection(ws,manager,auth_session,'aal1',
    workflow,3,'active',gen_random_uuid(),'activate');
  perform vayad_private.control_group_collection(ws,manager,auth_session,'aal1',
    workflow,3,'active',gen_random_uuid(),'pause');
end $$;
reset role;
do $$ begin
  if not exists (select from public.automation_assignments
    where invoice_id='98700000-0000-4000-8000-000000000010' and status='paused' and stop_reason='group pause')
  then raise exception 'Group pause did not reach the prior approval'; end if;
end $$;
set local role vayad_group_collection_api;
select vayad_private.control_group_collection('98700000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1',
  '98700000-0000-4000-8000-000000000015',3,'paused',gen_random_uuid(),'resume');
reset role;
do $$ begin
  if not exists (
    select from vayad_private.group_collection_enrollments e
    join public.automation_assignments a on (a.workspace_id,a.id)=(e.workspace_id,e.assignment_id)
    join vayad_private.group_collection_workflows w on (w.workspace_id,w.id)=(e.workspace_id,e.workflow_id)
    join vayad_private.group_collection_approvals ap on (ap.workspace_id,ap.workflow_id,ap.revision)=
      (e.workspace_id,e.workflow_id,e.revision)
    where e.invoice_id='98700000-0000-4000-8000-000000000010'
      and e.revision=2 and w.active_revision=3 and a.status='active' and a.rule_version_id=ap.rule_version_id
  ) then raise exception 'Resume lost the original approved rule'; end if;
end $$;
rollback;

-- An existing approval cannot resume after its manager is removed.
begin;
update public.workspace_members set role = 'viewer'
  where (workspace_id,user_id) =
    ('98700000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001');
set local role vayad_group_collection_api;
do $$
declare
  ws constant uuid := '98700000-0000-4000-8000-000000000001';
  manager constant uuid := '91000000-0000-4000-8000-000000000002';
  auth_session constant uuid := '92000000-0000-4000-8000-000000000002';
  workflow constant uuid := '98700000-0000-4000-8000-000000000015';
begin
  perform vayad_private.control_group_collection(ws,manager,auth_session,'aal1',
    workflow,3,'active',gen_random_uuid(),'pause');
  begin
    perform vayad_private.control_group_collection(ws,manager,auth_session,'aal1',
      workflow,3,'paused',gen_random_uuid(),'resume');
    raise exception 'Removed manager approval permitted resuming a group workflow';
  exception when unique_violation then null; end;
end $$;
rollback;

-- Move the enrolled invoice out of scope before a due job can execute.
delete from public.invoice_folder_memberships where invoice_id = '98700000-0000-4000-8000-000000000010';
-- Move only the first scheduled job to this instant in the disposable fixture.
update public.automation_jobs set run_at = clock_timestamp() - interval '1 minute'
  where invoice_id = '98700000-0000-4000-8000-000000000010' and step_index = 0;
