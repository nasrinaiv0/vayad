-- Durable group configuration. Runtime stays gated and uses the existing collection queue.
begin;
do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_group_collection_api') then
    create role vayad_group_collection_api nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_group_collection_api;

create table vayad_private.group_collection_workflows (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id uuid not null,
  revision integer not null default 0 check (revision >= 0),
  active_revision integer check (active_revision between 1 and revision),
  status text not null default 'draft' check (status in ('draft','active','paused','stopped')),
  primary key (workspace_id,id),
  check ((status = 'draft') = (active_revision is null))
);
create table vayad_private.group_collection_versions (
  workspace_id uuid not null,
  workflow_id uuid not null,
  revision integer not null check (revision > 0),
  definition jsonb not null check (jsonb_typeof(definition) = 'object' and octet_length(definition::text) <= 32768),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  connection_id uuid,
  all_folders boolean not null,
  folder_ids uuid[] not null,
  all_clients boolean not null,
  client_ids uuid[] not null,
  group_ids uuid[] not null,
  primary key (workspace_id,workflow_id,revision),
  foreign key (workspace_id,workflow_id)
    references vayad_private.group_collection_workflows(workspace_id,id) on delete cascade,
  foreign key (workspace_id,connection_id) references public.email_connections(workspace_id,id),
  check (cardinality(folder_ids) <= 100 and cardinality(client_ids) <= 100 and cardinality(group_ids) <= 100),
  check (all_folders = (cardinality(folder_ids) = 0) and all_clients = (cardinality(client_ids) + cardinality(group_ids) = 0))
);
create index group_collection_connection on vayad_private.group_collection_versions(workspace_id,connection_id);
create table vayad_private.group_collection_approvals (
  workspace_id uuid not null,
  workflow_id uuid not null,
  revision integer not null,
  rule_version_id text not null,
  approved_by uuid not null,
  approved_at timestamptz not null default statement_timestamp(),
  primary key (workspace_id,workflow_id,revision),
  foreign key (workspace_id,workflow_id,revision)
    references vayad_private.group_collection_versions(workspace_id,workflow_id,revision) on delete cascade,
  foreign key (workspace_id,rule_version_id) references public.automation_rule_versions(workspace_id,id)
);
create index group_collection_approval_rule on vayad_private.group_collection_approvals(workspace_id,rule_version_id);
alter table vayad_private.group_collection_workflows
  add foreign key (workspace_id,id,active_revision)
  references vayad_private.group_collection_approvals(workspace_id,workflow_id,revision) deferrable initially deferred;

create table vayad_private.group_collection_enrollments (
  workspace_id uuid not null,
  workflow_id uuid not null,
  revision integer not null,
  invoice_id uuid not null,
  assignment_id uuid not null,
  primary key (workspace_id,workflow_id,invoice_id),
  unique (workspace_id,assignment_id),
  foreign key (workspace_id,workflow_id,revision)
    references vayad_private.group_collection_approvals(workspace_id,workflow_id,revision) on delete cascade,
  foreign key (workspace_id,invoice_id) references public.invoices(workspace_id,id) on delete cascade,
  foreign key (workspace_id,assignment_id)
    references public.automation_assignments(workspace_id,id) on delete cascade
);
create index group_collection_enrollment_approval
  on vayad_private.group_collection_enrollments(workspace_id,workflow_id,revision);
create index group_collection_enrollment_invoice
  on vayad_private.group_collection_enrollments(workspace_id,invoice_id);

alter table vayad_private.group_collection_workflows enable row level security;
alter table vayad_private.group_collection_versions enable row level security;
alter table vayad_private.group_collection_approvals enable row level security;
alter table vayad_private.group_collection_enrollments enable row level security;
revoke all on vayad_private.group_collection_workflows, vayad_private.group_collection_versions,
  vayad_private.group_collection_approvals, vayad_private.group_collection_enrollments
  from public, anon, authenticated, vayad_group_collection_api, vayad_collection_runner, vayad_worker;


create function vayad_private.protect_group_assignment_state() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from vayad_private.group_collection_enrollments n
      join vayad_private.group_collection_workflows w
        on (w.workspace_id,w.id) = (n.workspace_id,n.workflow_id)
      where (n.workspace_id,n.assignment_id) = (new.workspace_id,new.id) and w.status <> 'active') then
    raise exception 'Group workflow is held' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function vayad_private.protect_group_assignment_state() from public,anon,authenticated;
create trigger protect_group_assignment_state before update of status on public.automation_assignments
  for each row when (new.status = 'active' and old.status is distinct from new.status)
  execute function vayad_private.protect_group_assignment_state();

