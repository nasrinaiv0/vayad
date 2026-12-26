-- Privacy requests that can be kept: a due date, a hold with a reason, someone to write to, and an account
-- deletion that works. Reminders and repeating drafts wait while a person is leaving.
-- Additive. No table is rewritten. One transaction, so a stop anywhere leaves the database as it was: fix the
-- cause and run the file again. The foreign keys come last, so auth.users is locked only for a moment.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- 1. What a request needs besides its status. Never readable by a browser or a service login.
create table vayad_private.privacy_cases (
  request_id uuid primary key references public.privacy_requests(id) on delete cascade,
  due_on date not null,
  -- Only for an account deletion, where the sign-in email disappears. Cleared once the person has been told.
  notify_address text check (notify_address <> '' and length(notify_address) <= 320),
  notified_at timestamptz,
  hold_reason text check (hold_reason in ('identity', 'handover', 'dispute', 'legal_duty', 'security')),
  hold_until date,
  hold_set_at timestamptz,
  constraint privacy_case_hold check ((hold_reason is null) = (hold_until is null) and (hold_reason is null) = (hold_set_at is null)),
  constraint privacy_case_told check (notified_at is null or notify_address is null)
);
alter table vayad_private.privacy_cases enable row level security;
revoke all on vayad_private.privacy_cases from public, anon, authenticated, vayad_privacy_reviewer;

-- 30 calendar days, counted from the UTC date, so it is never later than 30 days for the person.
create function vayad_private.open_privacy_case() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into vayad_private.privacy_cases(request_id, due_on, notify_address)
    select new.id, (new.created_at at time zone 'UTC')::date + 30,
      case when new.kind = 'account_deletion' then (select nullif(u.email, '') from auth.users u where u.id = new.requester_id) end;
  return null;
end $$;
create trigger open_privacy_case after insert on public.privacy_requests
  for each row execute function vayad_private.open_privacy_case();

insert into vayad_private.privacy_cases(request_id, due_on, notify_address)
  select r.id, (r.created_at at time zone 'UTC')::date + 30,
    case when r.kind = 'account_deletion' and r.status in ('received', 'in_review') then nullif(u.email, '') end
  from public.privacy_requests r left join auth.users u on u.id = r.requester_id;

-- The one place that decides which step may follow, for the console, the reviewer and the deletion tool alike.
create or replace function vayad_private.transition_privacy_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if new.status = 'completed' and old.kind = 'account_deletion' and old.requester_id is not null then
    raise exception 'The account still exists' using errcode = '23514';
  end if;
  if new.status = 'completed' and exists (
    select from vayad_private.privacy_cases c where c.request_id = old.id and c.hold_reason is not null
  ) then
    raise exception 'This request is on hold' using errcode = '23514';
  end if;
  if (old.status = 'received' and new.status in ('in_review', 'cancelled'))
    or (old.status = 'in_review' and new.status in ('completed', 'closed')) then
    new.updated_at := statement_timestamp();
    if new.status in ('cancelled', 'closed') then
      update vayad_private.privacy_cases c
        set notify_address = null, hold_reason = null, hold_until = null, hold_set_at = null where c.request_id = old.id;
    end if;
    return new;
  end if;
  raise exception 'Invalid privacy request transition' using errcode = '23514';
end $$;

-- A person's own requests, with the date. It says that a request is on hold, and never why.
create function vayad_private.read_privacy_requests()
returns table(id uuid, kind text, status text, created_at timestamptz, due_on date, on_hold boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.status, r.created_at, c.due_on, c.hold_reason is not null
  from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
  where r.requester_id = (select auth.uid()) and (select vayad_private.active_workspace_session())
  order by r.created_at desc, r.id limit 50
$$;
create function public.read_privacy_requests()
returns table(id uuid, kind text, status text, created_at timestamptz, due_on date, on_hold boolean)
language sql stable security invoker set search_path = '' as $$ select * from vayad_private.read_privacy_requests() $$;

-- 2. The owner's console. Its other routines are unchanged.
-- Every entry is written by a reviewed routine, so the table checks only the form of the name.
alter table vayad_private.console_history drop constraint console_history_action_check;
alter table vayad_private.console_history add constraint console_history_action_check
  check (action ~ '^[a-z]{2,16}(_[a-z]{2,16}){1,3}$') not valid;
alter table vayad_private.console_history validate constraint console_history_action_check;

create function vayad_private.console_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.open desc, case when q.open then q.due_on end, q.notify is null, q.changed desc, q.id) from (
    select r.id, r.kind, r.status, r.created_at as received, r.updated_at as changed, u.email,
      r.status in ('received', 'in_review') as open, c.due_on, c.hold_reason, c.hold_until, c.notified_at as told_at,
      case when r.status = 'completed' then c.notify_address end as notify
    from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
      left join auth.users u on u.id = r.requester_id
    order by r.status in ('received', 'in_review') desc, case when r.status in ('received', 'in_review') then c.due_on end,
      (r.status = 'completed' and c.notify_address is not null) desc, r.updated_at desc limit 100) q), '[]'::jsonb);
