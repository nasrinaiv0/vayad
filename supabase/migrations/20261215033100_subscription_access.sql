-- Forward only. No grants or backfills. A separately approved billing service must
-- reconcile verified receipts before anyone has a subscription.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create table vayad_private.subscription_entitlements (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('monthly','annual')),
  starts_at timestamptz not null,
  valid_until timestamptz not null,
  revoked_at timestamptz,
  check (isfinite(starts_at) and isfinite(valid_until) and valid_until > starts_at)
);
alter table vayad_private.subscription_entitlements enable row level security;
revoke all on vayad_private.subscription_entitlements from public, anon, authenticated;

create function vayad_private.subscribed() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select vayad_private.active_workspace_session()) is true and exists (
    select from vayad_private.subscription_entitlements e
    where e.owner_id = (select auth.uid()) and e.revoked_at is null
      and e.starts_at <= statement_timestamp() and e.valid_until > statement_timestamp()
  )
$$;
revoke all on function vayad_private.subscribed() from public, anon, authenticated;
grant execute on function vayad_private.subscribed() to authenticated;

-- Resolve both assertions in the same database snapshot. Retain verify_workspace_identity
-- for older clients. Never inspect profile metadata or accept a plan from the browser.
create function public.verify_workspace_access(requested_workspace text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select case when role_name is not null then jsonb_build_array(role_name, vayad_private.subscribed()) end
    from public.verify_workspace_identity(requested_workspace) as role_name
$$;
revoke all on function public.verify_workspace_access(text) from public, anon, authenticated;
grant execute on function public.verify_workspace_access(text) to authenticated;

-- Additional restrictive policies never broaden an existing tenant grant. Keep
-- account management, privacy requests, and the service's data rights routes independent.
do $$
declare relation text;
begin
  foreach relation in array array[
    'invoice_drafts','invoice_draft_snapshots','workspace_clients','business_profiles',
    'recurring_draft_rules','recurring_draft_runs','workspaces','workspace_members','invoices',
    'email_connections','automation_rule_versions','automation_assignments','automation_jobs',
    'payments','payment_allocations','payment_proofs','client_activity','invoice_folders',
    'invoice_folder_memberships','collection_client_groups','collection_client_group_memberships'
  ] loop
    execute format('create policy require_subscription on public.%I as restrictive
      for all to authenticated using ((select vayad_private.subscribed()))
      with check ((select vayad_private.subscribed()))', relation);
  end loop;
end $$;

-- Security-definer helpers operate outside table RLS. Preserve membership limits.
create or replace function vayad_private.is_member(ws uuid, roles text[] default
  array['owner', 'admin', 'member', 'viewer']) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select vayad_private.subscribed()) and exists (
    select from public.workspace_members m where m.workspace_id = ws
      and m.user_id = (select auth.uid()) and m.role = any(roles)
  )
$$;

alter function vayad_private.create_workspace(text,text) rename to create_workspace_for_subscriber;
revoke all on function vayad_private.create_workspace_for_subscriber(text,text) from public, anon, authenticated;
create function vayad_private.create_workspace(ws_name text, ws_timezone text default 'Asia/Manila')
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not vayad_private.subscribed() then
    raise exception 'Subscription required' using errcode = '42501';
  end if;
  return vayad_private.create_workspace_for_subscriber(ws_name,ws_timezone);
end $$;
revoke all on function vayad_private.create_workspace(text,text) from public, anon;
grant execute on function vayad_private.create_workspace(text,text) to authenticated;

-- Never obstruct an authorized stop or pause when a subscription ends.
alter function vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text)
  rename to control_authorized_assignment;
revoke all on function vayad_private.control_authorized_assignment(uuid,uuid,uuid,text,text)
  from public, anon, authenticated;
create function vayad_private.control_collection_assignment(
  p_workspace uuid, p_assignment uuid, p_command uuid, p_action text, p_expected_status text
) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'resume' and not vayad_private.subscribed() then
    raise exception 'Subscription required' using errcode = '42501';
  end if;
  return vayad_private.control_authorized_assignment(p_workspace,p_assignment,p_command,p_action,p_expected_status);
end $$;
revoke all on function vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text) from public, anon;
grant execute on function vayad_private.control_collection_assignment(uuid,uuid,uuid,text,text) to authenticated;

-- Preserve the complete-snapshot runner, excluding unpaid rules before taking the batch lock.
create or replace function vayad_private.run_recurring_draft_rules(run_time timestamptz default statement_timestamp())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rule record;
  generated_draft_id uuid;
  generated integer := 0;
  occurrence_date date;
  copied jsonb;
begin
  if not isfinite(run_time) or run_time is null then
    raise exception 'Invalid runner timestamp' using errcode = '22023';
  end if;
  for rule in
    select schedule.id, schedule.owner_id, schedule.start_date, schedule.cadence, schedule.timezone, schedule.next_run_at,
           draft.currency, draft.items, full_draft.snapshot
    from public.recurring_draft_rules schedule
    join public.invoice_drafts draft on draft.id = schedule.source_draft_id and draft.owner_id = schedule.owner_id
    join public.invoice_draft_snapshots full_draft
      on full_draft.draft_id = draft.id and full_draft.owner_id = draft.owner_id
    join vayad_private.subscription_entitlements e on e.owner_id = schedule.owner_id
      and e.revoked_at is null and e.starts_at <= statement_timestamp() and e.valid_until > statement_timestamp()
    where schedule.enabled and schedule.next_run_at <= run_time
    order by schedule.next_run_at, schedule.id
    limit 50 for update of schedule skip locked
  loop
    insert into public.invoice_drafts(owner_id, currency, items)
      values (rule.owner_id, rule.currency, rule.items) returning id into generated_draft_id;
    occurrence_date := (rule.next_run_at at time zone rule.timezone)::date;
    copied := jsonb_set(rule.snapshot, '{content,invoice,issue_date}',
      to_jsonb(to_char(occurrence_date, 'YYYY-MM-DD')), false);
    copied := jsonb_set(copied, '{content,invoice,due_date}',
      to_jsonb(to_char(occurrence_date + (copied #>> '{content,payment_terms_days}')::integer,
                       'YYYY-MM-DD')), false);
    -- A new recurring draft keeps the customer reference, but has its own identity.
    copied := copied #- '{content,draft_number}' #- '{content,previous_draft_id}';
    insert into public.invoice_draft_snapshots(draft_id, owner_id, snapshot)
      values (generated_draft_id, rule.owner_id, copied);
    insert into public.recurring_draft_runs(draft_id, owner_id, timezone, scheduled_at)
      values (generated_draft_id, rule.owner_id, rule.timezone, rule.next_run_at);
    update public.recurring_draft_rules
      set last_generated_at = statement_timestamp(),
          next_run_at = vayad_private.next_recurring_date(rule.start_date,
              (run_time at time zone rule.timezone)::date + 1, rule.cadence)::timestamp at time zone rule.timezone
      where id = rule.id;
    generated := generated + 1;
  end loop;
  insert into vayad_private.recurring_draft_worker_state(singleton, last_run_at)
    values (true, statement_timestamp()) on conflict (singleton) do update
      set last_run_at = greatest(recurring_draft_worker_state.last_run_at, excluded.last_run_at);
  return generated;
end $$;

commit;
