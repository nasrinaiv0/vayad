-- Preserve CX13 locks, scope, role grants and approval checks. A late candidate
-- can only enter the existing review queue, never the delivery queue.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function vayad_private.claim_group_collection_candidate()
returns table(workspace_id uuid,workflow_id uuid,revision integer,invoice_id uuid,
  definition text,digest text,approved_at timestamptz,issue_date date,due_date date)
language plpgsql security definer set search_path = '' as $$
declare
  late boolean;
  pick record;
begin
  -- The claim and commit run in the existing collection lock order. Direct
  -- group and invoice locks fence concurrent admin commands and corrections.
  if not pg_try_advisory_xact_lock(hashtextextended('vayad.collection',0)) then return; end if;
  -- Select the current local date independently. Never touch historical scope locks
  -- while handling an on-time invoice. Older workers cannot enter the second pass.
  foreach late in array array[false,true] loop
    if late and current_setting('vayad.review_missed',true) is distinct from 'on' then return; end if;
    for pick in
    select g.workspace_id,g.id as workflow,v as version,i.id as invoice,i.client_id,
           r.definition::text as definition,r.digest,r.approved_at,i.issue_date,i.due_date
    from vayad_private.group_collection_workflows g
    join vayad_private.group_collection_approvals ap
      on (ap.workspace_id,ap.workflow_id,ap.revision) = (g.workspace_id,g.id,g.active_revision)
    join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision) = (ap.workspace_id,ap.workflow_id,ap.revision)
    join public.automation_rule_versions r on (r.workspace_id,r.id) = (ap.workspace_id,ap.rule_version_id)
    join public.workspaces w on w.id = g.workspace_id
    join vayad_private.workspace_issuance_releases release on release.workspace_id = g.workspace_id
    join public.workspace_members manager
      on (manager.workspace_id,manager.user_id) = (g.workspace_id,ap.approved_by)
    join public.workspace_members approver
      on (approver.workspace_id,approver.user_id) = (r.workspace_id,r.approved_by)
    join public.email_connections e on (e.workspace_id,e.id) = (v.workspace_id,v.connection_id)
    join pg_catalog.pg_timezone_names zone on zone.name = v.definition->>'timezone'
    join public.invoices i on i.workspace_id = g.workspace_id
      and case when late then i.due_date < (statement_timestamp() at time zone zone.name)::date + 3
               else i.due_date = (statement_timestamp() at time zone zone.name)::date + 3 end
    join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
    where g.status = 'active' and not w.automation_paused and e.provider = 'fake' and e.status = 'connected'
      and release.collection_enabled and release.revoked_at is null
      and clock_timestamp() >= release.authorized_at and clock_timestamp() < release.expires_at
      and r.status = 'active' and r.digest = v.digest and r.approved_at <= statement_timestamp()
      and manager.role in ('owner','admin') and approver.role in ('owner','admin')
      and i.lifecycle = 'issued' and not i.disputed and not c.opted_out
      and octet_length(c.email) <= 254 and c.email ~ '^[^[:space:]@]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
      and i.total_minor > coalesce((select sum(a.amount_minor) from public.payment_allocations a
          where (a.workspace_id,a.invoice_id) = (i.workspace_id,i.id)),0)
      and not exists (select from vayad_private.invoice_corrections x
        where (x.workspace_id,x.invoice_id) = (i.workspace_id,i.id))
      and not exists (select from public.payments p
        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending')
      and not exists (select from public.payment_proofs p
        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending_review')
      and not exists (select from public.automation_assignments a
        where (a.workspace_id,a.invoice_id) = (i.workspace_id,i.id))
      and not exists (select from vayad_private.group_collection_discovery_exceptions x
        where (x.workspace_id,x.workflow_id,x.revision,x.invoice_id) = (g.workspace_id,g.id,v.revision,i.id))
      -- Cheap, non-locking prefilters keep expired and unrelated work out of
      -- the bounded scan. The existing locking authorization check below is definitive.
      and exists (select from vayad_private.subscription_entitlements t
        where t.owner_id=ap.approved_by and t.revoked_at is null
          and t.starts_at <= statement_timestamp() and t.valid_until > statement_timestamp())
      and (v.all_folders or exists (select from public.invoice_folder_memberships f
        where (f.workspace_id,f.invoice_id)=(v.workspace_id,i.id) and f.folder_id=any(v.folder_ids)))
      and (v.all_clients or i.client_id=any(v.client_ids) or exists (
        select from public.collection_client_group_memberships m
          where (m.workspace_id,m.client_id)=(v.workspace_id,i.client_id) and m.group_id=any(v.group_ids)))
    order by i.due_date,g.workspace_id,g.id,i.id
    limit 32
    for no key update of i,g skip locked for share of release,w,manager,approver,r,e,c
    loop
      if vayad_private.group_scope_matches(pick.version,pick.invoice,pick.client_id) then
        return query select pick.workspace_id,pick.workflow,(pick.version).revision,pick.invoice,
                            pick.definition,pick.digest,pick.approved_at,pick.issue_date,pick.due_date;
        return;
      end if;
    end loop;
  end loop;
end $$;

create or replace function vayad_private.finish_group_collection_candidate(
  p_workspace uuid,p_workflow uuid,p_revision integer,p_invoice uuid,p_jobs jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  candidate record;
  approval vayad_private.group_collection_approvals;
  connection uuid;
  assignment uuid := gen_random_uuid();
  jobs integer;
  missed boolean;
begin
  select * into candidate from vayad_private.claim_group_collection_candidate();
  if not found or (candidate.workspace_id,candidate.workflow_id,candidate.revision,candidate.invoice_id)
    is distinct from (p_workspace,p_workflow,p_revision,p_invoice) then return 0; end if;
  -- Never trust worker-supplied jobs to authorize a late enrollment.
  select candidate.due_date is distinct from
         (statement_timestamp() at time zone (v.definition->>'timezone'))::date + 3
    into strict missed from vayad_private.group_collection_versions v
    where (v.workspace_id,v.workflow_id,v.revision) = (p_workspace,p_workflow,p_revision);
  if missed or p_jobs is null then
    insert into vayad_private.group_collection_discovery_exceptions(workspace_id,workflow_id,revision,invoice_id)
      values (p_workspace,p_workflow,p_revision,p_invoice);
    insert into public.audit_events(workspace_id,actor,action,detail)
      values (p_workspace,'system','group_collection.schedule_review',
        jsonb_build_object('workflow_id',p_workflow,'revision',p_revision,'invoice_id',p_invoice,
          'reason',case when missed then 'missed_date' else 'invalid_schedule' end));
    return -1;
  end if;
  select a.* into strict approval from vayad_private.group_collection_approvals a
    where (a.workspace_id,a.workflow_id,a.revision) = (p_workspace,p_workflow,p_revision);
  select v.connection_id into strict connection from vayad_private.group_collection_versions v
    where (v.workspace_id,v.workflow_id,v.revision) = (p_workspace,p_workflow,p_revision);
  jobs := vayad_private.insert_collection_schedule(p_workspace,approval.approved_by,p_invoice,
    approval.rule_version_id,connection,assignment,p_jobs);
  insert into vayad_private.group_collection_enrollments(workspace_id,workflow_id,revision,invoice_id,assignment_id)
    values (p_workspace,p_workflow,p_revision,p_invoice,assignment);
  return jobs;
end $$;

commit;
