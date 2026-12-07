begin;

-- A verified factor upgrades the minimum assurance for this account. A pending enrollment
-- does not change the account's requirements. Never expose auth.mfa_factors to a client.
create function vayad_private.account_assurance_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    (select auth.jwt() ->> 'aal') = 'aal2'
    or not exists (select from auth.mfa_factors factor
                    where factor.user_id = (select auth.uid()) and factor.status = 'verified')
  ) is true
$$;
revoke all on function vayad_private.account_assurance_ok() from public, anon, authenticated;
grant execute on function vayad_private.account_assurance_ok() to authenticated;

create function public.account_assurance_ok() returns boolean
language sql stable security invoker set search_path = '' as $$
  select vayad_private.account_assurance_ok()
$$;
revoke all on function public.account_assurance_ok() from public, anon, authenticated;
grant execute on function public.account_assurance_ok() to authenticated;

-- Restrictive policies supplement every existing permissive tenant policy.
do $$
declare relation text;
begin
  foreach relation in array array[
    'invoice_drafts', 'workspace_clients', 'workspaces', 'workspace_members', 'invoices',
    'email_connections', 'automation_rule_versions', 'automation_assignments', 'automation_jobs',
    'payments', 'payment_allocations', 'payment_proofs', 'client_activity', 'privacy_requests'
  ] loop
    execute format('create policy require_account_assurance on public.%I as restrictive
      for all to authenticated using ((select vayad_private.account_assurance_ok()))
      with check ((select vayad_private.account_assurance_ok()))', relation);
  end loop;
end $$;

-- These two security-definer paths can run outside table policies. Check assurance here too.
create or replace function vayad_private.is_member(ws uuid, roles text[] default
  array['owner', 'admin', 'member', 'viewer']) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select vayad_private.account_assurance_ok()) and exists (
    select from public.workspace_members m where m.workspace_id = ws
      and m.user_id = (select auth.uid()) and m.role = any(roles)
  )
$$;

create or replace function vayad_private.create_workspace(ws_name text, ws_timezone text default 'Asia/Manila')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare caller uuid := (select auth.uid()); ws uuid;
begin
  if not vayad_private.account_assurance_ok() then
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

commit;
