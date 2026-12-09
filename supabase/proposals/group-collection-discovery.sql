-- Requires 019, the reviewed invoice corrections and collection-enrollment proposals.
begin;

create index collection_assignments_invoice on public.automation_assignments(workspace_id,invoice_id);
create index group_collection_active
  on vayad_private.group_collection_workflows(workspace_id,id) where status = 'active';

create table vayad_private.group_collection_discovery_exceptions (
  workspace_id uuid not null,
  workflow_id uuid not null,
  revision integer not null,
  invoice_id uuid not null,
  recorded_at timestamptz not null default statement_timestamp(),
  primary key (workspace_id,workflow_id,revision,invoice_id),
  foreign key (workspace_id,workflow_id,revision)
    references vayad_private.group_collection_approvals(workspace_id,workflow_id,revision) on delete cascade,
  foreign key (workspace_id,invoice_id) references public.invoices(workspace_id,id) on delete cascade
);
create index group_discovery_exception_invoice
  on vayad_private.group_collection_discovery_exceptions(workspace_id,invoice_id);
alter table vayad_private.group_collection_discovery_exceptions enable row level security;
revoke all on vayad_private.group_collection_discovery_exceptions
  from public, anon, authenticated, vayad_worker, vayad_collection_runner, vayad_group_collection_api;

