-- A previous approval is not a perpetual subscription. Workers run without
-- a user session, so resolve the approver on the immutable approved revision.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create function vayad_private.collection_plan_active(p_approver uuid)
returns boolean language sql security invoker set search_path = '' as $$
  select exists (
    select from vayad_private.subscription_entitlements e
    where e.owner_id = p_approver and e.revoked_at is null
      and e.starts_at <= statement_timestamp() and e.valid_until > statement_timestamp()
    for share of e
  )
$$;
revoke all on function vayad_private.collection_plan_active(uuid)
  from public,anon,authenticated,vayad_worker,vayad_collection_runner,vayad_group_collection_api;

-- This predicate is already used during discovery, enrollment and preflight.
-- Filter in the candidate query so a lapsed first row cannot starve paid work.
create or replace function vayad_private.group_scope_matches(
  v vayad_private.group_collection_versions,p_invoice uuid,p_client uuid
) returns boolean language sql security invoker set search_path = '' as $$
  select exists (
    select from vayad_private.group_collection_approvals a
    where (a.workspace_id,a.workflow_id,a.revision) = (v.workspace_id,v.workflow_id,v.revision)
      and vayad_private.collection_plan_active(a.approved_by)
  ) and (v.all_folders or exists (
    select from public.invoice_folder_memberships f
    where (f.workspace_id,f.invoice_id) = (v.workspace_id,p_invoice) and f.folder_id = any(v.folder_ids)
    for key share of f
  )) and (v.all_clients or p_client = any(v.client_ids) or exists (
    select from public.collection_client_group_memberships x
    where (x.workspace_id,x.client_id) = (v.workspace_id,p_client) and x.group_id = any(v.group_ids)
    for key share of x
  ))
$$;

-- The same rule definition can be shared by different group approvals. For
-- direct jobs only, the rule's original approver is the authorizing manager.
-- Keep recovery of ambiguous dispatches and the existing transaction fence.
create or replace function vayad_private.claim_collection_job(p_worker uuid)
returns table(job_id uuid,gate text,details jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  approver uuid;
begin
  select q.job_id,q.gate,q.details into job_id,gate,details
    from vayad_private.claim_collection_job_before_group(p_worker) q;
  if not found then return; end if;
  if gate in ('ready','send_acknowledgment') then
    select case when n.assignment_id is null then r.approved_by else a.approved_by end
      into approver
      from public.automation_jobs j
      join public.automation_rule_versions r on (r.workspace_id,r.id) = (j.workspace_id,j.rule_version_id)
      left join vayad_private.group_collection_enrollments n
        on (n.workspace_id,n.assignment_id) = (j.workspace_id,j.assignment_id)
      left join vayad_private.group_collection_approvals a
        on (a.workspace_id,a.workflow_id,a.revision,a.rule_version_id) =
           (n.workspace_id,n.workflow_id,n.revision,j.rule_version_id)
      where j.id = job_id;
    if not vayad_private.collection_plan_active(approver)
        or (gate = 'ready' and not vayad_private.preflight_claimed_group_job(p_worker,job_id)) then
      gate := 'invalid_approval';
      details := null;
      update public.automation_jobs j set lease_owner = p_worker::text || ':' ||
        pg_current_xact_id()::text || ':invalid_approval' where j.id = job_id;
    end if;
  end if;
  return next;
end $$;

-- The legacy role has no group access. Restrict its direct queue by rule as
-- well, without granting it access to the entitlement table or user sessions.
create function vayad_private.legacy_collection_plan(p_workspace uuid,p_rule text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (
    select from public.automation_rule_versions r
    where (r.workspace_id,r.id) = (p_workspace,p_rule)
      and vayad_private.collection_plan_active(r.approved_by)
  )
$$;
revoke all on function vayad_private.legacy_collection_plan(uuid,text) from public,anon,authenticated;
grant execute on function vayad_private.legacy_collection_plan(uuid,text) to vayad_worker;
create policy legacy_plan_jobs on public.automation_jobs as restrictive to vayad_worker
  using (vayad_private.legacy_collection_plan(workspace_id,rule_version_id))
  with check (vayad_private.legacy_collection_plan(workspace_id,rule_version_id));
create policy legacy_plan_assignments on public.automation_assignments as restrictive to vayad_worker
  using (vayad_private.legacy_collection_plan(workspace_id,rule_version_id))
  with check (vayad_private.legacy_collection_plan(workspace_id,rule_version_id));
commit;
