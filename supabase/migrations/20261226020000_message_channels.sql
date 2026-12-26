-- Reminders that go out by themselves through the business's own Telegram, WhatsApp, LINE or SMS account. Forward only.
-- Three things have to be true for one message: the client agreed themself, the person approved this exact text, and the
-- database allows it at that moment. Everything here is checked again in the same step that claims a message.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $$ begin
  if exists (select from pg_catalog.pg_roles where rolname = 'vayad_message_runner') then
    if exists (select from pg_catalog.pg_roles r where r.rolname = 'vayad_message_runner'
      and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
        or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))) then
      raise exception 'Existing message role has unexpected privileges';
    end if;
  else
    create role vayad_message_runner nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_message_runner;

create table vayad_private.message_accounts (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('telegram', 'whatsapp', 'line', 'sms')),
  provider text not null,
  name text not null check (length(name) between 1 and 120),        -- what a client sees
  address text not null check (length(address) between 1 and 120),  -- the bot, account, number or sender name at the service
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 2000),
  credential bytea not null check (octet_length(credential) between 30 and 8192),
  refused boolean not null default false,
  waiting boolean not null,  -- until the service has reached Vayad once, a STOP could get lost
  connected_at timestamptz not null default clock_timestamp(),
  constraint message_account_way check (provider = channel or (channel = 'sms' and provider in ('semaphore', 'twilio'))),
  constraint message_account_once unique (owner_id, channel)
);

-- What the client themself agreed to, and when they stopped. The link's secret is only stored as a fingerprint.
create table vayad_private.message_agreements (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.workspace_clients(id) on delete cascade,
  channel text not null check (channel in ('telegram', 'whatsapp', 'line', 'sms')),
  sender text not null check (length(sender) between 1 and 120),  -- the account's address; another account needs a new yes
  reaches text not null default '' check (length(reaches) <= 80),  -- the number, or the chat once the client opened it
  also_from text check (length(also_from) <= 80),  -- how the service itself writes that number, so that replies are recognised
  token_digest bytea not null unique check (octet_length(token_digest) = 32),
  state text not null default 'asked' check (state in ('asked', 'waiting', 'agreed', 'stopped')),
  time_zone text check (length(time_zone) between 1 and 64),
  wording text check (wording ~ '^[0-9a-z.-]{1,32}$'),
  start_digest bytea unique check (octet_length(start_digest) = 32),
  start_until timestamptz,
  asked_at timestamptz not null default clock_timestamp(),
  agreed_at timestamptz,
  stopped_at timestamptz,
  no_at timestamptz,                        -- the client's own no, to every way. Only their own yes takes it back
  by_reply boolean not null default false,  -- the no came from their own number or chat, so a link is not enough to take it back
  history jsonb not null default '[]' check (jsonb_typeof(history) = 'array' and jsonb_array_length(history) <= 20),
  constraint message_agreement_once unique (owner_id, client_id, channel),
  constraint message_agreement_code check ((start_digest is null) = (start_until is null)),
  constraint message_agreement_yes check (state <> 'agreed' or (agreed_at is not null and time_zone is not null and wording is not null and reaches <> ''
    and no_at is null and not by_reply))
);
create index message_agreements_client on vayad_private.message_agreements (client_id);
create index message_agreements_reaches on vayad_private.message_agreements (owner_id, channel, reaches);