create function vayad_private.legacy_can_access_collection_assignment(p_workspace uuid,p_assignment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select from vayad_private.group_collection_enrollments n
    where (n.workspace_id,n.assignment_id) = (p_workspace,p_assignment))
$$;
revoke all on function vayad_private.legacy_can_access_collection_assignment(uuid,uuid)
  from public,anon,authenticated;
grant execute on function vayad_private.legacy_can_access_collection_assignment(uuid,uuid) to vayad_worker;
create policy legacy_worker_group_jobs on public.automation_jobs as restrictive to vayad_worker
  using (vayad_private.legacy_can_access_collection_assignment(workspace_id,assignment_id))
  with check (vayad_private.legacy_can_access_collection_assignment(workspace_id,assignment_id));
create policy legacy_worker_group_assignments on public.automation_assignments as restrictive to vayad_worker
  using (vayad_private.legacy_can_access_collection_assignment(workspace_id,id))
  with check (vayad_private.legacy_can_access_collection_assignment(workspace_id,id));

create unique index group_collection_command on public.audit_events
  (workspace_id,(detail->>'workflow_id'),(detail->>'command_id'))
  where action = 'group_collection.control';

-- RPCs are restricted to the API role and recheck the verified manager's Auth session.
-- Apply the existing collection-enrollment proposal before enabling the API.
create function vayad_private.save_group_collection(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_workflow uuid,p_expected integer,
  p_rule jsonb,p_digest text,p_connection uuid,p_all_folders boolean,p_folders uuid[],
  p_all_clients boolean,p_clients uuid[],p_groups uuid[]
) returns integer language plpgsql security definer set search_path = '' as $$
declare current_revision integer;
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if p_workflow is null or p_expected is null or p_expected not between 0 and 1000000
     or p_folders is null or p_clients is null or p_groups is null
     or not exists (select from pg_catalog.pg_timezone_names t where t.name = p_rule->>'timezone') then
    raise exception 'Invalid collection draft' using errcode = '22023';
  end if;
  if exists (select from unnest(p_folders) as selected(id) where not exists (
       select from public.invoice_folders f where (f.workspace_id,f.id) = (p_workspace,selected.id)))
     or exists (select from unnest(p_clients) as selected(id) where not exists (
       select from public.workspace_clients c where (c.workspace_id,c.id) = (p_workspace,selected.id)))
     or exists (select from unnest(p_groups) as selected(id) where not exists (
       select from public.collection_client_groups g where (g.workspace_id,g.id) = (p_workspace,selected.id)))
     or (p_connection is not null and not exists (
       select from public.email_connections e where (e.workspace_id,e.id) = (p_workspace,p_connection))) then
    raise exception 'Collection scope unavailable' using errcode = '42501';
  end if;
  insert into vayad_private.group_collection_workflows(workspace_id,id) values (p_workspace,p_workflow)
    on conflict do nothing;
  select w.revision into strict current_revision from vayad_private.group_collection_workflows w
    where (w.workspace_id,w.id) = (p_workspace,p_workflow) for update;
  if current_revision = p_expected+1 and exists (
    select from vayad_private.group_collection_versions v
    where (v.workspace_id,v.workflow_id,v.revision) = (p_workspace,p_workflow,current_revision)
      and (v.definition,v.digest,v.connection_id,v.all_folders,v.folder_ids,v.all_clients,v.client_ids,v.group_ids)
      is not distinct from (p_rule,p_digest,p_connection,p_all_folders,p_folders,p_all_clients,p_clients,p_groups)
  ) then
    return current_revision;
  end if;
  if current_revision <> p_expected then
    raise exception 'Collection draft changed' using errcode = '23505';
  end if;

  insert into vayad_private.group_collection_versions values (p_workspace,p_workflow,p_expected+1,
    p_rule,p_digest,p_connection,p_all_folders,p_folders,p_all_clients,p_clients,p_groups);
  update vayad_private.group_collection_workflows set revision = p_expected+1
    where (workspace_id,id) = (p_workspace,p_workflow);
  insert into public.audit_events(workspace_id,actor,action,detail)
    values (p_workspace,p_actor::text,'group_collection.draft_saved',
      jsonb_build_object('workflow_id',p_workflow,'revision',p_expected+1,'digest',p_digest));
  return p_expected+1;
end $$;