end $$;

-- A reason and a date to look again hold a request. No reason releases it.
create function vayad_private.console_hold_request(p_request uuid, p_reason text, p_until date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  today constant date := (statement_timestamp() at time zone 'UTC')::date;
  asked public.privacy_requests;
begin
  perform vayad_private.require_console();
  if (p_reason is null) <> (p_until is null) or p_until < today or p_until > today + 1100
    or p_reason not in ('identity', 'handover', 'dispute', 'legal_duty', 'security') then
    raise exception 'A hold needs a reason and a date to look again' using errcode = '22023';
  end if;
  select r.* into asked from public.privacy_requests r
    where r.id = p_request and r.status in ('received', 'in_review') for update;
  if found then
    update vayad_private.privacy_cases c set hold_reason = p_reason, hold_until = p_until,
        hold_set_at = case when p_reason is not null then statement_timestamp() end
      where c.request_id = p_request and (p_reason is not null or c.hold_reason is not null);
  end if;
  if not found then
    raise exception 'Request changed since it was read' using errcode = '40001';
  end if;
  insert into vayad_private.console_history(actor_id, subject_id, action, detail)
    values ((select auth.uid()), asked.requester_id, case when p_reason is null then 'hold_released' else 'request_held' end,
      asked.kind || coalesce(' ' || p_reason, ''));
end $$;

-- After the email is sent. The address is removed at the same moment.
create function vayad_private.console_person_told(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  update vayad_private.privacy_cases c set notify_address = null, notified_at = statement_timestamp()
    from public.privacy_requests r
    where c.request_id = p_request and r.id = c.request_id and r.status = 'completed' and c.notify_address is not null;
  if not found then
    raise exception 'Request changed since it was read' using errcode = '40001';
  end if;
  insert into vayad_private.console_history(actor_id, action, detail)
    values ((select auth.uid()), 'person_told', 'account_deletion');
end $$;

create function public.console_requests() returns jsonb
language sql stable security invoker set search_path = '' as $$ select vayad_private.console_requests() $$;
create function public.console_hold_request(p_request uuid, p_reason text, p_until date) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.console_hold_request(p_request, p_reason, p_until) $$;
create function public.console_person_told(p_request uuid) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.console_person_told(p_request) $$;

-- 3. While someone is leaving, nothing goes out or is made for them. Cancelling the request resumes both.
create function vayad_private.leaving(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.privacy_requests r
    where r.requester_id = p_owner and r.kind = 'account_deletion' and r.status in ('received', 'in_review'))
$$;

-- The existing rules keep their own routine, whatever they check. This only adds the pause in front of them.
alter function vayad_private.follow_up_allowed(vayad_private.follow_ups, text, text[]) rename to follow_up_due;
create function vayad_private.follow_up_allowed(f vayad_private.follow_ups, p_version text, p_providers text[]) returns boolean
language sql stable set search_path = '' as $$
  select vayad_private.follow_up_due(f, p_version, p_providers) and not vayad_private.leaving(f.owner_id)
$$;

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
    where schedule.enabled and schedule.next_run_at <= run_time and not vayad_private.leaving(schedule.owner_id)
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

-- 4. Rows that have done their job. Until now they left only when the next person used the same feature.
create function vayad_private.clean_expired_records() returns void
language sql volatile security definer set search_path = '' as $$
  delete from vayad_private.design_generation_attempts where reserved_at <= clock_timestamp() - interval '24 hours';
  delete from vayad_private.background_uses where used_at < date_trunc('month', clock_timestamp(), 'UTC');
  delete from vayad_private.personal_mailbox_sends where claimed_at <= clock_timestamp() - interval '1 day';
  delete from vayad_private.personal_mailbox_states where expires_at <= clock_timestamp();
  delete from vayad_private.personal_mailbox_attempts where tried_at <= clock_timestamp() - interval '1 day';
  delete from vayad_private.follow_ups where ended_at < clock_timestamp() - interval '90 days';
  update vayad_private.privacy_cases c set notify_address = null from public.privacy_requests r
    where r.id = c.request_id and r.status = 'completed' and r.updated_at < clock_timestamp() - interval '90 days'
      and c.notify_address is not null;
$$;
-- The daily job's one permitted call now cleans up first. Its login gains nothing else.
create or replace function vayad_private.run_recurring_drafts_now() returns integer
language sql security definer set search_path = '' as $$
  select vayad_private.clean_expired_records();
  select vayad_private.run_recurring_draft_rules(statement_timestamp())
$$;

-- 5. Which version of the terms a person agreed to, when, and in which app.
create table vayad_private.terms_acceptances (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  version text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]{1,3})?$'),
  platform text not null check (platform in ('web', 'ios', 'android')),
  accepted_at timestamptz not null default statement_timestamp(),
  constraint terms_accepted_once unique (owner_id, version)
);
alter table vayad_private.terms_acceptances enable row level security;
revoke all on vayad_private.terms_acceptances from public, anon, authenticated;

