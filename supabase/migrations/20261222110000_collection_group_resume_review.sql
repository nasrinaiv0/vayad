-- Resuming a group must not restart an invoice that still needs a payment review. Apply the
-- dispute, pending payment and proof checks that control_collection_assignment already uses.
-- These assignments stay paused until a manager resumes them after the review. The rest of the
-- function matches migration 019, and create or replace keeps its existing grants.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function vayad_private.control_group_collection(p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_workflow uuid, p_revision integer, p_status text, p_command uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  workflow vayad_private.group_collection_workflows;
  draft vayad_private.group_collection_versions;
  old_command record;
  version_id text;
  new_status text;
  new_active integer;
  result jsonb;
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if p_command is null or p_revision is null or p_action is null or p_status is null
    or p_action not in ('activate','pause','resume','stop') then
    raise exception 'Invalid collection command' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('vayad.collection',0));
  select w.* into workflow from vayad_private.group_collection_workflows w
    where (w.workspace_id,w.id) = (p_workspace,p_workflow) for update;
  if not found then raise exception 'Collection workflow unavailable' using errcode = '42501'; end if;
  select a.actor,a.detail into old_command from public.audit_events a
    where a.workspace_id = p_workspace and a.action = 'group_collection.control'
      and a.detail->>'workflow_id' = p_workflow::text and a.detail->>'command_id' = p_command::text;
  if found then
    if (old_command.actor,old_command.detail->>'action',old_command.detail->>'status',old_command.detail->>'revision')
       is distinct from (p_actor::text,p_action,p_status,p_revision::text) then
      raise exception 'Collection command conflict' using errcode = '23505';
    end if;
    return old_command.detail->'result';
  end if;
  if (workflow.revision,workflow.status) is distinct from (p_revision,p_status)
    or (p_action = 'activate' and
      (workflow.status not in ('draft','active','stopped') or workflow.active_revision = p_revision))
    or (p_action = 'pause' and workflow.status <> 'active')
    or (p_action = 'resume' and workflow.status <> 'paused')
    or (p_action = 'stop' and workflow.status not in ('active','paused')) then
    raise exception 'Collection workflow changed' using errcode = '23505';
  end if;

  if p_action in ('activate','resume') then
    -- The only supported connection in this release is synthetic. A workspace
    -- release must also be current even in an isolated environment.
    select v.* into strict draft from vayad_private.group_collection_versions v
      where (v.workspace_id,v.workflow_id,v.revision) = (p_workspace,p_workflow,
            case when p_action = 'activate' then p_revision else workflow.active_revision end);
    perform 1 from vayad_private.workspace_issuance_releases r
      join public.email_connections e on (e.workspace_id,e.id) = (r.workspace_id,draft.connection_id)
      join public.workspaces w on w.id = r.workspace_id
      where r.workspace_id = p_workspace and r.collection_enabled and r.revoked_at is null
        and clock_timestamp() >= r.authorized_at and clock_timestamp() < r.expires_at
        and e.provider = 'fake' and e.status = 'connected' and not w.automation_paused
      for share of r,e,w;
    if not found then raise exception 'Collection activation unavailable' using errcode = '42501'; end if;
  end if;

  new_status := case p_action when 'pause' then 'paused' when 'stop' then 'stopped' else 'active' end;
  new_active := workflow.active_revision;
  if p_action = 'activate' then
    version_id := vayad_private.approve_collection_rule(
      p_workspace,p_actor,p_session,p_aal,draft.definition,draft.digest);
    perform 1 from public.automation_rule_versions r join public.workspace_members m
      on (m.workspace_id,m.user_id) = (r.workspace_id,r.approved_by)
      where (r.workspace_id,r.id) = (p_workspace,version_id) and m.role in ('owner','admin') for share of m;
    if not found then
      raise exception 'A new rule revision requires approval by a current manager' using errcode = '23505';
    end if;
    insert into vayad_private.group_collection_approvals(workspace_id,workflow_id,revision,rule_version_id,approved_by)
      values (p_workspace,p_workflow,p_revision,version_id,p_actor);
    new_active := p_revision;
  elsif p_action = 'resume' then
    perform 1 from vayad_private.group_collection_approvals a
      join public.automation_rule_versions r on (r.workspace_id,r.id) = (a.workspace_id,a.rule_version_id)
      join public.workspace_members m on (m.workspace_id,m.user_id) = (a.workspace_id,a.approved_by)
      join public.workspace_members approver on (approver.workspace_id,approver.user_id) = (r.workspace_id,r.approved_by)
      where (a.workspace_id,a.workflow_id,a.revision) = (p_workspace,p_workflow,workflow.active_revision)
        and r.status = 'active' and m.role in ('owner','admin') and approver.role in ('owner','admin')
      for share of r,m,approver;
    if not found then
      raise exception 'Group workflow requires a new approval' using errcode = '23505';
    end if;
  end if;
  update vayad_private.group_collection_workflows set status = new_status,active_revision = new_active
    where (workspace_id,id) = (p_workspace,p_workflow);
  if p_action in ('pause','resume','stop') then
    update public.automation_assignments a set
      status = case p_action when 'pause' then 'paused' when 'stop' then 'stopped' else 'active' end,
      stop_reason = case p_action when 'pause' then 'group pause' when 'stop' then 'group stop' else '' end
      from vayad_private.group_collection_enrollments n
      where (n.workspace_id,n.workflow_id) = (p_workspace,p_workflow)
        and (a.workspace_id,a.id) = (n.workspace_id,n.assignment_id)
        and (case p_action
          when 'pause' then a.status = 'active'
          when 'stop' then a.status in ('active','paused')
          else a.status = 'paused' and a.stop_reason = 'group pause'
            and not exists (select from public.automation_jobs j where (j.workspace_id,j.assignment_id) =
                 (a.workspace_id,a.id) and j.state in ('dispatch_pending','unknown'))
            and not exists (select from vayad_private.invoice_corrections correction
                 where (correction.workspace_id,correction.invoice_id) = (a.workspace_id,a.invoice_id))
            and not exists (select from public.invoices i
                 where (i.workspace_id,i.id) = (a.workspace_id,a.invoice_id) and i.disputed)
            and not exists (select from public.payments p
                 where (p.workspace_id,p.invoice_id) = (a.workspace_id,a.invoice_id) and p.status = 'pending')
            and not exists (select from public.payment_proofs p
                 where (p.workspace_id,p.invoice_id) = (a.workspace_id,a.invoice_id) and p.status = 'pending_review')
        end);
    if p_action = 'stop' then
      update public.automation_jobs j set state = 'cancelled', reason = 'group stop',
        lease_owner = null, lease_until = null
        from vayad_private.group_collection_enrollments n
        where (n.workspace_id,n.workflow_id) = (p_workspace,p_workflow)
          and (j.workspace_id,j.assignment_id) = (n.workspace_id,n.assignment_id)
          and j.state in ('scheduled','retry_scheduled','leased');
    end if;
  end if;

  result := jsonb_build_object('id',p_workflow,'status',new_status,'revision',p_revision,'active_revision',new_active);
  insert into public.audit_events(workspace_id,actor,action,detail)
    values (p_workspace,p_actor::text,'group_collection.control',
      jsonb_build_object('workflow_id',p_workflow,'command_id',p_command,'action',p_action,
        'revision',p_revision,'status',p_status,'result',result));
  return result;
end $function$;
commit;