-- The person's yes to one plan. The fingerprint covers every word, the client and the way, so any change needs a new yes.
create table vayad_private.message_approvals (
  plan_id uuid primary key references vayad_private.message_plans(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.workspace_clients(id) on delete cascade,
  positions smallint[] not null check (cardinality(positions) between 1 and 12),
  wording text not null check (wording ~ '^[0-9a-z.-]{1,32}$'),
  digest bytea not null check (octet_length(digest) = 32),
  approved_at timestamptz not null default clock_timestamp(),
  retry_at timestamptz not null default clock_timestamp(),
  lease uuid,
  taken_at timestamptz,
  constraint message_approval_lease check ((lease is null) = (taken_at is null))
);
create index message_approvals_owner on vayad_private.message_approvals (owner_id);
create index message_approvals_client on vayad_private.message_approvals (client_id);
create index message_approvals_taken on vayad_private.message_approvals (taken_at) where lease is not null;
create index message_steps_planned on vayad_private.message_steps (send_on) where status = 'planned';

-- One row for each message that was handed to a service, also after its plan is gone, because the limits count it.
create table vayad_private.message_sends (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.workspace_clients(id) on delete cascade,
  plan_id uuid references vayad_private.message_plans(id) on delete set null,
  position smallint not null check (position between 1 and 12),
  channel text not null check (channel in ('telegram', 'whatsapp', 'line', 'sms')),
  status text not null default 'claimed' check (status in ('claimed', 'accepted', 'unknown', 'refused')),
  reason text check (reason in ('address', 'text', 'blocked', 'other')),
  reference text check (length(reference) <= 200),
  claimed_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  constraint message_send_once unique (plan_id, position),
  constraint message_send_settled check ((status = 'claimed') = (settled_at is null)),
  constraint message_send_reason check ((status = 'refused') = (reason is not null))
);
create index message_sends_client on vayad_private.message_sends (client_id, claimed_at);
create index message_sends_claimed on vayad_private.message_sends (claimed_at) where status = 'claimed';
create index message_sends_reference on vayad_private.message_sends (owner_id, reference) where reference is not null;

-- Services repeat their notices. A notice that was handled before does nothing.
create table vayad_private.message_events (
  account_id uuid not null references vayad_private.message_accounts(id) on delete cascade,
  digest bytea not null check (octet_length(digest) = 32),
  seen_at timestamptz not null default clock_timestamp(),
  primary key (account_id, digest)
);

alter table vayad_private.message_accounts enable row level security;
alter table vayad_private.message_agreements enable row level security;
alter table vayad_private.message_approvals enable row level security;
alter table vayad_private.message_sends enable row level security;
alter table vayad_private.message_events enable row level security;
revoke all on vayad_private.message_accounts, vayad_private.message_agreements, vayad_private.message_approvals,
  vayad_private.message_sends, vayad_private.message_events from public, anon, authenticated, vayad_draft_api, vayad_message_runner;

-- ---- What is true right now. Used by the person's own page and by the job, so both say the same. ----

-- The client a plan belongs to: the same match as the client page, where the name wins over the email address.
create function vayad_private.message_plan_client(p_plan uuid) returns uuid
language sql stable set search_path = '' as $$
  select w.id from vayad_private.message_plans m
    join vayad_private.client_estimates e on e.root_id = m.draft_id and e.owner_id = m.owner_id and e.latest
    join public.workspace_clients w on w.owner_id = m.owner_id and w.workspace_id is null
      and (vayad_private.client_key(w.name) = e.client_key or (e.client_email <> '' and lower(btrim(w.email)) = e.client_email))
    where m.id = p_plan
    order by vayad_private.client_key(w.name) = e.client_key desc, w.id limit 1
$$;

-- Everything a reminder is made of, except what is still owed. Its fingerprint is what the person approves.
create function vayad_private.message_facts(p_plan uuid, p_wording text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('wording', p_wording, 'client_id', c.id, 'client', c.name, 'phone', c.phone,
      'title', coalesce(btrim(s.snapshot #>> '{content,document_title}'), ''), 'number', coalesce(e.draft_number, ''),
      'currency', e.currency, 'total', e.total::text, 'due_date', e.due_date,
      'business', coalesce(btrim(b.profile->>'name'), ''), 'bank', coalesce(b.profile->>'bankName', ''),
      'account_name', coalesce(b.profile->>'accountName', ''), 'account_number', coalesce(b.profile->>'accountNumber', ''),
      'methods', case when jsonb_typeof(b.profile->'paymentMethods') = 'array' then b.profile->'paymentMethods' else '[]'::jsonb end,
      'steps', (select jsonb_agg(jsonb_build_object('position', x.position, 'send_on', x.send_on, 'channel', x.channel, 'words', x.words) order by x.position)
        from vayad_private.message_steps x where x.plan_id = m.id),
      'accounts', (select coalesce(jsonb_object_agg(a.channel, jsonb_build_object('provider', a.provider, 'name', a.name, 'address', a.address, 'details', a.details)), '{}'::jsonb)
        from vayad_private.message_accounts a where a.owner_id = m.owner_id
          and exists (select from vayad_private.message_steps x where x.plan_id = m.id and x.channel = a.channel)))
    from vayad_private.message_plans m
    join vayad_private.client_estimates e on e.root_id = m.draft_id and e.owner_id = m.owner_id and e.latest
    join public.invoice_draft_snapshots s on s.draft_id = e.draft_id and s.owner_id = m.owner_id
    left join public.workspace_clients c on c.id = vayad_private.message_plan_client(m.id)
    left join public.business_profiles b on b.owner_id = m.owner_id
    where m.id = p_plan
$$;
create function vayad_private.message_fingerprint(p_plan uuid, p_wording text) returns bytea
language sql stable set search_path = '' as $$ select sha256(convert_to(vayad_private.message_facts(p_plan, p_wording)::text, 'UTF8')) $$;

-- What is still owed on a plan's invoice. Nothing when it is in the archive.
create function vayad_private.message_balance(p_plan uuid) returns numeric
language sql stable set search_path = '' as $$
  select case when exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = e.owner_id) then 0
      else greatest(e.total - coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = e.root_id and p.owner_id = e.owner_id), 0), 0) end
    from vayad_private.message_plans m join vayad_private.client_estimates e on e.root_id = m.draft_id and e.owner_id = m.owner_id and e.latest
    where m.id = p_plan
$$;

-- How Vayad may reach a client by itself: a working account, and the client's own yes to exactly that account and number.
-- India's rules ask for a registered sender for every reminder, so clients there only get the ones a person sends.
create function vayad_private.message_way(p_client uuid, p_channel text)
returns table(account_id uuid, provider text, credential bytea, reaches text, time_zone text)
language sql stable set search_path = '' as $$
  select k.id, k.provider, k.credential, g.reaches, g.time_zone
    from public.workspace_clients c
    join vayad_private.message_accounts k on k.owner_id = c.owner_id and k.channel = p_channel and not k.refused and not k.waiting
    join vayad_private.message_agreements g on g.client_id = c.id and g.owner_id = c.owner_id and g.channel = k.channel
      and g.state = 'agreed' and g.sender = k.address and (k.channel not in ('sms', 'whatsapp') or g.reaches = c.phone)
    where c.id = p_client and c.workspace_id is null and not c.opted_out and c.phone !~ '^\+91'
      and g.time_zone not in ('Asia/Kolkata', 'Asia/Calcutta')
$$;

-- One person can be saved twice. These are all records of the business with the same phone number, or that agreed with the
-- same number or chat. The limits and a stop are for the person who gets the messages.
create function vayad_private.message_same_person(p_client uuid) returns setof uuid
language sql stable set search_path = '' as $$
  select p_client
  union select o.id from public.workspace_clients c join public.workspace_clients o on o.owner_id = c.owner_id and o.workspace_id is null and o.phone = c.phone
    where c.id = p_client and c.phone <> ''
  union select x.client_id from vayad_private.message_agreements g
    join vayad_private.message_agreements x on x.owner_id = g.owner_id and x.channel = g.channel and x.reaches = g.reaches
    where g.client_id = p_client and g.reaches <> ''
$$;

-- Every reminder a person got since a moment, over all ways: from Vayad, sent by the person, and by email.
create function vayad_private.messages_since(p_client uuid, p_since timestamptz) returns bigint
language sql stable set search_path = '' as $$
  with same as materialized (select vayad_private.message_same_person(p_client) as id)
  select (select count(*) from vayad_private.message_sends s where s.client_id in (select id from same) and s.status <> 'refused' and s.claimed_at > p_since)
    + (select count(*) from public.workspace_clients c join vayad_private.message_plans m on m.owner_id = c.owner_id
        join vayad_private.message_steps s on s.plan_id = m.id and s.status = 'sent' and s.settled_at > p_since
        where c.id = p_client and vayad_private.message_plan_client(m.id) in (select id from same)
          and not exists (select from vayad_private.message_sends x where x.plan_id = m.id and x.position = s.position and x.status <> 'refused'))
    + (select count(distinct (s.follow_up_id, s.send_on)) from public.workspace_clients c
        join vayad_private.follow_ups f on f.owner_id = c.owner_id and lower(f.client_address) = lower(btrim(c.email))
        join vayad_private.follow_up_steps s on s.follow_up_id = f.id and s.status in ('claimed', 'sent', 'unknown') and s.settled_at > p_since
        where c.id in (select id from same))
$$;

-- Whether the person's yes still fits what would be sent. A client who stopped and started again is a reason to look again.
create function vayad_private.message_approved(a vayad_private.message_approvals) returns boolean
language sql stable set search_path = '' as $$
  select a.digest = vayad_private.message_fingerprint(a.plan_id, a.wording) and a.client_id = vayad_private.message_plan_client(a.plan_id)
    and not exists (select from vayad_private.message_steps s join vayad_private.message_agreements g on g.client_id = a.client_id and g.channel = s.channel
      where s.plan_id = a.plan_id and s.status = 'planned' and s.position = any(a.positions) and g.agreed_at > a.approved_at)
$$;

-- The one message of this plan that may go out right now, or null. Only the newest that is due, on its day or the day after.
create function vayad_private.message_next(a vayad_private.message_approvals, p_providers text[], p_wording text) returns smallint
language plpgsql stable set search_path = '' as $$
declare
  step vayad_private.message_steps;
  way record;
  here timestamp;
begin
  if a.wording <> p_wording or vayad_private.leaving(a.owner_id)
      or not exists (select from vayad_private.message_plans m where m.id = a.plan_id and m.status = 'active')
      or not exists (select from auth.users u where u.id = a.owner_id and u.deleted_at is null and not u.is_anonymous
        and (u.banned_until is null or u.banned_until <= clock_timestamp()))
      or not exists (select from vayad_private.subscription_entitlements e where e.owner_id = a.owner_id and e.revoked_at is null
        and e.starts_at <= clock_timestamp() and e.valid_until > clock_timestamp()) then
    return null;
  end if;
  -- The newest one whose day has come anywhere. A day that hasn't come for the client yet is looked at again later.
  select s.* into step from vayad_private.message_steps s where s.plan_id = a.plan_id and s.status = 'planned'
    and s.send_on <= (clock_timestamp() at time zone 'UTC')::date + 1 order by s.send_on desc limit 1;
  if not found then return null; end if;
  select w.* into way from vayad_private.message_way(a.client_id, step.channel) w;
  here := clock_timestamp() at time zone coalesce(way.time_zone, 'UTC');
  if step.send_on > here::date then
    select s.* into step from vayad_private.message_steps s where s.plan_id = a.plan_id and s.status = 'planned'
      and s.send_on <= here::date order by s.send_on desc limit 1;
    if not found then return null; end if;
    select w.* into way from vayad_private.message_way(a.client_id, step.channel) w;
    here := clock_timestamp() at time zone coalesce(way.time_zone, 'UTC');
  end if;
  if way.provider is null or way.provider <> all(p_providers) or step.position <> all(a.positions)
      or step.send_on not between here::date - 1 and here::date or extract(hour from here) not between 9 and 19
      or exists (select from vayad_private.message_sends x where x.plan_id = a.plan_id and x.position = step.position)
      or vayad_private.message_balance(a.plan_id) <= 0 or not vayad_private.message_approved(a)
      or vayad_private.messages_since(a.client_id, here::date::timestamp at time zone way.time_zone) > 0
      or vayad_private.messages_since(a.client_id, clock_timestamp() - interval '7 days') >= 3
      or vayad_private.messages_since(a.client_id, clock_timestamp() - interval '30 days') >= 10 then
    return null;
  end if;
  return step.position;
end $$;

-- Whether a client themself said no. A new yes to one way ends that, and the other ways each need their own.
create function vayad_private.message_client_said_no(p_client uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(bool_or(g.no_at is not null) and not bool_or(g.state = 'agreed'), false)
    from vayad_private.message_agreements g where g.client_id in (select vayad_private.message_same_person(p_client))
$$;

-- Whether the client with this email address wants no reminders: the switch on their card, or their own stop.
create function vayad_private.client_said_no(p_owner uuid, p_address text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select from public.workspace_clients c where c.owner_id = p_owner and c.workspace_id is null
    and (lower(btrim(c.email)) = lower(p_address) or exists (select from vayad_private.client_estimates e
      where e.owner_id = c.owner_id and e.client_key = vayad_private.client_key(c.name) and e.client_email = lower(p_address)))
    and (c.opted_out or vayad_private.message_client_said_no(c.id)))
$$;

-- The client's page says that a stop covers email too. The rules for email stay as they are, and this comes on top.
create or replace function vayad_private.follow_up_allowed(f vayad_private.follow_ups, p_version text, p_providers text[]) returns boolean
language sql stable set search_path = '' as $$
  select vayad_private.follow_up_due(f, p_version, p_providers) and not vayad_private.leaving(f.owner_id)
    and not vayad_private.client_said_no(f.owner_id, f.client_address)
$$;
create or replace function vayad_private.follow_up_view(f vayad_private.follow_ups)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'mailbox', f.mailbox_address, 'client', f.client_address, 'label', f.label,
    'amount', f.amount, 'due_date', f.due_date, 'status', case when s.no then 'paused' else f.status end,
    'reason', case when s.no then 'stop' else f.reason end, 'problem', f.problem,
    'checked_at', f.checked_at, 'more_time_at', f.more_time_at, 'pay_on', f.pay_on, 'created_at', f.created_at,
    'next_on', (select min(s.send_on) from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'waiting'),
    'last_sent_on', (select max(s.send_on) from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'sent'))
  from (select f.status = 'active' and vayad_private.client_said_no(f.owner_id, f.client_address) as no) s
$$;

create function vayad_private.message_history(p_history jsonb, p_entry jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_array_length(p_history) >= 20 then p_history - 0 else p_history end || jsonb_build_array(p_entry)
$$;

-- A client's no. It stops every way at once, also email, and the person sees that this client doesn't want reminders.
-- "p_reply" says that it came from the client's own number or chat, and not from the page, which whoever has the link can use.
create function vayad_private.stop_message_client(p_client uuid, p_reply boolean) returns void
language plpgsql set search_path = '' as $$
declare
  same constant uuid[] := array(select vayad_private.message_same_person(p_client));
begin
  update vayad_private.message_agreements g set state = 'stopped', stopped_at = clock_timestamp(), no_at = clock_timestamp(), by_reply = g.by_reply or p_reply,
      start_digest = null, start_until = null, history = vayad_private.message_history(g.history, jsonb_build_object('what', 'stopped', 'by', 'client',
        'how', case when p_reply then 'reply' else 'page' end, 'at', clock_timestamp()))
    where g.client_id = any(same) and (g.state <> 'stopped' or g.no_at is null or (p_reply and not g.by_reply));
  update public.workspace_clients set opted_out = true where id = any(same) and not opted_out;
  update vayad_private.follow_ups f set status = 'paused', reason = 'stop' from public.workspace_clients c
    where c.id = any(same) and f.owner_id = c.owner_id and f.status = 'active' and vayad_private.client_said_no(f.owner_id, f.client_address);
end $$;

-- A client's yes that takes back their own no, for this way only.
create function vayad_private.start_message_agreement(p_id uuid, p_reaches text) returns void
language plpgsql set search_path = '' as $$
declare
  client uuid;
begin
  update vayad_private.message_agreements set state = 'agreed', reaches = p_reaches, stopped_at = null, no_at = null, by_reply = false, start_digest = null, start_until = null
    where id = p_id returning client_id into client;
  -- They answered from the same place, so their page counts again for the other ways.
  update vayad_private.message_agreements set by_reply = false where client_id in (select vayad_private.message_same_person(client)) and by_reply;
  update public.workspace_clients set opted_out = false where id = client and opted_out;
end $$;

-- ---- The person's own actions. Each checks the live session first. ----

create function vayad_private.message_account_view(a vayad_private.message_accounts) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'channel', a.channel, 'provider', a.provider, 'name', a.name, 'address', a.address,
    'details', a.details, 'refused', a.refused, 'waiting', a.waiting, 'connected_at', a.connected_at)
$$;

create function vayad_private.list_message_accounts(p_actor uuid, p_session uuid, p_aal text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select coalesce(jsonb_agg(vayad_private.message_account_view(a) order by a.channel), '[]'::jsonb)
    from vayad_private.message_accounts a where a.owner_id = p_actor);
end $$;

-- Ten tries an hour, counted together with the ones for mailboxes.
create function vayad_private.begin_message_check(p_actor uuid, p_session uuid, p_aal text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670128));
  delete from vayad_private.personal_mailbox_attempts where owner_id = p_actor and tried_at <= clock_timestamp() - interval '1 hour';
  if (select count(*) from vayad_private.personal_mailbox_attempts where owner_id = p_actor) >= 10 then return false; end if;
  insert into vayad_private.personal_mailbox_attempts(owner_id) values (p_actor);
  return true;
