-- Reminders a person approved, sent from their own mailbox after reading that client's emails. Forward only.
-- Nothing a client writes is stored: only what it meant for the follow-up, and when it was checked.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $$ begin
  if exists (select from pg_catalog.pg_roles where rolname = 'vayad_follow_up_runner') then
    if exists (select from pg_catalog.pg_roles r where r.rolname = 'vayad_follow_up_runner'
      and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
        or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))) then
      raise exception 'Existing follow-up role has unexpected privileges';
    end if;
  else
    create role vayad_follow_up_runner nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_follow_up_runner;

-- Which version of the page the person accepted. It goes with the mailbox when they disconnect or connect again.
alter table vayad_private.personal_mailboxes
  add column reads_version text check (reads_version ~ '^[0-9a-z.-]{1,32}$'),
  add column reads_accepted_at timestamptz,
  add constraint personal_mailbox_acceptance check ((reads_version is null) = (reads_accepted_at is null));
alter table vayad_private.personal_mailbox_states
  add column reads_version text check (reads_version ~ '^[0-9a-z.-]{1,32}$');

create table vayad_private.follow_ups (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  send_digest bytea not null check (octet_length(send_digest) = 32),
  choice_digest bytea not null unique check (octet_length(choice_digest) = 32),
  mailbox_address text not null check (length(mailbox_address) between 3 and 254),
  client_address text not null check (length(client_address) between 3 and 254 and client_address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  business text not null check (length(business) between 1 and 200),
  label text not null check (length(label) between 1 and 80),
  amount text not null check (length(amount) between 1 and 60),
  subject text not null check (length(subject) between 1 and 300),
  message_id text not null check (length(message_id) <= 400),
  due_date date not null,
  time_zone text not null check (length(time_zone) between 1 and 64),
  wording jsonb not null check (jsonb_typeof(wording) = 'object' and octet_length(wording::text) <= 20000),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  reason text check (reason in ('person', 'paid', 'question', 'stop', 'unclear', 'refused', 'finished')),
  problem text check (problem in ('check_failed', 'send_failed', 'unknown')),
  read_from timestamptz not null default clock_timestamp(),
  checked_at timestamptz,
  retry_at timestamptz not null default clock_timestamp(),
  weekly_left smallint not null default 4 check (weekly_left between 0 and 4),
  more_time_at timestamptz,
  pay_on date,
  choices_left smallint not null default 3 check (choices_left between 0 and 3),
  lease uuid,
  taken_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  constraint follow_up_once unique (owner_id, send_digest),
  constraint follow_up_reason check ((status = 'active') = (reason is null)),
  constraint follow_up_ended check ((status = 'ended') = (ended_at is not null)),
  constraint follow_up_lease check ((lease is null) = (taken_at is null))
);
create index follow_ups_active on vayad_private.follow_ups (retry_at) where status = 'active';
create index follow_ups_client on vayad_private.follow_ups (owner_id, lower(client_address));
create table vayad_private.follow_up_steps (
  follow_up_id uuid not null references vayad_private.follow_ups(id) on delete cascade,
  send_on date not null,
  kind text not null check (kind in ('before', 'due', 'after', 'weekly', 'chosen')),
  status text not null default 'waiting' check (status in ('waiting', 'claimed', 'sent', 'skipped', 'refused', 'unknown')),
  settled_at timestamptz,
  primary key (follow_up_id, send_on)
);
create table vayad_private.follow_up_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  paused boolean not null default false
);
alter table vayad_private.follow_ups enable row level security;
alter table vayad_private.follow_up_steps enable row level security;
alter table vayad_private.follow_up_settings enable row level security;
revoke all on vayad_private.follow_ups, vayad_private.follow_up_steps, vayad_private.follow_up_settings
  from public, anon, authenticated, vayad_mailbox_api, vayad_follow_up_runner;

-- ---- The person's own actions. Each checks the live session first. ----

