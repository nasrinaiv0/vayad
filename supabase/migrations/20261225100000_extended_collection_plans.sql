-- Group collection plans can have up to twelve steps, and can start more than three days before the due date.
-- No table or row changes. The four-step plan keeps joining invoices three days before they are due.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- services/api/automation.py lead_days works out the same number for previews.
create function vayad_private.collection_lead_days(p_definition jsonb) returns integer
language sql immutable set search_path = '' as $$
  select greatest(3, coalesce(max(-(step->'schedule'->>'offset_days')::integer), 3))
  from jsonb_array_elements(p_definition->'steps') step
  where step->'schedule'->>'offset_days' ~ '^-[0-9]{1,2}$'
$$;
revoke all on function vayad_private.collection_lead_days(jsonb)
  from public,anon,authenticated,vayad_worker,vayad_collection_runner,vayad_group_collection_api;

-- Both functions below are the ones from 20261219155800, except for the number of days ahead.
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
    -- The day an invoice joins depends on the plan's first step.
    cross join lateral (select (statement_timestamp() at time zone zone.name)::date
                               + vayad_private.collection_lead_days(v.definition) as due_date) cohort
    join public.invoices i on i.workspace_id = g.workspace_id
      and case when late then i.due_date < cohort.due_date else i.due_date = cohort.due_date end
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
         (statement_timestamp() at time zone (v.definition->>'timezone'))::date
           + vayad_private.collection_lead_days(v.definition)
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

-- The one from 20261220050000, except that it reads every step instead of the first four.
create or replace function vayad_private.read_group_collection_history(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,
  p_before bigint,p_limit integer,p_review_only boolean
) returns setof jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if not vayad_private.collection_plan_active(p_actor) then
    raise exception 'Collection history unavailable' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 26 or p_review_only is null or p_before <= 0 then
    raise exception 'Invalid collection history window' using errcode = '22023';
  end if;
  return query
    select jsonb_build_object(
      'id',e.id::text,'recorded_at',e.at,'workflow_name',v.definition->>'name',
      'revision',v.revision,'timezone',v.definition->>'timezone','invoice_number',i.number,
      'status',coalesce(a.status,'held'),'hold',ref.hold,
      'steps',coalesce(jobs.steps,'[]'::jsonb))
    from public.audit_events e
    join public.invoices i on i.workspace_id=p_workspace and i.id=case
      when (e.detail->>'invoice_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (e.detail->>'invoice_id')::uuid end
    -- Require an actual enrollment or exception. A generic workflow event
    -- or an invoice number alone cannot identify a group collection.
    join lateral (
      select n.workflow_id,n.revision,n.assignment_id,null::text as hold
        from vayad_private.group_collection_enrollments n
        where e.action='workflow.assign' and (n.workspace_id,n.invoice_id)=(p_workspace,i.id)
          and n.assignment_id::text=e.detail->>'assignment_id'
      union all
      select x.workflow_id,x.revision,null::uuid,case e.detail->>'reason'
          when 'missed_date' then 'missed_date' when 'invalid_schedule' then 'invalid_schedule'
          else 'schedule_review' end
        from vayad_private.group_collection_discovery_exceptions x
        where e.action='group_collection.schedule_review'
          and (x.workspace_id,x.invoice_id)=(p_workspace,i.id)
          and x.workflow_id::text=e.detail->>'workflow_id' and x.revision::text=e.detail->>'revision'
    ) ref on true
    join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision)=(p_workspace,ref.workflow_id,ref.revision)
    left join public.automation_assignments a
      on (a.workspace_id,a.invoice_id,a.id)=(p_workspace,i.id,ref.assignment_id)
    left join lateral (
      select jsonb_agg(jsonb_build_object(
          'step_index',j.step_index,'name',v.definition->'steps'->j.step_index->>'name',
          'run_at',j.run_at,'retry_at',case when j.state='retry_scheduled' then j.next_attempt_at end,
          'state',case when j.state='completed' and j.action='request_review' then 'review' else j.state end
        ) order by j.run_at,j.step_index) as steps,
        bool_or(j.state in ('failed','unknown','bounced','dead_letter')
          or (j.state='completed' and j.action='request_review')) as needs_review
      from public.automation_jobs j
      where (j.workspace_id,j.invoice_id,j.assignment_id,j.rule_version_id)
        = (p_workspace,i.id,a.id,a.rule_version_id) and j.step_index between 0 and 11
    ) jobs on a.id is not null
    where e.workspace_id=p_workspace and e.action in ('workflow.assign','group_collection.schedule_review')
      and (p_before is null or e.id<p_before) and (a.id is not null or ref.hold is not null)
      and (not p_review_only or ref.hold is not null or jobs.needs_review)
    order by e.id desc limit p_limit;
end $$;
commit;