end $$;

-- Removes an account and says which one it was. While it is away nobody hears a STOP, so every client of it is asked again.
-- Semaphore never hears one. There a stop is made on the page, and that works without the account.
create function vayad_private.drop_message_account(p_owner uuid, p_channel text, p_keep uuid)
returns table(id uuid, provider text, credential bytea)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
begin
  update vayad_private.message_agreements g set state = case when g.no_at is null then 'asked' else 'stopped' end, start_digest = null, start_until = null,
      history = vayad_private.message_history(g.history, jsonb_build_object('what', 'disconnected', 'by', 'business', 'at', clock_timestamp()))
    from vayad_private.message_accounts a where a.owner_id = p_owner and a.channel = p_channel and a.id is distinct from p_keep and a.provider <> 'semaphore'
      and g.owner_id = a.owner_id and g.channel = a.channel and g.state in ('agreed', 'waiting');
  return query delete from vayad_private.message_accounts a where a.owner_id = p_owner and a.channel = p_channel and a.id is distinct from p_keep
    returning a.id, a.provider, a.credential;
end $$;

create function vayad_private.save_message_account(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_channel text, p_provider text,
  p_name text, p_address text, p_details jsonb, p_credential bytea, p_waiting boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved vayad_private.message_accounts;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670128));
  perform vayad_private.drop_message_account(p_actor, p_channel, p_id);
  insert into vayad_private.message_accounts as a (id, owner_id, channel, provider, name, address, details, credential, waiting)
    values (p_id, p_actor, p_channel, p_provider, p_name, p_address, p_details, p_credential, p_waiting)
    on conflict (id) do update set provider = excluded.provider, name = excluded.name, address = excluded.address, details = excluded.details,
      credential = excluded.credential, waiting = excluded.waiting, refused = false, connected_at = clock_timestamp()
      where a.owner_id = p_actor and a.channel = p_channel
    returning * into saved;
  if saved.id is null then raise exception 'Another account has this ID' using errcode = '42501'; end if;
  return vayad_private.message_account_view(saved);