create function vayad_private.read_group_collection(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_workflow uuid,p_after uuid,p_limit integer
) returns setof jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  return query select
    jsonb_build_object('id',w.id,'revision',w.revision,'active_revision',w.active_revision,'status',w.status,
      'name',v.definition->>'name') ||
    case when p_workflow is not null then jsonb_build_object('rule',v.definition,'connection_id',v.connection_id,
      'scope',jsonb_build_object('all_folders',v.all_folders,'folder_ids',v.folder_ids,
        'all_clients',v.all_clients,'client_ids',v.client_ids,'client_group_ids',v.group_ids))
      else '{}'::jsonb end
    from vayad_private.group_collection_workflows w join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision) = (w.workspace_id,w.id,w.revision)
    where w.workspace_id = p_workspace and (p_workflow is null or w.id = p_workflow)
      and (p_after is null or w.id > p_after)
    order by w.id limit least(greatest(coalesce(p_limit,1),1),51);
end $$;

create function vayad_private.read_group_collection_overview(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  workflows jsonb;
  queue jsonb;
  balances jsonb;
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  select jsonb_build_object('active_workflows',count(*) filter (where w.status = 'active'),
    'paused_workflows',count(*) filter (where w.status = 'paused'))
  into workflows from vayad_private.group_collection_workflows w where w.workspace_id = p_workspace;
  select jsonb_build_object(
    'upcoming_jobs',count(*) filter (where j.state in ('scheduled','retry_scheduled') and a.status = 'active'
      and coalesce(j.next_attempt_at,j.run_at) > statement_timestamp()),
    'due_jobs',count(*) filter (where j.state in ('scheduled','retry_scheduled') and a.status = 'active'
      and coalesce(j.next_attempt_at,j.run_at) <= statement_timestamp()),
    'running_jobs',count(*) filter (where j.state in ('leased','dispatch_pending')),
    'failed_jobs',count(*) filter (where j.state = 'bounced'
      or (j.state = 'failed' and j.reason not in ('invalid approval','missing facts'))),
    'dead_letter_jobs',count(*) filter (where j.state = 'dead_letter'),
    'unknown_jobs',count(*) filter (where j.state = 'unknown'),
    'review_required_jobs',count(*) filter (where (j.state = 'completed' and j.action = 'request_review')
      or (j.state = 'failed' and j.reason in ('invalid approval','missing facts'))))
  into queue from vayad_private.group_collection_enrollments n
    join public.automation_assignments a on (a.workspace_id,a.id) = (n.workspace_id,n.assignment_id)
    join public.automation_jobs j on (j.workspace_id,j.assignment_id) = (n.workspace_id,n.assignment_id)
    where n.workspace_id = p_workspace;
  select jsonb_build_object(
    'awaiting_payment',count(distinct n.invoice_id) filter (where i.lifecycle = 'issued'
      and balance.net_minor > balance.paid_minor),
    'completed_collections',count(*) filter (where a.status = 'completed' and a.stop_reason = 'paid'))
  into balances from vayad_private.group_collection_enrollments n
    join public.automation_assignments a on (a.workspace_id,a.id) = (n.workspace_id,n.assignment_id)
    join public.invoices i on (i.workspace_id,i.id) = (n.workspace_id,n.invoice_id)
    cross join lateral vayad_private.invoice_receivable(n.workspace_id,n.invoice_id) balance
    where n.workspace_id = p_workspace;
  return workflows || queue || balances || jsonb_build_object('discovery_holds', (
      select count(*) from vayad_private.group_collection_discovery_exceptions x
      join vayad_private.group_collection_workflows w
        on (w.workspace_id,w.id,w.active_revision) = (x.workspace_id,x.workflow_id,x.revision)
      where x.workspace_id = p_workspace and w.status = 'active'
    ));
end $$;

create function vayad_private.control_group_collection(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_workflow uuid,p_revision integer,
  p_status text,p_command uuid,p_action text
) returns jsonb language plpgsql security definer set search_path = '' as $$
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
end $$;

revoke all on function
  vayad_private.save_group_collection(uuid,uuid,uuid,text,uuid,integer,jsonb,text,uuid,boolean,uuid[],boolean,uuid[],uuid[]),
  vayad_private.read_group_collection(uuid,uuid,uuid,text,uuid,uuid,integer),
  vayad_private.read_group_collection_overview(uuid,uuid,uuid,text),
  vayad_private.control_group_collection(uuid,uuid,uuid,text,uuid,integer,text,uuid,text)
  from public, anon, authenticated;
grant execute on function
  vayad_private.save_group_collection(uuid,uuid,uuid,text,uuid,integer,jsonb,text,uuid,boolean,uuid[],boolean,uuid[],uuid[]),
  vayad_private.read_group_collection(uuid,uuid,uuid,text,uuid,uuid,integer),
  vayad_private.read_group_collection_overview(uuid,uuid,uuid,text),
  vayad_private.control_group_collection(uuid,uuid,uuid,text,uuid,integer,text,uuid,text)
  to vayad_group_collection_api;
commit;
