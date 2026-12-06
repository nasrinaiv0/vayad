-- Shared defaults for future drafts and rules. Existing invoices and schedules are untouched.
begin;

alter table public.workspaces
  add column home_currency text not null default 'PHP'
    check (home_currency in ('PHP', 'USD', 'EUR')),
  add column payment_terms_days smallint not null default 30
    check (payment_terms_days in (7, 14, 30, 60));

-- Reuse the workspace's existing owner/admin update policy. Other columns keep their grants.
alter policy owner_pauses_workspace on public.workspaces rename to owner_updates_workspace;
grant update (home_currency, payment_terms_days, timezone) on public.workspaces to authenticated;

-- Run with the migration owner's audit insert rights. The client gets no audit table grant.
create function vayad_private.audit_workspace_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare changed text[] := '{}';
begin
  if new.home_currency is distinct from old.home_currency then
    changed := array_append(changed, 'home_currency');
  end if;
  if new.payment_terms_days is distinct from old.payment_terms_days then
    changed := array_append(changed, 'payment_terms_days');
  end if;
  if new.timezone is distinct from old.timezone then
    if not exists (select from pg_catalog.pg_timezone_names where name = new.timezone) then
      raise exception 'Unknown time zone' using errcode = '23514';
    end if;
    changed := array_append(changed, 'timezone');
  end if;

  insert into public.audit_events(workspace_id, actor, action, detail)
    values (new.id, coalesce(auth.uid()::text, session_user), 'workspace_defaults_changed',
      jsonb_build_object('changed_fields', changed));
  return null;
end $$;
revoke all on function vayad_private.audit_workspace_defaults() from public, anon, authenticated;

create trigger audit_workspace_defaults
after update of home_currency, payment_terms_days, timezone on public.workspaces
for each row when (old.home_currency is distinct from new.home_currency
  or old.payment_terms_days is distinct from new.payment_terms_days
  or old.timezone is distinct from new.timezone)
execute function vayad_private.audit_workspace_defaults();

commit;