end $$;

-- Gone at once. What it returns is only used to tell the service to stop calling Vayad.
create function vayad_private.forget_message_account(p_actor uuid, p_session uuid, p_aal text, p_channel text)
returns table(id uuid, provider text, credential bytea)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return query select d.id, d.provider, d.credential from vayad_private.drop_message_account(p_actor, p_channel, null) d;
end $$;

create function vayad_private.message_client_ways(p_client uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'channel', g.channel,
      'state', case when g.no_at is null then g.state else 'stopped' end, 'asked_at', g.asked_at, 'agreed_at', g.agreed_at,
      'stopped_at', g.stopped_at,
      -- Another account, or another number, needs a new yes.
      'current', exists (select from vayad_private.message_accounts a where a.owner_id = g.owner_id and a.channel = g.channel and a.address = g.sender)
        and (g.channel not in ('sms', 'whatsapp') or g.reaches = c.phone)) order by g.channel), '[]'::jsonb)
    from vayad_private.message_agreements g join public.workspace_clients c on c.id = g.client_id where g.client_id = p_client
$$;

create function vayad_private.read_message_client(p_actor uuid, p_session uuid, p_aal text, p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select jsonb_build_object('client', c.name, 'phone', c.phone, 'opted_out', c.opted_out, 'ways', vayad_private.message_client_ways(c.id),
      'business', coalesce((select btrim(b.profile->>'name') from public.business_profiles b where b.owner_id = p_actor), ''))
    from public.workspace_clients c where c.id = p_client and c.owner_id = p_actor and c.workspace_id is null);
end $$;