-- Both enrollment paths share the checked assignment and job writer.
create function vayad_private.insert_collection_schedule(
  p_workspace uuid,p_actor uuid,p_invoice uuid,p_rule text,p_connection uuid,p_assignment uuid,p_jobs jsonb
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  step_count integer;
  job_count integer;
  prior public.automation_assignments;
begin
  if p_assignment is null or p_jobs is null or jsonb_typeof(p_jobs) <> 'array'
      or octet_length(p_jobs::text) > 16384 then
    raise exception 'Invalid collection schedule' using errcode = '22023';
  end if;
  select jsonb_array_length(r.definition->'steps') into step_count
    from public.automation_rule_versions r where (r.workspace_id,r.id) = (p_workspace,p_rule);
  job_count := jsonb_array_length(p_jobs);
  if step_count is null or step_count <> job_count or job_count not between 1 and 12 then
    raise exception 'Collection schedule does not match approved steps' using errcode = '22023';
  end if;
  select a.* into prior from public.automation_assignments a where a.id = p_assignment;
  if found then
    if (prior.workspace_id,prior.invoice_id,prior.rule_version_id,prior.connection_id)
      is distinct from (p_workspace,p_invoice,p_rule,p_connection) then
      raise exception 'Collection assignment identifier conflict' using errcode = '23505';
    end if;
    return (select count(*)::integer from public.automation_jobs j
      where (j.workspace_id,j.assignment_id,j.occurrence) = (p_workspace,p_assignment,0));
  end if;
  if exists (select from jsonb_to_recordset(p_jobs) j(step_index int,run_at timestamptz,local_intent text)
             where j.step_index is null or j.step_index not between 0 and step_count - 1
                or j.run_at is null or not isfinite(j.run_at)
                or j.local_intent is null or j.local_intent::timestamptz is distinct from j.run_at) then
    raise exception 'Invalid collection schedule occurrence' using errcode = '22023';
  end if;
  insert into public.automation_assignments(id,workspace_id,invoice_id,rule_version_id,connection_id)
    values (p_assignment,p_workspace,p_invoice,p_rule,p_connection);
  insert into public.automation_jobs(workspace_id,invoice_id,assignment_id,rule_version_id,
    step_index,run_at,local_intent,idempotency_key)
    select p_workspace,p_invoice,p_assignment,p_rule,j.step_index,j.run_at,j.local_intent,
      encode(sha256(convert_to(concat_ws('|',p_workspace,p_invoice,p_rule,j.step_index,0,'step'),'UTF8')),'hex')
    from jsonb_to_recordset(p_jobs) j(step_index int,run_at timestamptz,local_intent text);
  insert into public.audit_events(workspace_id,actor,action,detail)
    values (p_workspace,p_actor::text,'workflow.assign',
      jsonb_build_object('invoice_id',p_invoice,'assignment_id',p_assignment,'version',p_rule,'job_count',job_count));
  return job_count;
end $$;
revoke all on function vayad_private.insert_collection_schedule(uuid,uuid,uuid,text,uuid,uuid,jsonb)
  from public, anon, authenticated, vayad_collection_runner, vayad_collection_enroller;

create or replace function vayad_private.record_collection_enrollment(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_invoice uuid,p_rule text,p_connection uuid,
  p_assignment uuid,p_jobs jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from vayad_private.lock_collection_enrollment(
    p_workspace,p_actor,p_session,p_aal,p_invoice,p_rule,p_connection);
  if not found then raise exception 'Collection enrollment unavailable' using errcode = '42501'; end if;
  if exists (select from vayad_private.group_collection_enrollments n
    where (n.workspace_id,n.invoice_id) = (p_workspace,p_invoice) and n.assignment_id <> p_assignment) then
    raise exception 'Invoice already has a group enrollment' using errcode = '23505';
  end if;
  return vayad_private.insert_collection_schedule(
    p_workspace,p_actor,p_invoice,p_rule,p_connection,p_assignment,p_jobs);
end $$;

create function vayad_private.group_scope_matches(
  v vayad_private.group_collection_versions,p_invoice uuid,p_client uuid
) returns boolean language sql security invoker set search_path = '' as $$
    select (v.all_folders or exists (select from public.invoice_folder_memberships f
      where (f.workspace_id,f.invoice_id) = (v.workspace_id,p_invoice) and f.folder_id = any(v.folder_ids)
      for key share of f))
      and (v.all_clients or p_client = any(v.client_ids) or exists (
        select from public.collection_client_group_memberships x
        where (x.workspace_id,x.client_id) = (v.workspace_id,p_client) and x.group_id = any(v.group_ids)
        for key share of x))
$$;
revoke all on function vayad_private.group_scope_matches(vayad_private.group_collection_versions,uuid,uuid)
  from public,anon,authenticated;

create function vayad_private.claim_group_collection_candidate()
returns table(workspace_id uuid,workflow_id uuid,revision integer,invoice_id uuid,
  definition text,digest text,approved_at timestamptz,issue_date date,due_date date)
language plpgsql security definer set search_path = '' as $$
begin
  -- The claim and commit run in the existing collection lock order. Direct
  -- group and invoice locks fence concurrent admin commands and corrections.
  if not pg_try_advisory_xact_lock(hashtextextended('vayad.collection',0)) then return; end if;
  return query
    select g.workspace_id,g.id,v.revision,i.id,r.definition::text,r.digest,r.approved_at,i.issue_date,i.due_date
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
      and i.due_date = (statement_timestamp() at time zone zone.name)::date + 3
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
      and vayad_private.group_scope_matches(v,i.id,i.client_id)
    order by i.due_date,g.workspace_id,g.id,i.id limit 1
    for no key update of i,g skip locked for share of release,w,manager,approver,r,e,c;
end $$;

create function vayad_private.finish_group_collection_candidate(
  p_workspace uuid,p_workflow uuid,p_revision integer,p_invoice uuid,p_jobs jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  candidate record;
  approval vayad_private.group_collection_approvals;
  connection uuid;
  assignment uuid := gen_random_uuid();
  jobs integer;
begin
  select * into candidate from vayad_private.claim_group_collection_candidate();
  if not found or (candidate.workspace_id,candidate.workflow_id,candidate.revision,candidate.invoice_id)
    is distinct from (p_workspace,p_workflow,p_revision,p_invoice) then return 0; end if;
  if p_jobs is null then
    insert into vayad_private.group_collection_discovery_exceptions(workspace_id,workflow_id,revision,invoice_id)
      values (p_workspace,p_workflow,p_revision,p_invoice);
    insert into public.audit_events(workspace_id,actor,action,detail)
      values (p_workspace,'system','group_collection.schedule_review',
        jsonb_build_object('workflow_id',p_workflow,'revision',p_revision,'invoice_id',p_invoice));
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

-- Only an existing in-transaction worker claim can use this recheck. The
-- configured group must remain active and its originally approved scope still applies.
create function vayad_private.preflight_claimed_group_job(p_worker uuid,p_job uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  job public.automation_jobs;
  enrollment vayad_private.group_collection_enrollments;
begin
  select j.* into job from public.automation_jobs j where j.id = p_job and j.state = 'leased'
    and j.lease_owner = p_worker::text || ':' || pg_current_xact_id()::text || ':ready'
    and j.lease_until > clock_timestamp();
  if not found then return false; end if;
  select n.* into enrollment from vayad_private.group_collection_enrollments n
    where (n.workspace_id,n.assignment_id) = (job.workspace_id,job.assignment_id);
  if not found then return true; end if;
  perform 1 from vayad_private.group_collection_workflows w
    join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision) = (enrollment.workspace_id,enrollment.workflow_id,enrollment.revision)
    join vayad_private.group_collection_approvals ap
      on (ap.workspace_id,ap.workflow_id,ap.revision) = (v.workspace_id,v.workflow_id,v.revision)
    join public.workspace_members m on (m.workspace_id,m.user_id) = (ap.workspace_id,ap.approved_by)
    join vayad_private.workspace_issuance_releases release on release.workspace_id = w.workspace_id
    join public.email_connections e on (e.workspace_id,e.id) = (v.workspace_id,v.connection_id)
    join public.invoices i on (i.workspace_id,i.id) = (job.workspace_id,job.invoice_id)
    join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
    where (w.workspace_id,w.id) = (enrollment.workspace_id,enrollment.workflow_id)
      and w.status = 'active' and m.role in ('owner','admin')
      and ap.rule_version_id = job.rule_version_id
      and e.provider = 'fake' and e.status = 'connected' and not c.opted_out
      and release.collection_enabled and release.revoked_at is null
      and clock_timestamp() >= release.authorized_at and clock_timestamp() < release.expires_at
      and vayad_private.group_scope_matches(v,i.id,i.client_id)
      and not exists (select from vayad_private.invoice_corrections correction
        where (correction.workspace_id,correction.invoice_id) = (i.workspace_id,i.id))
    for share of m,release;
  return found;
end $$;

-- The original claim still owns the fences, payment facts and queue order.
-- Install a mandatory database check at the original entry point so all
-- collection worker binary versions receive the same scope gate.
alter function vayad_private.claim_collection_job(uuid) rename to claim_collection_job_before_group;
revoke all on function vayad_private.claim_collection_job_before_group(uuid)
  from public,anon,authenticated,vayad_collection_runner,vayad_worker;

create function vayad_private.claim_collection_job(p_worker uuid)
returns table(job_id uuid,gate text,details jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  select q.job_id,q.gate,q.details into job_id,gate,details
    from vayad_private.claim_collection_job_before_group(p_worker) q;
  if not found then return; end if;
  if gate = 'ready' and not vayad_private.preflight_claimed_group_job(p_worker,job_id) then
    gate := 'invalid_approval';
    details := null;
    update public.automation_jobs j set lease_owner = p_worker::text || ':' ||
      pg_current_xact_id()::text || ':invalid_approval' where j.id = job_id;
  end if;
  return next;
end $$;

revoke all on function vayad_private.claim_collection_job(uuid), vayad_private.claim_group_collection_candidate(),
  vayad_private.finish_group_collection_candidate(uuid,uuid,integer,uuid,jsonb),
  vayad_private.preflight_claimed_group_job(uuid,uuid) from public,anon,authenticated;
grant execute on function vayad_private.claim_collection_job(uuid), vayad_private.claim_group_collection_candidate(),
  vayad_private.finish_group_collection_candidate(uuid,uuid,integer,uuid,jsonb) to vayad_collection_runner;
commit;
