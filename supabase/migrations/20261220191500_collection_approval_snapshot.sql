-- Keep the latest draft and the approved schedule separate. Fetch the
-- version and workflow state together, without exposing approval identities.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create function vayad_private.read_group_collection_approval(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_workflow uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if not vayad_private.collection_plan_active(p_actor) then
    raise exception 'Workflow approval unavailable' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'id',w.id,'status',w.status,'revision',w.revision,'active_revision',w.active_revision,
      'approval',jsonb_build_object(
        'revision',v.revision,'approved_at',a.approved_at,'rule',v.definition,'connection_id',v.connection_id,
        'scope',jsonb_build_object('all_folders',v.all_folders,'folder_ids',v.folder_ids,
          'all_clients',v.all_clients,'client_ids',v.client_ids,'client_group_ids',v.group_ids)))
    from vayad_private.group_collection_workflows w
    join vayad_private.group_collection_approvals a
      on (a.workspace_id,a.workflow_id,a.revision) = (w.workspace_id,w.id,w.active_revision)
    join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision) = (a.workspace_id,a.workflow_id,a.revision)
    where (w.workspace_id,w.id) = (p_workspace,p_workflow)
  );
end $$;
revoke all on function vayad_private.read_group_collection_approval(uuid,uuid,uuid,text,uuid)
  from public,anon,authenticated,vayad_worker,vayad_collection_runner;
grant execute on function vayad_private.read_group_collection_approval(uuid,uuid,uuid,text,uuid)
  to vayad_group_collection_api;
commit;
