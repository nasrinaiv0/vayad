-- Apply after migration 014 and the complete-draft storage proposal.
-- The browser uses the Data API directly for these Settings and personal records.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $$
declare relation text;
begin
  foreach relation in array array[
    'business_profiles', 'privacy_requests', 'recurring_draft_rules',
    'recurring_draft_runs', 'invoice_drafts', 'workspace_clients', 'workspaces',
    'workspace_members'
  ] loop
    execute format('create policy require_active_settings_session on public.%I
      as restrictive for all to authenticated
      using ((select vayad_private.active_workspace_session()))
      with check ((select vayad_private.active_workspace_session()))', relation);
  end loop;
end $$;

-- Keep the existing upsert payload compatible while making its timestamp authoritative.
create function vayad_private.stamp_business_profile() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := statement_timestamp();
  return new;
end $$;
revoke all on function vayad_private.stamp_business_profile() from public, anon, authenticated;
create trigger stamp_business_profile
  before insert or update on public.business_profiles
  for each row execute function vayad_private.stamp_business_profile();

-- Workspace creation writes as the migration owner and needs its own check.
-- On a subscription-aware schema, upgrade the private implementation only.
-- Replacing the public-facing wrapper would remove the subscription check.
do $install$
declare
  target regprocedure := 'vayad_private.create_workspace(text,text)'::regprocedure;
begin
  if to_regclass('vayad_private.subscription_entitlements') is not null then
    target := 'vayad_private.create_workspace_for_subscriber(text,text)'::regprocedure;
    if has_function_privilege('authenticated',target,'execute')
       or has_function_privilege('anon',target,'execute') then
      raise exception 'Unsafe workspace implementation grants';
    end if;
  end if;
  execute format($definition$
create or replace function vayad_private.%I(ws_name text, ws_timezone text default 'Asia/Manila')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare caller uuid := (select auth.uid()); ws uuid;
begin
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Verified workspace session required' using errcode = '42501';
  end if;
  if not exists (select from pg_catalog.pg_timezone_names where name = ws_timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  insert into public.workspaces(name, timezone, created_by) values (ws_name, ws_timezone, caller)
    returning id into ws;
  insert into public.workspace_members(workspace_id, user_id, role) values (ws, caller, 'owner');
  return ws;
end $$;
$definition$, (select proname from pg_proc where oid = target));
end $install$;

create or replace function public.privacy_intake_available() returns boolean
language sql stable security invoker set search_path = '' as $$
  select case when (select vayad_private.active_workspace_session())
    then vayad_private.privacy_intake_available() else false end
$$;

create or replace function public.recurring_drafts_worker_available() returns boolean
language sql stable security invoker set search_path = '' as $$
  select case when (select vayad_private.active_workspace_session())
    then vayad_private.recurring_drafts_worker_available() else false end
$$;

commit;