create or replace function vayad_private.mailbox_view(m vayad_private.personal_mailboxes)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'provider', m.provider, 'address', m.address, 'ready', not m.refused,
    'connected_at', m.connected_at, 'reads_version', m.reads_version)
$$;

create function vayad_private.ask_mailbox_reading(p_owner uuid, p_session uuid, p_aal text, p_digest bytea, p_version text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  update vayad_private.personal_mailbox_states set reads_version = p_version
    where state_digest = p_digest and owner_id = p_owner and session_id = p_session;
end $$;

-- Read before the one-time sign-in is used up.
create function vayad_private.asked_mailbox_reading(p_owner uuid, p_session uuid, p_aal text, p_digest bytea)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  return (select s.reads_version from vayad_private.personal_mailbox_states s
    where s.state_digest = p_digest and s.owner_id = p_owner and s.session_id = p_session);
end $$;

create function vayad_private.accept_mailbox_reading(p_owner uuid, p_session uuid, p_aal text, p_id uuid, p_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved vayad_private.personal_mailboxes;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  update vayad_private.personal_mailboxes set reads_version = p_version, reads_accepted_at = clock_timestamp()
    where id = p_id and owner_id = p_owner returning * into saved;
  return case when saved.id is not null then vayad_private.mailbox_view(saved) end;
end $$;

create function vayad_private.follow_up_view(f vayad_private.follow_ups)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'mailbox', f.mailbox_address, 'client', f.client_address, 'label', f.label,
    'amount', f.amount, 'due_date', f.due_date, 'status', f.status, 'reason', f.reason, 'problem', f.problem,
    'checked_at', f.checked_at, 'more_time_at', f.more_time_at, 'pay_on', f.pay_on, 'created_at', f.created_at,
    'next_on', (select min(s.send_on) from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'waiting'),
    'last_sent_on', (select max(s.send_on) from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'sent'))
$$;

create function vayad_private.list_follow_ups(p_owner uuid, p_session uuid, p_aal text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_owner, p_session, p_aal);
  return jsonb_build_object(
    'paused', coalesce((select s.paused from vayad_private.follow_up_settings s where s.owner_id = p_owner), false),
    'items', coalesce((select jsonb_agg(vayad_private.follow_up_view(f) order by f.status = 'ended', f.created_at desc, f.id)
      from vayad_private.follow_ups f where f.owner_id = p_owner
        and (f.ended_at is null or f.ended_at > clock_timestamp() - interval '90 days')), '[]'::jsonb));
end $$;

-- Only for an email that this person's mailbox accepted, from a mailbox whose reading they agreed to.
create function vayad_private.start_follow_up(p_owner uuid, p_session uuid, p_aal text, p_id uuid, p_send bytea, p_choice bytea,
  p_version text, p_details jsonb, p_steps jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  today date;
  made vayad_private.follow_ups;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  select f.* into made from vayad_private.follow_ups f where f.owner_id = p_owner and f.send_digest = p_send;
  if found then return vayad_private.follow_up_view(made); end if;
  if not exists (select from vayad_private.personal_mailbox_sends s where s.owner_id = p_owner and s.send_digest = p_send and s.accepted) then
    raise exception 'That email was not sent' using errcode = 'P0002';
  end if;
  if not exists (select from vayad_private.personal_mailboxes m where m.owner_id = p_owner
    and m.address = lower(p_details->>'mailbox_address') and m.reads_version = p_version and not m.refused) then
    raise exception 'Reading is not accepted for that mailbox' using errcode = '55000';
  end if;
  if (select count(*) from vayad_private.follow_ups f where f.owner_id = p_owner and f.status <> 'ended') >= 200 then
    raise exception 'Follow-up limit reached' using errcode = '54000';
  end if;
  if not exists (select from pg_catalog.pg_timezone_names z where z.name = p_details->>'time_zone') then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  today := (clock_timestamp() at time zone (p_details->>'time_zone'))::date;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) not between 1 and 3 or exists (
    select from jsonb_to_recordset(p_steps) as s(send_on date, kind text)
    where s.send_on is null or s.send_on < today or s.send_on > today + 730 or s.kind is null or s.kind not in ('before', 'due', 'after')) then
    raise exception 'Wrong reminder dates' using errcode = '22023';
  end if;
  insert into vayad_private.follow_ups(id, owner_id, send_digest, choice_digest, mailbox_address, client_address, business, label, amount,
      subject, message_id, due_date, time_zone, wording)
    select p_id, p_owner, p_send, p_choice, lower(d.mailbox_address), d.client_address, d.business, d.label, d.amount,
      d.subject, d.message_id, d.due_date, d.time_zone, d.wording
    from jsonb_to_record(p_details) as d(mailbox_address text, client_address text, business text, label text, amount text,
      subject text, message_id text, due_date date, time_zone text, wording jsonb)
    returning * into made;
  insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind)
    select p_id, s.send_on, s.kind from jsonb_to_recordset(p_steps) as s(send_on date, kind text);
  return vayad_private.follow_up_view(made);