create function vayad_private.accept_terms(p_version text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare person constant uuid := (select auth.uid());
begin
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;
  if p_version is null or p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]{1,3})?$'
    or p_platform is null or p_platform not in ('web', 'ios', 'android') then
    raise exception 'Unknown terms' using errcode = '22023';
  end if;
  if (select count(*) from vayad_private.terms_acceptances t where t.owner_id = person) >= 100 then
    raise exception 'Too many versions' using errcode = '54000';
  end if;
  insert into vayad_private.terms_acceptances(owner_id, version, platform) values (person, p_version, p_platform)
    on conflict on constraint terms_accepted_once do nothing;
end $$;
create function public.accept_terms(p_version text, p_platform text) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.accept_terms(p_version, p_platform) $$;

-- 6. The download: everything a person gave us, except what the test lists with a reason. The direct download and the
-- one in pages both read this, so neither can miss a part the other has.
create function vayad_private.personal_extras(p_owner uuid, p_section text) returns table(id uuid, record jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  case p_section
  when 'recorded_payments' then return query
    select p.id, jsonb_build_object('id', p.id, 'draft_id', p.draft_id, 'amount', p.amount::text, 'currency', d.currency,
      'paid_on', p.paid_on, 'recorded_at', p.recorded_at)
    from vayad_private.recorded_payments p join public.invoice_drafts d on d.id = p.draft_id where p.owner_id = p_owner;
  when 'client_designs' then return query
    select c.client_id, jsonb_build_object('client_id', c.client_id, 'design', c.design->'design',
      'has_background', coalesce(c.design->>'background', '') <> '', 'updated_at', c.updated_at)
    from vayad_private.client_designs c where c.owner_id = p_owner;
  when 'client_details' then return query  -- whatever else a client's card holds, also in columns added later
    select c.id, jsonb_build_object('client_id', c.id) || (to_jsonb(c) - array['id', 'owner_id', 'workspace_id', 'name', 'email'])
    from public.workspace_clients c where c.owner_id = p_owner and c.workspace_id is null;
  when 'archived_drafts' then return query
    select a.draft_id, jsonb_build_object('draft_id', a.draft_id) from public.invoice_draft_archive a where a.owner_id = p_owner;
  when 'mailboxes' then return query  -- never the stored access
    select m.id, jsonb_build_object('id', m.id, 'provider', m.provider, 'address', m.address, 'connected_at', m.connected_at,
      'reads_version', m.reads_version, 'reads_accepted_at', m.reads_accepted_at)
    from vayad_private.personal_mailboxes m where m.owner_id = p_owner;
  when 'follow_ups' then return query
    select f.id, vayad_private.follow_up_record(f) from vayad_private.follow_ups f where f.owner_id = p_owner;
  when 'terms_accepted' then return query
    select t.id, jsonb_build_object('id', t.id, 'version', t.version, 'platform', t.platform, 'accepted_at', t.accepted_at)
    from vayad_private.terms_acceptances t where t.owner_id = p_owner;
  when 'ai_reports' then return query  -- a report has a number, and pages need an identifier
    select md5('ai report ' || r.id)::uuid, jsonb_build_object('feature', r.feature, 'reason', r.reason, 'note', r.note, 'answer', r.answer, 'reported_at', r.reported_at)
    from vayad_private.ai_reports r where r.owner_id = p_owner;
  when 'message_plans' then
    -- These tables arrive with the next migration, so an installation may not have them yet.
    if to_regclass('vayad_private.message_plans') is not null then return query
      select m.id, jsonb_build_object('id', m.id, 'draft_id', m.draft_id, 'status', m.status, 'time_zone', m.time_zone,
        'created_at', m.created_at, 'finished_at', m.finished_at, 'reminders', (select jsonb_agg(to_jsonb(s) - 'plan_id' order by s.position)
          from vayad_private.message_steps s where s.plan_id = m.id))
      from vayad_private.message_plans m where m.owner_id = p_owner;
    end if;
  when 'account' then return query
    select p_owner, jsonb_build_object(
      'follow_ups_paused', coalesce((select s.paused from vayad_private.follow_up_settings s where s.owner_id = p_owner), false),
      'plan', (select jsonb_build_object('plan', e.plan, 'starts_at', e.starts_at, 'valid_until', e.valid_until, 'ended_at', e.revoked_at)
        from vayad_private.subscription_entitlements e where e.owner_id = p_owner));
  else raise exception 'Unknown personal records section' using errcode = '22023';
  end case;
end $$;

create or replace function vayad_private.export_client_records() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  person constant uuid := (select auth.uid());
begin
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;
  return (select jsonb_object_agg(section, coalesce((select jsonb_agg(e.record order by e.id)
        from vayad_private.personal_extras(person, section) e), '[]'::jsonb))
      from unnest(array['recorded_payments', 'client_designs', 'client_details', 'archived_drafts', 'mailboxes', 'follow_ups',
        'message_plans', 'ai_reports', 'terms_accepted']) section)
    || (select e.record from vayad_private.personal_extras(person, 'account') e);
end $$;
create function vayad_private.follow_up_record(f vayad_private.follow_ups) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'mailbox', f.mailbox_address, 'client', f.client_address, 'business', f.business,
    'label', f.label, 'amount', f.amount, 'subject', f.subject, 'due_date', f.due_date, 'time_zone', f.time_zone, 'wording', f.wording,
    'status', f.status, 'reason', f.reason, 'more_time_at', f.more_time_at, 'pay_on', f.pay_on, 'created_at', f.created_at, 'ended_at', f.ended_at,
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('send_on', s.send_on, 'kind', s.kind, 'status', s.status, 'settled_at', s.settled_at) order by s.send_on)
      from vayad_private.follow_up_steps s where s.follow_up_id = f.id), '[]'::jsonb))
