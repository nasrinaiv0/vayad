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
