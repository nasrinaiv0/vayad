-- ISOLATED PROPOSAL. Requires collection controls and the explicit workspace release gate.
begin;
alter table vayad_private.workspace_issuance_releases
  add column collection_enabled boolean not null default false;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_collection_enroller') then
    create role vayad_collection_enroller nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_collection_enroller;

create function vayad_private.require_collection_manager(p_workspace uuid,p_actor uuid,p_session uuid,p_aal text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor,p_session,p_aal);
  perform 1 from public.workspace_members
    where (workspace_id,user_id) = (p_workspace,p_actor) and role in ('owner','admin') for share;
  if not found then raise exception 'Collection enrollment unavailable' using errcode = '42501'; end if;
end $$;
revoke all on function vayad_private.require_collection_manager(uuid,uuid,uuid,text)
  from public, anon, authenticated, vayad_collection_enroller;

create function vayad_private.approve_collection_rule(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_definition jsonb,p_digest text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  version text;
  approval record;
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
     or p_definition is null or jsonb_typeof(p_definition) <> 'object'
     or octet_length(p_definition::text) > 32768 then
    raise exception 'Invalid rule definition' using errcode = '22023';
  end if;
  version := 'rv_' || left(encode(sha256(convert_to(p_workspace::text || ':' || p_digest,'UTF8')),'hex'),24);
  insert into public.automation_rule_versions(id,workspace_id,definition,digest,approved_by)
    values (version,p_workspace,p_definition,p_digest,p_actor) on conflict do nothing;
  if found then
    insert into public.audit_events(workspace_id,actor,action,detail)
      values (p_workspace,p_actor::text,'rule.approve',jsonb_build_object('version',version,'digest',p_digest));
  else
    select r.workspace_id,r.definition,r.digest,r.status into strict approval
      from public.automation_rule_versions r where r.id = version;
    if (approval.workspace_id,approval.definition,approval.digest,approval.status)
      is distinct from (p_workspace,p_definition,p_digest,'active'::text) then
      raise exception 'Rule version conflicts with an existing approval' using errcode = '23505';
    end if;
  end if;
  return version;
end $$;
revoke all on function vayad_private.approve_collection_rule(uuid,uuid,uuid,text,jsonb,text)
  from public,anon,authenticated;
grant execute on function vayad_private.approve_collection_rule(uuid,uuid,uuid,text,jsonb,text)
  to vayad_collection_enroller;

create function vayad_private.lock_collection_enrollment(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_invoice uuid,p_rule text,p_connection uuid
) returns table(definition jsonb,digest text,approved_at timestamptz,issue_date date,due_date date)
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vayad.collection',0));
  perform 1 from vayad_private.workspace_issuance_releases r
    where r.workspace_id = p_workspace and r.collection_enabled and r.revoked_at is null
      and clock_timestamp() >= r.authorized_at and clock_timestamp() < r.expires_at for share;
  if not found then raise exception 'Collection enrollment requires clearance' using errcode = '42501'; end if;
  perform 1 from public.invoices i where (i.workspace_id,i.id) = (p_workspace,p_invoice) for no key update;
  return query select r.definition,r.digest,r.approved_at,i.issue_date,i.due_date
    from public.invoices i
    join public.workspaces w on w.id = i.workspace_id
    join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
    join public.automation_rule_versions r on (r.workspace_id,r.id) = (i.workspace_id,p_rule)
    join public.workspace_members a on (a.workspace_id,a.user_id) = (r.workspace_id,r.approved_by)
    join public.email_connections e on (e.workspace_id,e.id) = (i.workspace_id,p_connection)
    where (i.workspace_id,i.id) = (p_workspace,p_invoice)
      and i.lifecycle = 'issued' and not i.disputed and not w.automation_paused
      and not c.opted_out and c.email <> '' and e.status = 'connected'
      and r.status = 'active' and a.role in ('owner','admin') and r.approved_at <= statement_timestamp()
      and i.total_minor > coalesce((select sum(x.amount_minor) from public.payment_allocations x
                   where (x.workspace_id,x.invoice_id) = (i.workspace_id,i.id)), 0)
      and not exists (select from public.payments p
                   where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending')
      and not exists (select from public.payment_proofs p
                   where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending_review')
    for share of w,c,r,a,e;
end $$;
revoke all on function vayad_private.lock_collection_enrollment(uuid,uuid,uuid,text,uuid,text,uuid)
  from public,anon,authenticated;
grant execute on function vayad_private.lock_collection_enrollment(uuid,uuid,uuid,text,uuid,text,uuid)
  to vayad_collection_enroller;

create function vayad_private.record_collection_enrollment(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_invoice uuid,p_rule text,p_connection uuid,
  p_assignment uuid,p_jobs jsonb
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  approval record;
  prior public.automation_assignments;
  step_count integer;
  job_count integer;
begin
  select * into approval from vayad_private.lock_collection_enrollment(
    p_workspace,p_actor,p_session,p_aal,p_invoice,p_rule,p_connection);
  if not found then raise exception 'Collection enrollment unavailable' using errcode = '42501'; end if;
  if p_assignment is null or p_jobs is null or jsonb_typeof(p_jobs) <> 'array'
      or octet_length(p_jobs::text) > 16384 then
    raise exception 'Invalid collection schedule' using errcode = '22023';
  end if;
  step_count := jsonb_array_length(approval.definition->'steps');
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
revoke all on function vayad_private.record_collection_enrollment(uuid,uuid,uuid,text,uuid,text,uuid,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function vayad_private.record_collection_enrollment(uuid,uuid,uuid,text,uuid,text,uuid,uuid,jsonb)
  to vayad_collection_enroller;

commit;
