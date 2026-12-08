begin;

-- Work in local calendar days so a recurrence keeps the same weekday or day of month.
create function vayad_private.next_recurring_date(anchor date, earliest date, cadence text)
returns date language plpgsql immutable strict set search_path = '' as $$
declare
  month_start date;
  candidate date;
  anchor_day integer := extract(day from anchor);
begin
  if earliest <= anchor then return anchor; end if;
  case cadence
    when 'daily' then return earliest;
    when 'weekly' then return anchor + ((earliest - anchor + 6) / 7) * 7;
    when 'monthly' then
      month_start := date_trunc('month', earliest::timestamp)::date;
      candidate := least(month_start + anchor_day - 1, (month_start + interval '1 month - 1 day')::date);
      if candidate >= earliest then return candidate; end if;
      month_start := (month_start + interval '1 month')::date;
      return least(month_start + anchor_day - 1, (month_start + interval '1 month - 1 day')::date);
    else
      raise exception 'Invalid recurrence' using errcode = '22023';
  end case;
end $$;
revoke all on function vayad_private.next_recurring_date(date, date, text) from public, anon, authenticated;

-- The existing source draft is immutable to clients. The worker also joins on its owner.
create table public.recurring_draft_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source_draft_id uuid not null references public.invoice_drafts(id) on delete cascade,
  cadence text not null check (cadence in ('daily', 'weekly', 'monthly')),
  timezone text not null check (length(timezone) between 1 and 64),
  start_date date not null,
  next_run_at timestamptz not null,
  enabled boolean not null default true,
  last_generated_at timestamptz,
  created_at timestamptz not null default statement_timestamp(),
  unique (source_draft_id)
);
create index recurring_draft_rules_owner on public.recurring_draft_rules(owner_id, created_at desc);
create index recurring_draft_rules_due on public.recurring_draft_rules(next_run_at, id) where enabled;

create function vayad_private.schedule_recurring_draft() returns trigger
language plpgsql security definer set search_path = '' as $$
declare today date;
begin
  if not exists (select from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  today := (statement_timestamp() at time zone new.timezone)::date;
  if tg_op = 'INSERT' then
    if new.start_date < today or new.start_date > today + 731 then
      raise exception 'Start date must be within two years and cannot be in the past' using errcode = '22023';
    end if;
    new.next_run_at := new.start_date::timestamp at time zone new.timezone;
  elsif old.enabled = false and new.enabled = true and new.next_run_at < statement_timestamp() then
    new.next_run_at := (vayad_private.next_recurring_date(new.start_date, today + 1, new.cadence)::timestamp
      at time zone new.timezone);
  end if;
  return new;
end $$;
revoke all on function vayad_private.schedule_recurring_draft() from public, anon, authenticated;
create trigger schedule_recurring_draft before insert or update of enabled on public.recurring_draft_rules
  for each row execute function vayad_private.schedule_recurring_draft();

alter table public.recurring_draft_rules enable row level security;
revoke all on public.recurring_draft_rules from public, anon, authenticated;
grant select, insert(source_draft_id, cadence, timezone, start_date), update(enabled), delete on public.recurring_draft_rules to authenticated;
create policy owner_reads_recurring_drafts on public.recurring_draft_rules for select to authenticated
  using (owner_id = (select auth.uid()));
create policy owner_creates_recurring_drafts on public.recurring_draft_rules for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (
    select from public.invoice_drafts draft where draft.id = recurring_draft_rules.source_draft_id
      and draft.owner_id = recurring_draft_rules.owner_id
  ));
create policy owner_pauses_recurring_drafts on public.recurring_draft_rules for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy owner_cancels_recurring_drafts on public.recurring_draft_rules for delete to authenticated
  using (owner_id = (select auth.uid()));
create policy require_account_assurance on public.recurring_draft_rules as restrictive for all to authenticated
  using ((select vayad_private.account_assurance_ok())) with check ((select vayad_private.account_assurance_ok()));

-- Keep run history with the generated draft so cancelling a schedule preserves past runs.
create table public.recurring_draft_runs (
  draft_id uuid primary key references public.invoice_drafts(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  timezone text not null,
  scheduled_at timestamptz not null,
  generated_at timestamptz not null default statement_timestamp()
);
create index recurring_draft_runs_owner on public.recurring_draft_runs(owner_id, generated_at desc, draft_id);
alter table public.recurring_draft_runs enable row level security;
revoke all on public.recurring_draft_runs from public, anon, authenticated;
grant select on public.recurring_draft_runs to authenticated;
create policy owner_reads_recurring_runs on public.recurring_draft_runs for select to authenticated
  using (owner_id = (select auth.uid()) and (select vayad_private.account_assurance_ok()));

create table vayad_private.recurring_draft_worker_state (
  singleton boolean primary key default true check (singleton),
  last_run_at timestamptz not null
);
revoke all on vayad_private.recurring_draft_worker_state from public, anon, authenticated;

create function vayad_private.recurring_drafts_worker_available() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from vayad_private.recurring_draft_worker_state
                 where singleton and last_run_at >= statement_timestamp() - interval '15 minutes')
$$;
revoke all on function vayad_private.recurring_drafts_worker_available() from public, anon, authenticated;
grant execute on function vayad_private.recurring_drafts_worker_available() to authenticated;
create function public.recurring_drafts_worker_available() returns boolean
language sql stable security invoker set search_path = '' as $$
  select vayad_private.recurring_drafts_worker_available()
$$;
revoke all on function public.recurring_drafts_worker_available() from public, anon, authenticated;
grant execute on function public.recurring_drafts_worker_available() to authenticated;

-- Copy the saved draft inputs and advance the rule in one transaction. A late run creates at
-- most one copy for each due rule. No provisioning, delivery, or invoice issuance runs here.
create function vayad_private.run_recurring_draft_rules(run_time timestamptz default statement_timestamp())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rule record;
  generated_draft_id uuid;
  generated integer := 0;
begin
  if not isfinite(run_time) or run_time is null then
    raise exception 'Invalid runner timestamp' using errcode = '22023';
  end if;
  for rule in
    select schedule.id, schedule.owner_id, schedule.start_date, schedule.cadence, schedule.timezone, schedule.next_run_at,
           draft.currency, draft.items
    from public.recurring_draft_rules schedule
    join public.invoice_drafts draft on draft.id = schedule.source_draft_id and draft.owner_id = schedule.owner_id
    where schedule.enabled and schedule.next_run_at <= run_time
    order by schedule.next_run_at, schedule.id
    limit 50 for update of schedule skip locked
  loop
    insert into public.invoice_drafts(owner_id, currency, items)
      values (rule.owner_id, rule.currency, rule.items) returning id into generated_draft_id;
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
revoke all on function vayad_private.run_recurring_draft_rules(timestamptz) from public, anon, authenticated;
grant execute on function vayad_private.run_recurring_draft_rules(timestamptz) to vayad_worker;

commit;
