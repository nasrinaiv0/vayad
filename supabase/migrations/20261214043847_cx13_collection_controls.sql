-- ISOLATED PROPOSAL. Apply after the verified identity and collection worker SQL.
begin;

create unique index collection_control_command on public.audit_events(
  workspace_id, (detail->>'assignment_id'), (detail->>'command_id')
) where action = 'automation.control';

create function vayad_private.control_collection_assignment(
  p_workspace uuid, p_assignment uuid, p_command uuid, p_action text, p_expected_status text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  assignment public.automation_assignments;
  before_status text;
  after_status text;
  previous record;
begin
  if p_command is null or p_action is null or p_action not in ('pause', 'resume', 'stop')
     or p_expected_status is null or p_expected_status not in ('active', 'paused') then
    raise exception 'Invalid collection command' using errcode = '22023';
  end if;
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Collection command unavailable' using errcode = '42501';
  end if;
  perform 1 from public.workspace_members m
    where (m.workspace_id, m.user_id) = (p_workspace, actor) and m.role in ('owner', 'admin') for share;
  if not found then raise exception 'Collection command unavailable' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vayad.collection', 0));

  select a.* into assignment from public.automation_assignments a
    where (a.workspace_id, a.id) = (p_workspace, p_assignment) for update;
  if not found then raise exception 'Collection command unavailable' using errcode = '42501'; end if;
  select e.actor, e.detail into previous from public.audit_events e
    where e.workspace_id = p_workspace and e.action = 'automation.control'
      and e.detail->>'assignment_id' = p_assignment::text
      and e.detail->>'command_id' = p_command::text;
  if found then
    if (previous.actor, previous.detail->>'action', previous.detail->>'before')
        is distinct from (actor::text, p_action, p_expected_status) then
      raise exception 'Collection command identifier conflict' using errcode = '23505';
    end if;
    return previous.detail->>'after';
  end if;

  before_status := assignment.status;
  if before_status is distinct from p_expected_status
     or (p_action = 'pause' and before_status <> 'active')
     or (p_action = 'resume' and before_status <> 'paused') then
    raise exception 'Collection assignment state changed' using errcode = '23514';
  end if;

  if p_action = 'resume' then
    -- Lock shared business facts through commit. The worker rechecks on every claim.
    perform 1 from public.invoices i where (i.workspace_id,i.id) = (p_workspace,assignment.invoice_id)
      for no key update;
    perform 1 from public.invoices i
      join public.workspaces w on w.id = i.workspace_id
      join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
      join public.automation_rule_versions r
        on (r.workspace_id,r.id) = (p_workspace,assignment.rule_version_id)
      join public.workspace_members approver
        on (approver.workspace_id,approver.user_id) = (p_workspace,r.approved_by)
      join public.email_connections e on (e.workspace_id,e.id) = (p_workspace,assignment.connection_id)
      where (i.workspace_id,i.id) = (p_workspace,assignment.invoice_id)
        and i.lifecycle = 'issued' and not i.disputed and not w.automation_paused
        and not c.opted_out and c.email <> '' and e.status = 'connected'
        and r.status = 'active' and r.approved_at <= statement_timestamp()
        and approver.role in ('owner','admin')
        and i.total_minor > coalesce((select sum(x.amount_minor) from public.payment_allocations x
                       where (x.workspace_id,x.invoice_id) = (i.workspace_id,i.id)), 0)
        and not exists (select from public.automation_jobs j
                        where (j.workspace_id,j.assignment_id) = (p_workspace,p_assignment)
                          and j.state in ('dispatch_pending','unknown'))
        and not exists (select from public.payments p
                        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending')
        and not exists (select from public.payment_proofs p
                        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending_review')
      for share of w,c,r,approver,e;
    if not found then
      raise exception 'Collection requires owner review before resuming' using errcode = '23514';
    end if;
  end if;

  after_status := case p_action when 'pause' then 'paused' when 'resume' then 'active' else 'stopped' end;
  update public.automation_assignments set status = after_status,
    stop_reason = case p_action when 'pause' then 'manual pause' when 'stop' then 'manual stop' else '' end
    where (workspace_id,id) = (p_workspace,p_assignment);
  if p_action = 'stop' then
    update public.automation_jobs set state = 'cancelled', lease_owner = null, lease_until = null,
      reason = 'manual stop'
      where (workspace_id,assignment_id) = (p_workspace,p_assignment)
        and state in ('scheduled','retry_scheduled','leased');
  end if;
  insert into public.audit_events(workspace_id,actor,action,detail)
    values (p_workspace,actor::text,'automation.control',
      jsonb_build_object('assignment_id',p_assignment,'command_id',p_command,'action',p_action,
                        'before',before_status,'after',after_status));
  return after_status;
end $$;

create function public.control_collection_assignment(
  p_workspace uuid, p_assignment uuid, p_command uuid, p_action text, p_expected_status text
) returns text language sql security invoker set search_path = '' as $$
  select vayad_private.control_collection_assignment(p_workspace,p_assignment,p_command,p_action,p_expected_status)
$$;

revoke all on function vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text),
  public.control_collection_assignment(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text),
  public.control_collection_assignment(uuid,uuid,uuid,text,text) to authenticated;
revoke update (status,stop_reason) on public.automation_assignments from authenticated;
commit;
