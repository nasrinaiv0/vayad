-- One account can never stop the repeating invoices of the others. The next number is always a free one, and a schedule
-- that fails is left out, said in the log and tried again the next day. Forward only, no record changes.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- "INV-0103" becomes "INV-0104": one more than the highest number that is written the same way as the newest one. After 5/2020
-- and then 5/2019 that would be 5/2020 again, because 2019 isn't read as a year. So a number that is taken is passed over.
create or replace function vayad_private.next_invoice_number(p_owner uuid) returns text
language sql stable set search_path = '' as $$
  with numbered as (
    select e.saved_at, e.draft_id, vayad_private.number_parts(e.draft_number) as parts
    from vayad_private.client_estimates e where e.owner_id = p_owner and e.latest and e.draft_number is not null
  ), newest as (
    select parts from numbered where parts is not null order by saved_at desc, draft_id desc limit 1
  ), highest as (
    select w.parts[1] as before, n.parts[2] as digits, w.parts[3] as after from numbered n, newest w
    where lower(n.parts[1]) = lower(w.parts[1]) and lower(n.parts[3]) = lower(w.parts[3])
    order by n.parts[2]::numeric desc, length(n.parts[2]) desc limit 1
  )
  select case when exists (select from highest) then (
    select next.number from highest h
      cross join generate_series(0, 999) as passed(over)
      cross join lateral (select (h.digits::numeric + passed.over)::text as text) count
      cross join lateral (select vayad_private.number_after(array[h.before, lpad(count.text, greatest(length(h.digits), length(count.text)), '0'), h.after]) as number) next
    where not exists (select from vayad_private.client_estimates e where e.owner_id = p_owner and e.latest and lower(e.draft_number) = lower(next.number))
    order by passed.over limit 1) else 'INV-0001' end
$$;

-- The same daily run as before, with every schedule on its own.
create or replace function vayad_private.run_recurring_draft_rules(run_time timestamptz default statement_timestamp())
returns integer language plpgsql security definer set search_path = '' as $$
declare
  rule record;
  generated_draft_id uuid;
  generated integer := 0;
  patience integer := 40;  -- times 0.05 seconds, for the whole run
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
    limit 200 for update of schedule skip locked
  loop
    -- A full batch is 50 invoices. One that fails doesn't take a place, or the job would think that nothing is left.
    exit when generated = 50;
    begin
      -- Saving takes the account's lock first and the schedule's row after it. Here it is the other way round, so this
      -- never waits for the lock. An invoice whose number can't be reserved in that time is made without one.
      loop
        locked := pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(rule.owner_id::text, 670124));
        exit when locked or patience = 0;
        patience := patience - 1;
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
    exception when others then
      -- Nothing of this invoice is kept. It is tried again with tomorrow's run, which can start a little earlier than today's.
      raise warning 'Repeating invoice % could not be made (%)', rule.id, sqlstate;
      update public.recurring_draft_rules set next_run_at = run_time + interval '20 hours' where id = rule.id;
    end;
  end loop;
  insert into vayad_private.recurring_draft_worker_state(singleton, last_run_at)
    values (true, statement_timestamp()) on conflict (singleton) do update
      set last_run_at = greatest(recurring_draft_worker_state.last_run_at, excluded.last_run_at);
  return generated;
end $$;
commit;