end $$;

create function vayad_private.change_follow_up(p_owner uuid, p_session uuid, p_aal text, p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  f vayad_private.follow_ups;
  today date;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  select x.* into f from vayad_private.follow_ups x where x.id = p_id and x.owner_id = p_owner for update;
  if not found then return p_action = 'remove'; end if;
  if p_action = 'remove' then
    delete from vayad_private.follow_ups where id = p_id;
  elsif p_action = 'pause' and f.status = 'active' then
    update vayad_private.follow_ups set status = 'paused', reason = 'person' where id = p_id;
  elsif p_action = 'continue' and f.status = 'paused' then
    -- The person has seen what the client wrote. Only newer emails count from here.
    today := (clock_timestamp() at time zone f.time_zone)::date;
    update vayad_private.follow_ups set status = 'active', reason = null, problem = null, read_from = clock_timestamp(),
      retry_at = clock_timestamp(), weekly_left = 4 where id = p_id;
    update vayad_private.follow_up_steps set status = 'skipped', settled_at = clock_timestamp()
      where follow_up_id = p_id and status = 'waiting' and send_on < today;
    if not exists (select from vayad_private.follow_up_steps s where s.follow_up_id = p_id and s.status = 'waiting') then
      insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (p_id, today + 7, 'weekly') on conflict do nothing;
    end if;
  elsif p_action not in ('pause', 'continue') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  return true;
end $$;

create function vayad_private.pause_follow_ups(p_owner uuid, p_session uuid, p_aal text, p_paused boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  insert into vayad_private.follow_up_settings(owner_id, paused) values (p_owner, p_paused)
    on conflict (owner_id) do update set paused = excluded.paused;
end $$;

-- ---- The scheduled job. It has no person, so every rule is checked here. ----

create function vayad_private.follow_up_allowed(f vayad_private.follow_ups, p_version text, p_providers text[])
returns boolean language sql stable set search_path = '' as $$
  select f.status = 'active'
    and extract(hour from clock_timestamp() at time zone f.time_zone) between 9 and 16
    and not exists (select from vayad_private.follow_up_settings s where s.owner_id = f.owner_id and s.paused)
    and exists (select from vayad_private.personal_mailboxes m where m.owner_id = f.owner_id and m.address = f.mailbox_address
      and not m.refused and m.reads_version = p_version and m.provider = any(p_providers))
    and exists (select from vayad_private.subscription_entitlements e where e.owner_id = f.owner_id and e.revoked_at is null
      and e.starts_at <= clock_timestamp() and e.valid_until > clock_timestamp())
    and exists (select from auth.users u where u.id = f.owner_id and u.deleted_at is null and not u.is_anonymous
      and (u.banned_until is null or u.banned_until <= clock_timestamp()))
    and exists (select from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'waiting'
      and s.send_on <= (clock_timestamp() at time zone f.time_zone)::date)
    -- One reminder a day to a client, whatever it is about.
    and not exists (select from vayad_private.follow_ups o join vayad_private.follow_up_steps s on s.follow_up_id = o.id
      where o.owner_id = f.owner_id and lower(o.client_address) = lower(f.client_address) and s.status in ('claimed', 'sent', 'unknown')
        and (s.settled_at at time zone f.time_zone)::date = (clock_timestamp() at time zone f.time_zone)::date)
$$;

-- After a reminder has gone out, or may have: the next weekly one, or the end.
create function vayad_private.follow_up_next(p_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  f vayad_private.follow_ups;
begin
  select x.* into f from vayad_private.follow_ups x where x.id = p_id;
  if exists (select from vayad_private.follow_up_steps s where s.follow_up_id = p_id and s.status = 'waiting') then return; end if;
  if f.weekly_left > 1 and (select s.kind from vayad_private.follow_up_steps s where s.follow_up_id = p_id
      and s.status in ('sent', 'unknown') order by s.send_on desc limit 1) = 'weekly' then
    insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind)
      values (p_id, (clock_timestamp() at time zone f.time_zone)::date + 7, 'weekly') on conflict do nothing;
    update vayad_private.follow_ups set weekly_left = weekly_left - 1 where id = p_id;
  elsif f.status = 'active' then
    update vayad_private.follow_ups set status = 'ended', reason = 'finished', ended_at = clock_timestamp() where id = p_id;
  end if;
end $$;

create function vayad_private.take_follow_up(p_version text, p_providers text[])
returns table(id uuid, lease uuid, owner_id uuid, mailbox_id uuid, provider text, mailbox_address text, credential bytea,
  client_address text, business text, label text, amount text, subject text, message_id text, due_date date, wording jsonb,
  kind text, send_on date, read_from timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f vayad_private.follow_ups;
  step vayad_private.follow_up_steps;
  stale uuid;
begin
  -- A run that stopped halfway. A claimed reminder may have gone out, so it is never tried again.
  for stale in select x.id from vayad_private.follow_ups x where x.lease is not null and x.taken_at < clock_timestamp() - interval '3 minutes'
      for update skip locked loop
    update vayad_private.follow_ups set lease = null, taken_at = null where id = stale;
    update vayad_private.follow_up_steps set status = 'unknown', settled_at = clock_timestamp() where follow_up_id = stale and status = 'claimed';
    if found then
      update vayad_private.follow_ups set problem = 'unknown' where id = stale;
      perform vayad_private.follow_up_next(stale);
    end if;
  end loop;
  delete from vayad_private.follow_ups where ended_at < clock_timestamp() - interval '90 days';

  select x.* into f from vayad_private.follow_ups x
    where x.status = 'active' and x.lease is null and x.retry_at <= clock_timestamp()
      and vayad_private.follow_up_allowed(x, p_version, p_providers)
    order by x.retry_at, x.id limit 1 for update skip locked;
  if not found then return; end if;
  select s.* into step from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'waiting'
    and s.send_on <= (clock_timestamp() at time zone f.time_zone)::date order by s.send_on desc limit 1;
  update vayad_private.follow_up_steps set status = 'skipped', settled_at = clock_timestamp()
    where follow_up_id = f.id and status = 'waiting' and send_on < step.send_on;
  update vayad_private.follow_ups set lease = gen_random_uuid(), taken_at = clock_timestamp() where id = f.id returning * into f;
  return query select f.id, f.lease, f.owner_id, m.id, m.provider, m.address, m.credential, f.client_address, f.business, f.label,
      f.amount, f.subject, f.message_id, f.due_date, f.wording, step.kind, step.send_on, f.read_from
    from vayad_private.personal_mailboxes m where m.owner_id = f.owner_id and m.address = f.mailbox_address;
end $$;

-- True only when the reminder may go out now. It is claimed in the same step.
create function vayad_private.decide_follow_up(p_id uuid, p_lease uuid, p_send_on date, p_outcome text, p_version text, p_providers text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  f vayad_private.follow_ups;
  today date;
begin
  select x.* into f from vayad_private.follow_ups x where x.id = p_id;
  if not found then return false; end if;
  -- Two follow-ups to one client are decided one after the other.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(f.owner_id::text || lower(f.client_address), 670126));
  select x.* into f from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease for update;
  if not found or exists (select from vayad_private.follow_up_steps s where s.follow_up_id = p_id and s.status = 'claimed') then
    return false;  -- one decision for each run
  end if;
  today := (clock_timestamp() at time zone f.time_zone)::date;
  if p_outcome = 'send' then
    if not vayad_private.follow_up_allowed(f, p_version, p_providers) then
      update vayad_private.follow_ups set lease = null, taken_at = null where id = p_id;
      return false;
    end if;
    update vayad_private.follow_up_steps set status = 'claimed', settled_at = clock_timestamp()
      where follow_up_id = p_id and send_on = p_send_on and status = 'waiting';
    if not found then  -- the client chose another date meanwhile
      update vayad_private.follow_ups set lease = null, taken_at = null where id = p_id;
      return false;
    end if;
    -- A small overlap, for an email that reached the mailbox but not yet its search.
    update vayad_private.follow_ups set checked_at = taken_at, read_from = greatest(read_from, taken_at - interval '2 minutes'), problem = null
      where id = p_id;
    return true;
  end if;
  if p_outcome = 'check_failed' then
    update vayad_private.follow_ups set problem = 'check_failed', retry_at = clock_timestamp() + interval '1 hour', lease = null, taken_at = null
      where id = p_id;
  elsif p_outcome = 'refused' then
    update vayad_private.personal_mailboxes set refused = true where owner_id = f.owner_id and address = f.mailbox_address;
    update vayad_private.follow_ups set lease = null, taken_at = null where id = p_id;
  elsif p_outcome = 'more_time' then
    delete from vayad_private.follow_up_steps where follow_up_id = p_id and status = 'waiting';
    insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (p_id, today + 7, 'weekly') on conflict do nothing;
    update vayad_private.follow_ups set checked_at = taken_at, read_from = taken_at, more_time_at = taken_at, problem = null, lease = null, taken_at = null
      where id = p_id;
  elsif p_outcome in ('paid', 'question', 'stop', 'unclear') then
    update vayad_private.follow_ups set checked_at = taken_at, read_from = taken_at, problem = null, lease = null, taken_at = null,
      status = 'paused', reason = coalesce(reason, p_outcome) where id = p_id;
  else
    raise exception 'Unknown outcome' using errcode = '22023';
  end if;
  return false;
end $$;

create function vayad_private.finish_follow_up(p_id uuid, p_lease uuid, p_result text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease for update;
  if not found then return; end if;
  if p_result not in ('sent', 'unknown', 'refused', 'later', 'reconnect') then raise exception 'Unknown result' using errcode = '22023'; end if;
  update vayad_private.follow_up_steps set settled_at = case when p_result in ('later', 'reconnect') then null else clock_timestamp() end,
      status = case when p_result in ('later', 'reconnect') then 'waiting' else p_result end
    where follow_up_id = p_id and status = 'claimed';
  if not found then return; end if;
  if p_result = 'reconnect' then
    update vayad_private.personal_mailboxes m set refused = true from vayad_private.follow_ups f
      where f.id = p_id and m.owner_id = f.owner_id and m.address = f.mailbox_address;
  end if;
  update vayad_private.follow_ups set lease = null, taken_at = null,
      problem = case p_result when 'later' then 'send_failed' when 'unknown' then 'unknown' end,
      retry_at = case when p_result = 'later' then clock_timestamp() + interval '1 hour' else clock_timestamp() end,
      status = case when p_result = 'refused' and status = 'active' then 'paused' else status end,
      reason = case when p_result = 'refused' and status = 'active' then 'refused' else reason end
    where id = p_id;
  if p_result in ('sent', 'unknown') then perform vayad_private.follow_up_next(p_id); end if;
end $$;

create function vayad_private.renew_follow_up_mailbox(p_id uuid, p_lease uuid, p_old bytea, p_new bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update vayad_private.personal_mailboxes m set credential = p_new from vayad_private.follow_ups f
    where f.id = p_id and f.lease = p_lease and m.owner_id = f.owner_id and m.address = f.mailbox_address and m.credential = p_old;
  return found;
end $$;

-- ---- The client's page. The link's secret is the only key, and only its fingerprint is stored. ----

create function vayad_private.follow_up_choice_open(f vayad_private.follow_ups)
returns boolean language sql stable set search_path = '' as $$
  -- The last reminder's button still works for a while.
  select (f.status <> 'ended' or f.ended_at > clock_timestamp() - interval '30 days')
    and exists (select from vayad_private.personal_mailboxes m where m.owner_id = f.owner_id and m.address = f.mailbox_address and m.reads_version is not null)
$$;

create function vayad_private.read_follow_up_choice(p_choice bytea)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('business', f.business, 'label', f.label, 'amount', f.amount, 'due_date', f.due_date,
      'pay_on', f.pay_on, 'choices_left', f.choices_left,
      'earliest', (clock_timestamp() at time zone f.time_zone)::date + 1, 'latest', (clock_timestamp() at time zone f.time_zone)::date + 60)
    from vayad_private.follow_ups f where f.choice_digest = p_choice and vayad_private.follow_up_choice_open(f)
$$;

create function vayad_private.choose_follow_up_date(p_choice bytea, p_date date)
returns text language plpgsql security definer set search_path = '' as $$
declare
  f vayad_private.follow_ups;
  today date;
begin
  select x.* into f from vayad_private.follow_ups x where x.choice_digest = p_choice for update;
  if not found or not vayad_private.follow_up_choice_open(f) then return 'closed'; end if;
  if f.pay_on = p_date then return 'saved'; end if;
  if f.choices_left = 0 then return 'limit'; end if;
  today := (clock_timestamp() at time zone f.time_zone)::date;
  if p_date is null or p_date not between today + 1 and today + 60 then return 'date'; end if;
  delete from vayad_private.follow_up_steps where follow_up_id = f.id and status = 'waiting';
  insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (f.id, p_date, 'chosen'), (f.id, p_date + 7, 'after');
  update vayad_private.follow_ups set pay_on = p_date, choices_left = choices_left - 1, ended_at = null,
      status = case when status = 'ended' then 'active' else status end, reason = case when status = 'ended' then null else reason end
    where id = f.id;
  return 'saved';
end $$;

do $$
declare
  fn regprocedure;
  name text;
begin
  for fn, name in select p.oid::regprocedure, p.proname::text from pg_catalog.pg_proc p
    where p.pronamespace = 'vayad_private'::regnamespace and (p.proname like '%follow_up%' or p.proname like '%mailbox_reading') loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    if name in ('ask_mailbox_reading', 'asked_mailbox_reading', 'accept_mailbox_reading', 'list_follow_ups', 'start_follow_up',
        'change_follow_up', 'pause_follow_ups') then
      execute format('grant execute on function %s to vayad_mailbox_api', fn);
    elsif name in ('take_follow_up', 'decide_follow_up', 'finish_follow_up', 'renew_follow_up_mailbox', 'read_follow_up_choice',
        'choose_follow_up_date') then
      execute format('grant execute on function %s to vayad_follow_up_runner', fn);
    end if;
  end loop;
end $$;
commit;
