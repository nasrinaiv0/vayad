-- Real invoices: the next number is filled in, one number is used once, repeated invoices get their own number,
-- and the person's list of invoices with what is still open on each.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- The name as it was typed. The key next to it is only for matching.
alter table vayad_private.client_estimates add column client_name text not null default '';
update vayad_private.client_estimates e set client_name = btrim(coalesce(s.snapshot #>> '{content,client_name}', ''))
  from public.invoice_draft_snapshots s where s.draft_id = e.draft_id;
create index client_estimates_newest on vayad_private.client_estimates (owner_id, saved_at desc, draft_id desc) where latest;
create index client_estimates_number on vayad_private.client_estimates (owner_id, lower(draft_number)) where latest and draft_number is not null;

-- What stands before the counted digits, the digits, and what follows them. The last digits count, unless they are the
-- year: 12/2026, FV 004/2026 and 5/12/2026, which is number, month and year. INV-2026-2045 has its year already.
-- The web app follows the same rule in numberRule.ts.
create function vayad_private.number_parts(p_number text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  parts text[] := regexp_match(p_number, '^(.*[^0-9])?([0-9]+)([^0-9]*)$');
  earlier text[];
begin
  if parts[2] ~ '^20[2-9][0-9]$' and parts[1] !~ '(^|[^0-9])20[2-9][0-9]([^0-9]|$)' then
    earlier := coalesce(regexp_match(parts[1], '^(.*[^0-9])?([0-9]+)(([/.-])(?:0?[1-9]|1[0-2])\4)$'), regexp_match(parts[1], '^(.*[^0-9])?([0-9]+)([^0-9]*)$'));
  end if;
  if earlier is not null then
    return array[coalesce(earlier[1], ''), earlier[2], earlier[3] || parts[2] || parts[3]];
  end if;
  return case when parts is not null then array[coalesce(parts[1], ''), parts[2], parts[3]] end;
end $$;

-- One more, with the same zeros in front. Nothing when an invoice has no room for it.
create function vayad_private.number_after(p_parts text[]) returns text
language sql immutable set search_path = '' as $$
  select case when length(n.text) <= 80 then n.text end from (
    select p_parts[1] || lpad(d.text, greatest(length(p_parts[2]), length(d.text)), '0') || p_parts[3] as text
    from (select (p_parts[2]::numeric + 1)::text as text) d) n
$$;

-- "INV-0103" becomes "INV-0104": one more than the highest number that is written the same way as the newest one.
create function vayad_private.next_invoice_number(p_owner uuid) returns text
language sql stable set search_path = '' as $$
  with numbered as (
    select e.saved_at, e.draft_id, vayad_private.number_parts(e.draft_number) as parts
    from vayad_private.client_estimates e where e.owner_id = p_owner and e.latest and e.draft_number is not null
  ), newest as (
    select parts from numbered where parts is not null order by saved_at desc, draft_id desc limit 1
  ), highest as (
    select array[w.parts[1], n.parts[2], w.parts[3]] as parts from numbered n, newest w
    where lower(n.parts[1]) = lower(w.parts[1]) and lower(n.parts[3]) = lower(w.parts[3])
    order by n.parts[2]::numeric desc, length(n.parts[2]) desc limit 1
  )
  select case when exists (select from highest) then (select vayad_private.number_after(parts) from highest) else 'INV-0001' end
$$;

create or replace function vayad_private.list_client_estimate(s public.invoice_draft_snapshots) returns void
language plpgsql set search_path = '' as $$
declare
  first_id uuid := s.draft_id;
begin
  if s.snapshot #>> '{totals,total}' is null or s.snapshot #>> '{content,invoice,due_date}' is null
      or s.snapshot #>> '{content,invoice,issue_date}' is null then
    return;
  end if;
  if s.previous_draft_id is not null then
    update vayad_private.client_estimates set latest = false
      where draft_id = s.previous_draft_id and owner_id = s.owner_id returning root_id into first_id;
    first_id := coalesce(first_id, s.draft_id);
  end if;
  insert into vayad_private.client_estimates(draft_id, owner_id, root_id, client_key, client_name, client_email, draft_number,
      issue_date, due_date, currency, total, saved_at)
    select s.draft_id, s.owner_id, first_id, vayad_private.client_key(s.snapshot #>> '{content,client_name}'),
      btrim(coalesce(s.snapshot #>> '{content,client_name}', '')),
      lower(btrim(coalesce(s.snapshot #>> '{content,customer,email}', ''))), nullif(btrim(s.snapshot #>> '{content,draft_number}'), ''),
      (s.snapshot #>> '{content,invoice,issue_date}')::date, (s.snapshot #>> '{content,invoice,due_date}')::date,
      d.currency, (s.snapshot #>> '{totals,total}')::numeric, d.created_at
    from public.invoice_drafts d where d.id = s.draft_id
    on conflict (draft_id) do nothing;
end $$;

-- A number belongs to one invoice of an account. A later save of the same invoice keeps its number, also where
-- two invoices had the same one before this rule. Every save holds the account's lock, so two can't pass at once.
create or replace function vayad_private.list_saved_estimate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen constant text := lower(btrim(coalesce(new.snapshot #>> '{content,draft_number}', '')));
  before vayad_private.client_estimates;
begin
  select e.* into before from vayad_private.client_estimates e where e.draft_id = new.previous_draft_id and e.owner_id = new.owner_id;
  if chosen <> '' and chosen is distinct from lower(before.draft_number) and exists (
      select from vayad_private.client_estimates e where e.owner_id = new.owner_id and e.latest and lower(e.draft_number) = chosen
        and e.root_id is distinct from before.root_id) then
    raise exception 'Invoice number already used' using errcode = '23505', constraint = 'invoice_number_used';
  end if;
  perform vayad_private.list_client_estimate(new);
  return null;
end $$;

-- The same daily run as before. Each new invoice now carries the account's next number.
create or replace function vayad_private.run_recurring_draft_rules(run_time timestamptz default statement_timestamp())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rule record;
  generated_draft_id uuid;
  generated integer := 0;
  occurrence_date date;
  copied jsonb;
  locked boolean;
  number text;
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
    where schedule.enabled and schedule.next_run_at <= run_time and not vayad_private.leaving(schedule.owner_id)
    order by schedule.next_run_at, schedule.id
    limit 50 for update of schedule skip locked
  loop
    -- Saving takes the account's lock first and the schedule's row after it. Here it is the other way round, so this
    -- never waits for the lock. An invoice whose number can't be reserved within a second is made without one.
    locked := false;
    for attempt in 1..20 loop
      locked := pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(rule.owner_id::text, 670124));
      exit when locked;
      perform pg_catalog.pg_sleep(0.05);
    end loop;
    insert into public.invoice_drafts(owner_id, currency, items)
      values (rule.owner_id, rule.currency, rule.items) returning id into generated_draft_id;
    occurrence_date := (rule.next_run_at at time zone rule.timezone)::date;
    copied := jsonb_set(rule.snapshot, '{content,invoice,issue_date}',
      to_jsonb(to_char(occurrence_date, 'YYYY-MM-DD')), false);
    copied := jsonb_set(copied, '{content,invoice,due_date}',
      to_jsonb(to_char(occurrence_date + (copied #>> '{content,payment_terms_days}')::integer,
                       'YYYY-MM-DD')), false);
    -- A new recurring invoice keeps the customer reference, but has its own identity.
    copied := copied #- '{content,draft_number}' #- '{content,previous_draft_id}';
    number := case when locked then vayad_private.next_invoice_number(rule.owner_id) end;
    if number is not null then
      copied := jsonb_set(copied, '{content,draft_number}', to_jsonb(number));
    end if;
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

-- The number a new invoice starts with, or nothing when the last one has no room left to count on.
create function vayad_private.read_next_invoice_number(p_actor uuid, p_session uuid, p_aal text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return vayad_private.next_invoice_number(p_actor);
end $$;

-- One page of the person's invoices, newest first, each with what is paid. p_state: all, open, overdue, paid or archived.
create function vayad_private.read_invoices(p_actor uuid, p_session uuid, p_aal text, p_state text, p_today date, p_find text, p_after uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  after_saved timestamptz;
  words constant text := '%' || replace(replace(replace(lower(btrim(coalesce(p_find, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if p_state not in ('all', 'open', 'overdue', 'paid', 'archived') or p_state is null or p_today is null or p_limit not between 1 and 101 then
    raise exception 'Invalid list' using errcode = '22023';
  end if;
  if p_after is not null then
    select e.saved_at into after_saved from vayad_private.client_estimates e where e.draft_id = p_after and e.owner_id = p_actor;
    if not found then
      return null;
    end if;
  end if;
  return (with mine as (
      select e.*, coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = e.root_id and p.owner_id = p_actor), 0) as paid,
        exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = p_actor) as archived
      from vayad_private.client_estimates e
      where e.owner_id = p_actor and e.latest and (after_saved is null or (e.saved_at, e.draft_id) < (after_saved, p_after))
        and (words = '%%' or lower(e.client_name) like words or lower(coalesce(e.draft_number, '')) like words)
    ), page as (
      select * from mine m where m.archived = (p_state = 'archived') and (case p_state
          when 'open' then m.paid < m.total
          when 'overdue' then m.paid < m.total and m.due_date < p_today
          when 'paid' then m.paid >= m.total and m.total > 0
          else true end)
      order by m.saved_at desc, m.draft_id desc limit p_limit
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', p.draft_id, 'root_id', p.root_id, 'number', p.draft_number, 'client_name', p.client_name,
        'client_id', c.id, 'issue_date', p.issue_date, 'due_date', p.due_date, 'currency', p.currency, 'total', p.total::text, 'paid', p.paid::text,
        'saved_at', p.saved_at, 'archived', p.archived) order by p.saved_at desc, p.draft_id desc), '[]'::jsonb)
    from page p
    -- The same match as the client page: the name wins over the email address.
    left join lateral (
      select w.id from public.workspace_clients w
      where w.owner_id = p_actor and w.workspace_id is null and (vayad_private.client_key(w.name) = p.client_key
        or (p.client_email <> '' and lower(btrim(w.email)) = p.client_email))
      order by vayad_private.client_key(w.name) = p.client_key desc, w.id limit 1
    ) c on true);
end $$;

revoke all on function vayad_private.number_parts(text), vayad_private.number_after(text[]), vayad_private.next_invoice_number(uuid),
  vayad_private.read_next_invoice_number(uuid, uuid, text),
  vayad_private.read_invoices(uuid, uuid, text, text, date, text, uuid, integer) from public, anon, authenticated;
grant execute on function vayad_private.read_next_invoice_number(uuid, uuid, text),
  vayad_private.read_invoices(uuid, uuid, text, text, date, text, uuid, integer) to vayad_draft_api;
commit;