$$;

-- 7. Disconnecting a Google mailbox also withdraws the permission at Google, unless someone else still uses it.
create function vayad_private.mailbox_held_elsewhere(p_owner uuid, p_session uuid, p_aal text, p_address text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_owner, p_session, p_aal);
  return exists (select from vayad_private.personal_mailboxes m where m.provider = 'gmail' and m.address = lower(p_address))
    or exists (select from public.email_connections c where c.provider = 'gmail' and lower(c.sender) = lower(p_address) and c.status = 'connected');
end $$;

-- 8. Deleting an account. Only the reviewer role can run these, and only for a request in review.
create function vayad_private.leaving_workspaces(p_account uuid)
returns table(workspace_id uuid, owner boolean, others boolean, other_owner boolean, invoices boolean)
language sql stable security definer set search_path = '' as $$
  select m.workspace_id, m.role = 'owner',
    exists (select from public.workspace_members o where o.workspace_id = m.workspace_id and o.user_id <> p_account),
    exists (select from public.workspace_members o where o.workspace_id = m.workspace_id and o.user_id <> p_account and o.role = 'owner'),
    exists (select from public.invoices i where i.workspace_id = m.workspace_id)
  from public.workspace_members m where m.user_id = p_account
$$;

-- What a deletion would do, and what stops it. Reads only. Counts come from the catalogue, so a table added
-- later is counted, and one whose link to an account has no delete rule stops the deletion before it starts.
create function vayad_private.deletion_report(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  asked public.privacy_requests;
  held vayad_private.privacy_cases;
  link record;
  found_rows bigint;
  removes jsonb := '{}';
  unlinks jsonb := '{}';
  stops jsonb := '{}';
  grant_stored boolean := false;
begin
  select r.* into asked from public.privacy_requests r where r.id = p_request and r.kind = 'account_deletion';
  if not found then return null; end if;
  select c.* into held from vayad_private.privacy_cases c where c.request_id = p_request;
  if to_regclass('vayad_private.apple_deletion_grants') is not null then
    execute 'select exists (select from vayad_private.apple_deletion_grants where request_id = $1)' into grant_stored using p_request;
  end if;
  if asked.requester_id is null then
    return jsonb_build_object('account', false, 'status', asked.status, 'due_on', held.due_on, 'apple_grant', grant_stored,
      'told', held.notify_address is null);
  end if;

  for link in
    select c.conrelid::regclass::text as item, a.attname as part, c.confdeltype as rule
    from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      join pg_catalog.pg_class t on t.oid = c.conrelid join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and n.nspname in ('public', 'vayad_private')
    order by 1, 2
  loop
    execute format('select count(*) from %s where %I = $1', link.item, link.part) into found_rows using asked.requester_id;
    if found_rows = 0 then continue; end if;
    case link.rule
      when 'c' then removes := removes || jsonb_build_object(link.item, found_rows);
      when 'n' then unlinks := unlinks || jsonb_build_object(link.item || '.' || link.part, found_rows);
      else stops := stops || jsonb_build_object('no_delete_rule', coalesce(stops->>'no_delete_rule' || ', ', '') || link.item);
    end case;
  end loop;

  if not has_table_privilege('auth.users', 'delete') then stops := stops || jsonb_build_object('no_right_to_delete', 1); end if;
  if asked.status <> 'in_review' then stops := stops || jsonb_build_object('not_in_review', asked.status); end if;
  if held.hold_reason is not null then stops := stops || jsonb_build_object('on_hold', held.hold_reason); end if;
  if exists (select from vayad_private.console_owners o where o.user_id = asked.requester_id) then
    stops := stops || jsonb_build_object('console_owner', 1);
  end if;
  select count(*) into found_rows from pg_catalog.pg_namespace n where n.nspname like 'vayad\_backup%';
  if found_rows > 0 then stops := stops || jsonb_build_object('backup_copy', found_rows); end if;
  select count(*) into found_rows from vayad_private.leaving_workspaces(asked.requester_id) w where w.owner and w.others and not w.other_owner;
  if found_rows > 0 then stops := stops || jsonb_build_object('business_needs_owner', found_rows); end if;
  select count(*) into found_rows from vayad_private.leaving_workspaces(asked.requester_id) w where w.invoices and not w.others;
  if found_rows > 0 then stops := stops || jsonb_build_object('business_has_invoices', found_rows); end if;
  -- Vayad stores no files today. If that changes, they have to go first.
  if to_regclass('storage.objects') is not null then
    execute 'select count(*) from storage.objects o where to_jsonb(o)->>''owner'' = $1 or to_jsonb(o)->>''owner_id'' = $1'
      into found_rows using asked.requester_id::text;
    if found_rows > 0 then stops := stops || jsonb_build_object('stored_files', found_rows); end if;
  end if;

  return jsonb_build_object('account', true, 'status', asked.status, 'due_on', held.due_on, 'stops', stops,
    'email', (select u.email from auth.users u where u.id = asked.requester_id),
    'removes', removes, 'unlinks', unlinks,
    'usage_records', (select count(*) from vayad_private.design_generation_attempts a where a.subject_digest = sha256(uuid_send(asked.requester_id)))
      + (select count(*) from vayad_private.background_uses b where b.subject_digest = sha256(uuid_send(asked.requester_id))),
    'shared_clients', (select count(*) from public.workspace_clients c where c.owner_id = asked.requester_id and c.workspace_id is not null),
    'own_businesses', (select count(*) from vayad_private.leaving_workspaces(asked.requester_id) w where not w.others and not w.invoices),
    'history_names', (select count(*) from public.audit_events e where e.actor = asked.requester_id::text)
      + (select count(*) from public.client_activity a where a.actor = asked.requester_id::text),
    'kept_references', (select count(*) from vayad_private.invoice_corrections k where k.actor_id = asked.requester_id)
      + (select count(*) from vayad_private.group_collection_approvals g where g.approved_by = asked.requester_id
          and exists (select from public.workspace_members o where o.workspace_id = g.workspace_id and o.user_id <> asked.requester_id)),
    'apple', exists (select from auth.identities i where i.user_id = asked.requester_id and i.provider = 'apple'),
    'apple_grant', grant_stored);
end $$;

-- The stored access of the person's Google mailboxes, so that the tool can withdraw it at Google.
create function vayad_private.deletion_mailboxes(p_request uuid)
returns table(id uuid, owner_id uuid, provider text, address text, credential bytea, held_elsewhere boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.owner_id, m.provider, m.address, m.credential,
    exists (select from vayad_private.personal_mailboxes o where o.provider = 'gmail' and o.address = m.address and o.owner_id <> m.owner_id)
      or exists (select from public.email_connections c where c.provider = 'gmail' and lower(c.sender) = m.address and c.status = 'connected')
  from vayad_private.personal_mailboxes m join public.privacy_requests r on r.requester_id = m.owner_id
  where r.id = p_request and r.kind = 'account_deletion' and r.status = 'in_review'
  order by m.address
$$;

-- A client that belongs to a shared business stays there when the member who added it leaves.
create function vayad_private.release_shared_clients(p_request uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare released integer;
begin
  update public.workspace_clients c set owner_id = null from public.privacy_requests r
    where r.id = p_request and r.kind = 'account_deletion' and r.status = 'in_review'
      and c.owner_id = r.requester_id and c.workspace_id is not null;
  get diagnostics released = row_count;
  return released;
end $$;

-- Everything in one transaction: all of it happens, or none of it. Running it again after it worked changes nothing.
create function vayad_private.erase_account(p_request uuid, p_keep_business_records boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  asked public.privacy_requests;
  report jsonb;
  stops jsonb;
  account uuid;
begin
  select r.* into asked from public.privacy_requests r where r.id = p_request and r.kind = 'account_deletion' for update;
  if not found then raise exception 'No account deletion request has that number' using errcode = 'P0002'; end if;
  account := asked.requester_id;
  if account is null then
    if asked.status = 'in_review' then
      update public.privacy_requests set status = 'completed' where id = p_request;
    end if;
    return vayad_private.deletion_report(p_request);
  end if;

  perform from auth.users u where u.id = account for update;
  report := vayad_private.deletion_report(p_request);
  stops := report->'stops';
  if p_keep_business_records then stops := stops - 'business_has_invoices'; end if;
  if stops <> '{}'::jsonb then
    raise exception 'The deletion was stopped' using errcode = '55000', detail = stops::text;
  end if;

  -- Businesses with no other member. Issued invoices are accounting records: that business stays, silent and unowned.
  update public.email_connections c set status = 'revoked' from vayad_private.leaving_workspaces(account) w
    where c.workspace_id = w.workspace_id and not w.others and c.status <> 'revoked';
  update public.workspaces b set automation_paused = true from vayad_private.leaving_workspaces(account) w
    where b.id = w.workspace_id and not w.others and w.invoices;
  delete from public.workspaces b using vayad_private.leaving_workspaces(account) w
    where b.id = w.workspace_id and not w.others and not w.invoices;
  perform vayad_private.release_shared_clients(p_request);

  -- Records that hold the account's number without a link to it.
  delete from vayad_private.design_generation_attempts a where a.subject_digest = sha256(uuid_send(account));
  delete from vayad_private.background_uses b where b.subject_digest = sha256(uuid_send(account));
  update public.audit_events e set actor = 'deleted-account' where e.actor = account::text;
  update public.client_activity a set actor = 'deleted-account' where a.actor = account::text;

  -- Their other open requests have nobody to answer.
  update public.privacy_requests r set status = case r.status when 'received' then 'cancelled' else 'closed' end
    where r.requester_id = account and r.id <> p_request and r.status in ('received', 'in_review');
  update vayad_private.privacy_cases c set notify_address = coalesce(report->>'email', c.notify_address) where c.request_id = p_request;

  -- The sign-in service keeps its own log with the email address, where the project stores that log in the database.
  if to_regclass('auth.audit_log_entries') is not null then
    execute 'delete from auth.audit_log_entries where payload->>''actor_id'' = $1 or payload #>> ''{traits,user_id}'' = $1' using account::text;
  end if;
  -- A sign-in that was started and not finished can hold the provider's access, and nothing links it to the account.
  if to_regclass('auth.flow_state') is not null then
    execute 'delete from auth.flow_state where user_id = $1' using account;
  end if;
  delete from auth.mfa_factors f where f.user_id = account;
  delete from auth.users u where u.id = account;
  if not found then raise exception 'The sign-in account was not removed' using errcode = '55000'; end if;

  update public.privacy_requests set status = 'completed' where id = p_request;
  insert into vayad_private.console_history(action, detail) values ('account_deleted', 'account_deletion');
  return report - 'email' - 'stops';
end $$;

revoke all on function
  vayad_private.open_privacy_case(), vayad_private.transition_privacy_request(), vayad_private.read_privacy_requests(),
  vayad_private.console_requests(), vayad_private.console_hold_request(uuid, text, date), vayad_private.console_person_told(uuid),
  vayad_private.leaving(uuid), vayad_private.follow_up_allowed(vayad_private.follow_ups, text, text[]),
  vayad_private.clean_expired_records(), vayad_private.accept_terms(text, text), vayad_private.follow_up_record(vayad_private.follow_ups),
  vayad_private.personal_extras(uuid, text),
  vayad_private.mailbox_held_elsewhere(uuid, uuid, text, text), vayad_private.leaving_workspaces(uuid),
  vayad_private.deletion_report(uuid), vayad_private.deletion_mailboxes(uuid), vayad_private.release_shared_clients(uuid),
  vayad_private.erase_account(uuid, boolean),
  public.read_privacy_requests(), public.console_requests(), public.console_hold_request(uuid, text, date),
  public.console_person_told(uuid), public.accept_terms(text, text)
  from public, anon, authenticated;
grant execute on function
  vayad_private.read_privacy_requests(), vayad_private.console_requests(), vayad_private.console_hold_request(uuid, text, date),
  vayad_private.console_person_told(uuid), vayad_private.accept_terms(text, text),
  public.read_privacy_requests(), public.console_requests(), public.console_hold_request(uuid, text, date),
  public.console_person_told(uuid), public.accept_terms(text, text)
  to authenticated;
grant execute on function vayad_private.mailbox_held_elsewhere(uuid, uuid, text, text) to vayad_mailbox_api;
grant usage on schema vayad_private to vayad_privacy_reviewer;
grant execute on function vayad_private.deletion_report(uuid), vayad_private.deletion_mailboxes(uuid),
  vayad_private.erase_account(uuid, boolean) to vayad_privacy_reviewer;

-- 9. The links that made a deletion fail, or that took a shared business's clients along.
-- An approver can only disappear together with the account. A rule without one matches no member, so it sends nothing.
create or replace function vayad_private.protect_rule_version() returns trigger
language plpgsql set search_path = 'pg_catalog' as $$
begin
  if (new.definition, new.digest, new.workspace_id, new.approved_at)
     is distinct from (old.definition, old.digest, old.workspace_id, old.approved_at)
     or (new.approved_by is distinct from old.approved_by and (new.approved_by is not null or new.status <> old.status
       or exists (select from auth.users u where u.id = old.approved_by))) then
    raise exception 'Approved rule versions are immutable' using errcode = '42501';
  end if;
  return new;
end $$;

alter table public.workspace_clients alter column owner_id drop not null,
  add constraint workspace_clients_belongs check (owner_id is not null or workspace_id is not null) not valid;
alter table public.workspace_clients validate constraint workspace_clients_belongs;

alter table public.workspaces alter column created_by drop not null, drop constraint workspaces_created_by_fkey,
  add constraint workspaces_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null not valid;
alter table public.automation_rule_versions alter column approved_by drop not null, drop constraint automation_rule_versions_approved_by_fkey,
  add constraint automation_rule_versions_approved_by_fkey foreign key (approved_by) references auth.users(id) on delete set null not valid;
alter table public.workspaces validate constraint workspaces_created_by_fkey;
alter table public.automation_rule_versions validate constraint automation_rule_versions_approved_by_fkey;

commit;