-- A page where the client can say yes. Asking twice gives the same page, and a client who stopped is not asked again.
create function vayad_private.ask_message_client(p_actor uuid, p_session uuid, p_aal text, p_client uuid, p_channel text, p_id uuid, p_token bytea)
returns table(answer text, id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  c public.workspace_clients;
  account vayad_private.message_accounts;
  known vayad_private.message_agreements;
  number text;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  select w.* into c from public.workspace_clients w where w.id = p_client and w.owner_id = p_actor and w.workspace_id is null for update;
  if not found then return query select 'missing', null::uuid; return; end if;
  select a.* into account from vayad_private.message_accounts a where a.owner_id = p_actor and a.channel = p_channel and not a.refused and not a.waiting;
  if not found then return query select 'account', null::uuid; return; end if;
  if coalesce((select btrim(b.profile->>'name') from public.business_profiles b where b.owner_id = p_actor), '') = '' then
    return query select 'business', null::uuid; return;
  end if;
  if c.phone ~ '^\+91' then return query select 'country', null::uuid; return; end if;
  number := case when p_channel in ('sms', 'whatsapp') then c.phone else '' end;
  if number = '' and p_channel in ('sms', 'whatsapp') then return query select 'phone', null::uuid; return; end if;
  select g.* into known from vayad_private.message_agreements g where g.client_id = c.id and g.channel = p_channel for update;
  -- Neither another number nor another app is a way around the client's own no.
  if vayad_private.message_client_said_no(c.id) or known.no_at is not null or (known.state = 'stopped' and (number = '' or known.reaches = number)) then
    return query select 'stopped', known.id; return;
  end if;
  if known.sender = account.address and (number = '' or known.reaches = number) then return query select 'saved', known.id; return; end if;
  delete from vayad_private.message_agreements g where g.id = known.id;
  insert into vayad_private.message_agreements(id, owner_id, client_id, channel, sender, reaches, token_digest, history)
    values (p_id, p_actor, c.id, p_channel, account.address, number, p_token, coalesce(known.history, '[]'));
  return query select 'saved', p_id;
end $$;

create function vayad_private.read_message_sending(p_actor uuid, p_session uuid, p_aal text, p_plan uuid, p_wording text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select jsonb_build_object('facts', vayad_private.message_facts(m.id, p_wording), 'seen', encode(vayad_private.message_fingerprint(m.id, p_wording), 'hex'),
      'balance', vayad_private.message_balance(m.id)::text, 'status', m.status, 'opted_out', coalesce(c.opted_out, false),
      'ways', case when c.id is null then '[]'::jsonb else vayad_private.message_client_ways(c.id) end,
      'reachable', (select coalesce(jsonb_object_agg(x.channel, w.provider), '{}'::jsonb) from (select distinct s.channel from vayad_private.message_steps s where s.plan_id = m.id) x
        cross join lateral vayad_private.message_way(c.id, x.channel) w),
      'on', (select jsonb_build_object('approved_at', a.approved_at, 'positions', to_jsonb(a.positions),
          'current', a.wording = p_wording and vayad_private.message_approved(a)) from vayad_private.message_approvals a where a.plan_id = m.id),
      'results', (select coalesce(jsonb_agg(jsonb_build_object('position', s.position, 'channel', s.channel, 'status', s.status, 'reason', s.reason,
          'at', coalesce(s.settled_at, s.claimed_at)) order by s.position), '[]'::jsonb) from vayad_private.message_sends s where s.plan_id = m.id),
      'open', (select coalesce(jsonb_agg(s.position order by s.position), '[]'::jsonb) from vayad_private.message_steps s where s.plan_id = m.id and s.status = 'planned'))
    from vayad_private.message_plans m left join public.workspace_clients c on c.id = vayad_private.message_plan_client(m.id)
    where m.id = p_plan and m.owner_id = p_actor);
end $$;

-- The yes counts only for the exact page the person saw. Anything that changed since then is shown again first.
create function vayad_private.approve_message_sending(p_actor uuid, p_session uuid, p_aal text, p_plan uuid, p_seen bytea, p_positions int[], p_wording text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  client uuid;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform from vayad_private.message_plans m where m.id = p_plan and m.owner_id = p_actor and m.status <> 'finished' for update;
  if not found then return 'missing'; end if;
  client := vayad_private.message_plan_client(p_plan);
  if client is null then return 'client'; end if;
  if vayad_private.message_fingerprint(p_plan, p_wording) <> p_seen then return 'changed'; end if;
  if exists (select from unnest(p_positions) n where not exists (select from vayad_private.message_steps s
      where s.plan_id = p_plan and s.position = n and s.status = 'planned' and exists (select from vayad_private.message_way(client, s.channel)))) then
    return 'agreement';
  end if;
  insert into vayad_private.message_approvals(plan_id, owner_id, client_id, positions, wording, digest)
    values (p_plan, p_actor, client, p_positions::smallint[], p_wording, p_seen)
    on conflict (plan_id) do update set client_id = excluded.client_id, positions = excluded.positions, wording = excluded.wording, digest = excluded.digest,
      approved_at = clock_timestamp(), retry_at = clock_timestamp();
  return 'on';
end $$;

create function vayad_private.stop_message_sending(p_actor uuid, p_session uuid, p_aal text, p_plan uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  delete from vayad_private.message_approvals where plan_id = p_plan and owner_id = p_actor;
  return exists (select from vayad_private.message_plans m where m.id = p_plan and m.owner_id = p_actor);
end $$;

-- What Vayad did and will do with the reminders of each plan. The list of plans itself stays as it is, so the app that is
-- live while this is applied keeps working. "provider" is set only while Vayad would send that reminder itself.
create function vayad_private.list_message_sending(p_actor uuid, p_session uuid, p_aal text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select coalesce(jsonb_agg(jsonb_build_object('plan_id', m.id, 'position', s.position, 'wording', a.wording, 'result', x.status, 'provider', w.provider)), '[]'::jsonb)
    from vayad_private.message_plans m
    join vayad_private.message_steps s on s.plan_id = m.id
    left join vayad_private.message_sends x on x.plan_id = m.id and x.position = s.position
      and not (s.status = 'sent' and x.status = 'refused')  -- the person sent that one after all
    left join vayad_private.message_approvals a on a.plan_id = m.id and vayad_private.message_approved(a)
    left join lateral (select v.provider from vayad_private.message_way(a.client_id, s.channel) v
      where s.status = 'planned' and x.id is null and s.position = any(a.positions)
        and s.send_on >= (clock_timestamp() at time zone v.time_zone)::date - 1) w on true
    where m.owner_id = p_actor and (x.id is not null or w.provider is not null));
end $$;

-- ---- The job. It gets one message at a time, and only what it needs for that one. ----

create function vayad_private.close_message_plan(p_plan uuid) returns void
language sql set search_path = '' as $$
  update vayad_private.message_plans m set status = 'finished', finished_at = clock_timestamp()
    where m.id = p_plan and m.status <> 'finished'
      and not exists (select from vayad_private.message_steps s where s.plan_id = p_plan and s.status = 'planned')
$$;

create function vayad_private.settle_message_send(p_send uuid, p_status text, p_reason text, p_reference text) returns void
language plpgsql set search_path = '' as $$
declare
  s vayad_private.message_sends;
begin
  update vayad_private.message_sends set status = p_status, reason = p_reason, reference = p_reference, settled_at = clock_timestamp()
    where id = p_send and status = 'claimed' returning * into s;
  if not found or s.plan_id is null or p_status = 'refused' then return; end if;  -- a refused one stays, so the person can send it
  -- One that may have gone out is never offered again.
  update vayad_private.message_steps set status = case when p_status = 'accepted' then 'sent' else 'skipped' end, settled_at = clock_timestamp()
    where plan_id = s.plan_id and position = s.position and status = 'planned';
  perform vayad_private.close_message_plan(s.plan_id);
end $$;

create function vayad_private.take_message(p_providers text[], p_wording text)
returns table(plan_id uuid, lease uuid, "position" smallint, account_id uuid, owner_id uuid, provider text, credential bytea)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  a vayad_private.message_approvals;
  today constant date := (clock_timestamp() at time zone 'UTC')::date;
  stale uuid;
  left_over uuid;
  candidate uuid;
  turn smallint;
begin
  -- A run that stopped halfway. A claimed message may have gone out, so it is never tried again.
  for stale in select x.plan_id from vayad_private.message_approvals x where x.lease is not null and x.taken_at < clock_timestamp() - interval '3 minutes'
      for update skip locked loop
    update vayad_private.message_approvals set lease = null, taken_at = null where plan_id = stale;
  end loop;
  for left_over in select x.id from vayad_private.message_sends x where x.status = 'claimed' and x.claimed_at < clock_timestamp() - interval '3 minutes'
      for update skip locked loop
    perform vayad_private.settle_message_send(left_over, 'unknown', null, null);
  end loop;
  -- Only reminders whose day and hour have come where the client is are looked at closely. A finished plan costs nothing.
  for candidate in select x.plan_id from vayad_private.message_steps s
      join vayad_private.message_approvals x on x.plan_id = s.plan_id and s.position = any(x.positions) and x.lease is null and x.retry_at <= clock_timestamp()
      join vayad_private.message_agreements g on g.client_id = x.client_id and g.channel = s.channel and g.state = 'agreed'
      cross join lateral (select clock_timestamp() at time zone g.time_zone as here) l
      where s.status = 'planned' and s.send_on between today - 2 and today + 1
        and s.send_on between l.here::date - 1 and l.here::date and extract(hour from l.here) between 9 and 19
      order by x.retry_at, x.plan_id loop
    select x.* into a from vayad_private.message_approvals x where x.plan_id = candidate and x.lease is null for update skip locked;
    if found then turn := vayad_private.message_next(a, p_providers, p_wording); end if;
    exit when turn is not null;
  end loop;
  if turn is null then return; end if;
  update vayad_private.message_approvals set lease = gen_random_uuid(), taken_at = clock_timestamp() where plan_id = a.plan_id returning * into a;
  return query select a.plan_id, a.lease, turn, w.account_id, a.owner_id, w.provider, w.credential
    from vayad_private.message_steps s cross join lateral vayad_private.message_way(a.client_id, s.channel) w
    where s.plan_id = a.plan_id and s.position = turn;
end $$;

-- What to send and where, only when it may go out now. It is claimed in the same step, so it can't go out twice.
create function vayad_private.decide_message(p_plan uuid, p_lease uuid, p_position int, p_providers text[], p_wording text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a vayad_private.message_approvals;
  step vayad_private.message_steps;
  sent uuid;
begin
  select x.* into a from vayad_private.message_approvals x where x.plan_id = p_plan and x.lease = p_lease;
  if not found then return null; end if;
  -- The reminders of one business are decided one after the other, because two of its clients can be the same person.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a.owner_id::text, 670127));
  -- A payment, a stop, or the person's own "I sent it" that comes in now waits for this decision or is seen by it.
  perform from vayad_private.message_plans m where m.id = p_plan for update;
  perform from public.workspace_clients c where c.id = a.client_id for share;
  select x.* into a from vayad_private.message_approvals x where x.plan_id = p_plan and x.lease = p_lease for update;
  if not found then return null; end if;
  if vayad_private.message_next(a, p_providers, p_wording) is distinct from p_position::smallint then
    update vayad_private.message_approvals set lease = null, taken_at = null where plan_id = p_plan;
    return null;
  end if;
  update vayad_private.message_steps s set status = 'skipped', settled_at = clock_timestamp()
    where s.plan_id = p_plan and s.position < p_position and s.status = 'planned';
  select s.* into step from vayad_private.message_steps s where s.plan_id = p_plan and s.position = p_position;
  insert into vayad_private.message_sends(owner_id, client_id, plan_id, position, channel)
    values (a.owner_id, a.client_id, p_plan, p_position, step.channel) returning id into sent;
  update vayad_private.message_approvals set lease = null, taken_at = null where plan_id = p_plan;
  return (select jsonb_build_object('send_id', sent, 'to', w.reaches, 'channel', step.channel, 'words', step.words,
      'balance', vayad_private.message_balance(p_plan)::text, 'facts', vayad_private.message_facts(p_plan, p_wording))
    from vayad_private.message_way(a.client_id, step.channel) w);
end $$;

-- Gives a message back that was taken but not decided, because its access couldn't be read. The person connects again.
create function vayad_private.release_message(p_plan uuid, p_lease uuid, p_account uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update vayad_private.message_approvals set lease = null, taken_at = null, retry_at = clock_timestamp() + interval '1 hour'
    where plan_id = p_plan and lease = p_lease;
  if found then
    update vayad_private.message_accounts k set refused = true from vayad_private.message_approvals a
      where a.plan_id = p_plan and k.id = p_account and k.owner_id = a.owner_id;
  end if;
end $$;

create function vayad_private.finish_message(p_send uuid, p_result text, p_reference text, p_reason text, p_known_as text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s vayad_private.message_sends;
begin
  if p_result not in ('accepted', 'unknown', 'refused', 'later', 'reconnect', 'blocked', 'stopped') then
    raise exception 'Unknown result' using errcode = '22023';
  end if;
  select x.* into s from vayad_private.message_sends x where x.id = p_send and x.status = 'claimed' for update;
  if not found then return; end if;
  update vayad_private.message_agreements g set also_from = p_known_as
    where g.client_id = s.client_id and g.channel = s.channel and g.asked_at < s.claimed_at and p_known_as is not null;
  if p_result in ('later', 'reconnect') then  -- the service said clearly that it did not take the message
    delete from vayad_private.message_sends where id = p_send;
    update vayad_private.message_approvals set retry_at = clock_timestamp() + interval '1 hour' where plan_id = s.plan_id;
    if p_result = 'reconnect' then
      update vayad_private.message_accounts set refused = true where owner_id = s.owner_id and channel = s.channel;
    end if;
    return;
  end if;
  perform vayad_private.settle_message_send(p_send, case when p_result in ('blocked', 'stopped') then 'refused' else p_result end,
    case when p_result = 'refused' then coalesce(p_reason, 'other') when p_result in ('blocked', 'stopped') then 'blocked' end, p_reference);
  if p_result = 'stopped' then
    perform vayad_private.stop_message_client(s.client_id, true);
  elsif p_result = 'blocked' then
    update vayad_private.message_agreements set state = 'stopped', stopped_at = clock_timestamp()
      where client_id = s.client_id and channel = s.channel and state <> 'stopped';
  end if;
end $$;

-- ---- The client's page. The link's secret is the only key, and only its fingerprint is stored. ----

create function vayad_private.read_message_agreement(p_token bytea, p_providers text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('channel', g.channel, 'state', g.state, 'business', coalesce(btrim(b.profile->>'name'), ''),
      'sender', coalesce(a.name, ''), 'address', coalesce(a.address, ''), 'details', coalesce(a.details, '{}'::jsonb),
      'number', case when g.channel in ('sms', 'whatsapp') and length(g.reaches) > 8 then left(g.reaches, 3) || ' ••• ' || right(g.reaches, 3) else '' end,
      'open', a.id is not null and not vayad_private.leaving(g.owner_id))
    from vayad_private.message_agreements g
    left join public.business_profiles b on b.owner_id = g.owner_id
    left join vayad_private.message_accounts a on a.owner_id = g.owner_id and a.channel = g.channel and a.address = g.sender
      and not a.refused and not a.waiting and a.provider = any(p_providers)
    where g.token_digest = p_token
$$;

-- What is kept of a yes.
create function vayad_private.message_yes(g vayad_private.message_agreements, p_wording text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('what', 'agreed', 'by', 'client', 'at', clock_timestamp(), 'wording', p_wording, 'channel', g.channel, 'sender', g.sender,
    'business', (select btrim(b.profile->>'name') from public.business_profiles b where b.owner_id = g.owner_id))
$$;

create function vayad_private.agree_messages(p_token bytea, p_zone text, p_wording text, p_code bytea, p_providers text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare
  g vayad_private.message_agreements;
  direct boolean;
  hears boolean;
begin
  select x.* into g from vayad_private.message_agreements x where x.token_digest = p_token for update;
  if not found then return 'missing'; end if;
  if (vayad_private.read_message_agreement(p_token, p_providers)->>'open')::boolean is not true then return 'closed'; end if;
  if not exists (select from pg_catalog.pg_timezone_names z where z.name = p_zone) then return 'zone'; end if;
  if p_zone in ('Asia/Kolkata', 'Asia/Calcutta') then return 'country'; end if;
  if g.state = 'agreed' then return 'agreed'; end if;
  direct := g.channel in ('sms', 'whatsapp');  -- a chat is only known once the client opened it
  if g.state = 'stopped' and direct then
    -- The business has this link too. A number that can answer proves who starts it again, so the page only keeps the time zone.
    select a.provider = 'whatsapp' or (a.provider = 'twilio' and a.address like '+%') into hears
      from vayad_private.message_accounts a where a.owner_id = g.owner_id and a.channel = g.channel;
    if hears then
      update vayad_private.message_agreements set time_zone = p_zone, wording = p_wording where id = g.id;
      return 'reply';
    end if;
  end if;
  -- They stopped in another app and never used this one, or can't answer here.
  if g.by_reply and (direct or g.reaches = '') then return 'elsewhere'; end if;
  update vayad_private.message_agreements x set time_zone = p_zone, wording = p_wording, agreed_at = clock_timestamp(), state = 'waiting',
      start_digest = case when direct then null else p_code end, start_until = case when direct then null else clock_timestamp() + interval '1 day' end,
      history = vayad_private.message_history(x.history, vayad_private.message_yes(x, p_wording))
    where x.id = g.id;
  if direct then perform vayad_private.start_message_agreement(g.id, g.reaches); end if;
  return case when direct then 'agreed' else 'waiting' end;
end $$;

create function vayad_private.stop_messages(p_token bytea) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  client uuid;
begin
  select g.client_id into client from vayad_private.message_agreements g where g.token_digest = p_token;
  if not found then return false; end if;
  perform vayad_private.stop_message_client(client, false);
  return true;
end $$;

-- ---- What a service tells Vayad. The caller has checked its signature. ----

create function vayad_private.read_message_account(p_account uuid) returns table(owner_id uuid, provider text, name text, address text, credential bytea)
language sql stable security definer set search_path = '' as $$
  select a.owner_id, a.provider, a.name, a.address, a.credential from vayad_private.message_accounts a where a.id = p_account
$$;

create function vayad_private.hear_message(p_account uuid, p_event bytea, p_kind text, p_from text, p_code bytea, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k vayad_private.message_accounts;
  g vayad_private.message_agreements;
  s vayad_private.message_sends;
begin
  if p_kind not in ('other', 'start', 'again', 'stop', 'unsure', 'blocked', 'failed') then raise exception 'Unknown notice' using errcode = '22023'; end if;
  select a.* into k from vayad_private.message_accounts a where a.id = p_account;
  if not found then return jsonb_build_object('answer', 'missing'); end if;
  insert into vayad_private.message_events(account_id, digest) values (p_account, p_event) on conflict do nothing;
  if not found then return jsonb_build_object('answer', 'repeated'); end if;
  update vayad_private.message_accounts set waiting = false where id = p_account and waiting;
  if p_kind = 'start' then
    select x.* into g from vayad_private.message_agreements x where x.start_digest = p_code and x.owner_id = k.owner_id and x.channel = k.channel
      and x.sender = k.address and x.state = 'waiting' and x.start_until > clock_timestamp() for update;
    if not found then return jsonb_build_object('answer', 'unknown'); end if;
    -- Whoever has the link can open it in a chat of their own. After a no it has to be the chat that said no.
    if g.no_at is not null and (g.by_reply or g.reaches <> '') and g.reaches <> p_from then return jsonb_build_object('answer', 'elsewhere'); end if;
    perform vayad_private.start_message_agreement(g.id, p_from);
    return jsonb_build_object('answer', 'agreed', 'business', (select btrim(b.profile->>'name') from public.business_profiles b where b.owner_id = k.owner_id));
  elsif p_kind = 'again' then
    -- START, from someone who stopped and whose own time zone is known. They wrote it to this account, so it counts for this one.
    for g in select x.* from vayad_private.message_agreements x where x.owner_id = k.owner_id and x.channel = k.channel
        and p_from <> '' and p_from in (x.reaches, x.also_from) and (x.state = 'stopped' or x.no_at is not null) and x.time_zone is not null and x.wording is not null loop
      g.sender := k.address;
      update vayad_private.message_agreements x set sender = g.sender, agreed_at = clock_timestamp(),
        history = vayad_private.message_history(x.history, vayad_private.message_yes(g, g.wording) || '{"how": "reply"}') where x.id = g.id;
      perform vayad_private.start_message_agreement(g.id, g.reaches);
    end loop;
    return jsonb_build_object('answer', case when g.id is null then 'unknown' else 'agreed' end,
      'business', (select btrim(b.profile->>'name') from public.business_profiles b where b.owner_id = k.owner_id));
  elsif p_kind = 'stop' then
    for g in select x.* from vayad_private.message_agreements x where x.owner_id = k.owner_id and x.channel = k.channel
        and p_from <> '' and p_from in (x.reaches, x.also_from) loop
      perform vayad_private.stop_message_client(g.client_id, true);
    end loop;
    return jsonb_build_object('answer', case when g.id is null then 'unknown' else 'stopped' end);
  elsif p_kind in ('unsure', 'blocked') then
    -- They closed this chat, or wrote something that may mean stop. That ends this one way, and the person sees it.
    update vayad_private.message_agreements x set state = 'stopped', stopped_at = clock_timestamp(),
        history = vayad_private.message_history(x.history, jsonb_build_object('what', p_kind, 'by', 'client', 'at', clock_timestamp()))
      where x.owner_id = k.owner_id and x.channel = k.channel and p_from <> '' and p_from in (x.reaches, x.also_from) and x.state <> 'stopped';
  elsif p_kind = 'failed' then
    -- The service took the message and later said that it couldn't deliver it. The person can send it themselves.
    update vayad_private.message_sends x set status = 'refused', reason = 'other', settled_at = clock_timestamp()
      where x.owner_id = k.owner_id and x.channel = k.channel and x.reference = p_reference and x.status = 'accepted' returning * into s;
    if s.plan_id is not null and exists (select from vayad_private.message_plans m where m.id = s.plan_id and (m.status <> 'finished'
        or not exists (select from vayad_private.message_plans o where o.owner_id = m.owner_id and o.draft_id = m.draft_id and o.status <> 'finished'))) then
      update vayad_private.message_plans set status = 'active', finished_at = null where id = s.plan_id and status = 'finished';
      update vayad_private.message_steps set status = 'planned', settled_at = null where plan_id = s.plan_id and position = s.position and status = 'sent';
    end if;
  end if;
  return jsonb_build_object('answer', 'heard');
end $$;

-- ---- The person's download, and rows that have done their job. ----

create or replace function vayad_private.personal_extras(p_owner uuid, p_section text) returns table(id uuid, record jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  case p_section
  when 'recorded_payments' then return query
    -- An invoice can change its currency until its first payment, so the newest one is the currency of the payments.
    select p.id, jsonb_build_object('id', p.id, 'draft_id', p.draft_id, 'amount', p.amount::text, 'currency', coalesce(e.currency, d.currency),
      'paid_on', p.paid_on, 'recorded_at', p.recorded_at)
    from vayad_private.recorded_payments p join public.invoice_drafts d on d.id = p.draft_id
      left join vayad_private.client_estimates e on e.root_id = p.draft_id and e.owner_id = p.owner_id and e.latest
    where p.owner_id = p_owner;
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
  when 'message_plans' then return query
    select m.id, jsonb_build_object('id', m.id, 'draft_id', m.draft_id, 'status', m.status, 'time_zone', m.time_zone,
      'created_at', m.created_at, 'finished_at', m.finished_at, 'reminders', (select jsonb_agg(to_jsonb(s) - 'plan_id' order by s.position)
        from vayad_private.message_steps s where s.plan_id = m.id),
      'sent_by_vayad', (select jsonb_build_object('approved_at', a.approved_at, 'reminders', to_jsonb(a.positions), 'wording', a.wording)
        from vayad_private.message_approvals a where a.plan_id = m.id))
    from vayad_private.message_plans m where m.owner_id = p_owner;
  when 'message_accounts' then return query  -- never the stored access
    select a.id, vayad_private.message_account_view(a) from vayad_private.message_accounts a where a.owner_id = p_owner;
  when 'message_agreements' then return query
    select g.id, to_jsonb(g) - array['owner_id', 'token_digest', 'start_digest', 'start_until']
    from vayad_private.message_agreements g where g.owner_id = p_owner;
  when 'message_sends' then return query
    select s.id, to_jsonb(s) - 'owner_id' from vayad_private.message_sends s where s.owner_id = p_owner;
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
        'message_plans', 'message_accounts', 'message_agreements', 'message_sends', 'ai_reports', 'terms_accepted']) section)
    || (select e.record from vayad_private.personal_extras(person, 'account') e);
end $$;

-- The daily job's one permitted call keeps its own list. This adds to it.
alter function vayad_private.clean_expired_records() rename to clean_older_records;
create function vayad_private.clean_expired_records() returns void
language sql volatile security definer set search_path = '' as $$
  select vayad_private.clean_older_records();
  delete from vayad_private.message_events where seen_at < clock_timestamp() - interval '30 days';
  delete from vayad_private.message_sends where status <> 'claimed' and claimed_at < clock_timestamp() - interval '180 days';
  delete from vayad_private.message_agreements where state = 'asked' and history = '[]'::jsonb and asked_at < clock_timestamp() - interval '90 days';
  update vayad_private.message_agreements set state = case when no_at is null then 'asked' else 'stopped' end, start_digest = null, start_until = null
    where state = 'waiting' and start_until <= clock_timestamp();
$$;

-- For the person who carries out a deletion: what else is connected at a service, as deletion_mailboxes does for mail.
-- One bot can be connected in two accounts, and then the other one still needs it.
create function vayad_private.deletion_message_accounts(p_request uuid)
returns table(id uuid, owner_id uuid, provider text, credential bytea, held_elsewhere boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.owner_id, a.provider, a.credential,
    exists (select from vayad_private.message_accounts o where o.provider = a.provider and o.address = a.address and o.owner_id <> a.owner_id)
  from vayad_private.message_accounts a join public.privacy_requests r on r.requester_id = a.owner_id
  where r.id = p_request and r.kind = 'account_deletion' and r.status = 'in_review'
  order by a.channel
$$;

do $$
declare
  fn regprocedure;
  name text;
begin
  for fn, name in select p.oid::regprocedure, p.proname::text from pg_catalog.pg_proc p
    where p.pronamespace = 'vayad_private'::regnamespace and p.proname in ('message_plan_client', 'message_facts', 'message_fingerprint', 'message_balance',
      'message_way', 'message_same_person', 'messages_since', 'message_approved', 'message_next', 'message_client_said_no', 'client_said_no', 'message_history', 'stop_message_client', 'start_message_agreement', 'message_yes', 'message_account_view', 'list_message_accounts',
      'begin_message_check', 'drop_message_account', 'save_message_account', 'forget_message_account', 'message_client_ways', 'read_message_client', 'ask_message_client',
      'read_message_sending', 'approve_message_sending', 'stop_message_sending', 'list_message_sending', 'close_message_plan', 'settle_message_send', 'take_message',
      'decide_message', 'release_message', 'finish_message', 'read_message_agreement', 'agree_messages', 'stop_messages', 'read_message_account',
      'hear_message', 'clean_expired_records', 'clean_older_records', 'deletion_message_accounts') loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    if name in ('list_message_accounts', 'begin_message_check', 'save_message_account', 'forget_message_account', 'read_message_client', 'ask_message_client',
        'read_message_sending', 'approve_message_sending', 'stop_message_sending', 'list_message_sending') then
      execute format('grant execute on function %s to vayad_draft_api', fn);
    elsif name in ('take_message', 'decide_message', 'release_message', 'finish_message', 'read_message_agreement', 'agree_messages', 'stop_messages',
        'read_message_account', 'hear_message') then
      execute format('grant execute on function %s to vayad_message_runner', fn);
    elsif name = 'deletion_message_accounts' then
      execute format('grant execute on function %s to vayad_privacy_reviewer', fn);
    end if;
  end loop;
end $$;
commit;
