-- Where a client can be reached, and plans that say when a reminder is ready to send on WhatsApp, Viber and other apps.
-- Nothing is sent from here. The person opens the other app, reads the message and presses send there.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.workspace_clients
  add column messenger text not null default '' check (messenger ~ '^([A-Za-z0-9.]{1,50})?$'),
  add column instagram text not null default '' check (instagram ~ '^([A-Za-z0-9._]{1,30})?$'),
  add column telegram text not null default '' check (telegram ~ '^([A-Za-z][A-Za-z0-9_]{3,31})?$'),
  add column channel text not null default '' check (channel in ('', 'email', 'whatsapp', 'messenger', 'instagram', 'viber', 'telegram', 'line', 'sms')),
  -- Shared workspaces keep the numbers they have. A personal client's number is stored so that every app can use it.
  add constraint workspace_clients_personal_phone check (workspace_id is not null or phone = '' or phone ~ '^\+[1-9][0-9]{6,14}$');
grant insert (phone, messenger, instagram, telegram, channel, opted_out), update (phone, messenger, instagram, telegram, channel, opted_out)
  on public.workspace_clients to authenticated;

create table vayad_private.message_plans (
  id uuid primary key,
  owner_id uuid not null,
  draft_id uuid not null,  -- the estimate's first revision, so later edits keep their plan
  time_zone text not null check (length(time_zone) between 1 and 64),
  status text not null default 'active' check (status in ('active', 'paused', 'finished')),
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  foreign key (draft_id, owner_id) references public.invoice_drafts(id, owner_id) on delete cascade,
  check ((status = 'finished') = (finished_at is not null))
);
create unique index message_plans_running on vayad_private.message_plans (owner_id, draft_id) where status <> 'finished';
create index message_plans_draft on vayad_private.message_plans (draft_id, owner_id);

create table vayad_private.message_steps (
  plan_id uuid not null references vayad_private.message_plans(id) on delete cascade,
  position smallint not null check (position between 1 and 12),
  send_on date not null,
  channel text not null check (channel in ('email', 'whatsapp', 'messenger', 'instagram', 'viber', 'telegram', 'line', 'sms')),
  words text not null check (length(words) between 1 and 500),
  status text not null default 'planned' check (status in ('planned', 'sent', 'skipped')),
  settled_at timestamptz,
  primary key (plan_id, position),
  unique (plan_id, send_on),
  check ((status = 'planned') = (settled_at is null))
);

alter table vayad_private.message_plans enable row level security;
alter table vayad_private.message_steps enable row level security;
revoke all on vayad_private.message_plans, vayad_private.message_steps from public, anon, authenticated, vayad_draft_api;

create function vayad_private.list_message_plans(p_actor uuid, p_session uuid, p_aal text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'estimate_id', m.draft_id, 'status', m.status, 'time_zone', m.time_zone,
      'number', e.draft_number, 'due_date', e.due_date, 'currency', e.currency,
      'balance', greatest(e.total - coalesce((select sum(p.amount) from vayad_private.recorded_payments p
        where p.draft_id = m.draft_id and p.owner_id = p_actor), 0), 0)::text,
      'archived', exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = p_actor),
      'client', c.found,
      'steps', (select jsonb_agg(jsonb_build_object('position', s.position, 'send_on', s.send_on, 'channel', s.channel, 'words', s.words,
        'status', s.status, 'settled_at', s.settled_at) order by s.position) from vayad_private.message_steps s where s.plan_id = m.id))
      order by m.status = 'finished', m.created_at desc, m.id), '[]'::jsonb)
    from vayad_private.message_plans m
    join vayad_private.client_estimates e on e.root_id = m.draft_id and e.owner_id = p_actor and e.latest
    -- The same match as the client page: the name wins over the email address.
    left join lateral (
      select jsonb_build_object('id', w.id, 'name', w.name, 'email', w.email, 'phone', w.phone, 'messenger', w.messenger,
        'instagram', w.instagram, 'telegram', w.telegram, 'channel', w.channel, 'opted_out', w.opted_out) as found
      from public.workspace_clients w
      where w.owner_id = p_actor and w.workspace_id is null and (vayad_private.client_key(w.name) = e.client_key
        or (e.client_email <> '' and lower(btrim(w.email)) = e.client_email))
      order by vayad_private.client_key(w.name) = e.client_key desc, w.id limit 1
    ) c on true
    where m.owner_id = p_actor and (m.finished_at is null or m.finished_at > clock_timestamp() - interval '90 days'));
end $$;

create function vayad_private.start_message_plan(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_estimate uuid, p_zone text, p_steps jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  estimate vayad_private.client_estimates;
  known vayad_private.message_plans;
  today date;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  -- The same lock as saving, paying and deleting an estimate: what is checked here is current.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  select e.* into estimate from vayad_private.client_estimates e
    where e.owner_id = p_actor and e.latest and e.root_id = (select o.root_id from vayad_private.client_estimates o where o.draft_id = p_estimate and o.owner_id = p_actor);
  if not found then
    return 'missing';
  end if;
  select m.* into known from vayad_private.message_plans m where m.id = p_id;
  if found then
    return case when known.owner_id = p_actor and known.draft_id = estimate.root_id then 'saved' else 'running' end;
  end if;
  if exists (select from vayad_private.message_plans m where m.owner_id = p_actor and m.draft_id = estimate.root_id and m.status <> 'finished') then
    return 'running';
  end if;
  if estimate.total <= coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = estimate.root_id and p.owner_id = p_actor), 0)
      or exists (select from public.invoice_draft_archive a where a.draft_id = estimate.draft_id and a.owner_id = p_actor) then
    return 'settled';
  end if;
  if (select count(*) from vayad_private.message_plans m where m.owner_id = p_actor and m.status <> 'finished') >= 200 then
    return 'full';
  end if;
  if not exists (select from pg_catalog.pg_timezone_names z where z.name = p_zone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  today := (clock_timestamp() at time zone p_zone)::date;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) not between 1 and 12 or exists (
      select from jsonb_to_recordset(p_steps) as s(send_on date) where s.send_on is null or s.send_on < today or s.send_on > today + 730) then
    raise exception 'Wrong reminder dates' using errcode = '22023';
  end if;
  insert into vayad_private.message_plans(id, owner_id, draft_id, time_zone) values (p_id, p_actor, estimate.root_id, p_zone);
  insert into vayad_private.message_steps(plan_id, position, send_on, channel, words)
    select p_id, row_number() over (order by s.send_on), s.send_on, s.channel, s.words
    from jsonb_to_recordset(p_steps) as s(send_on date, channel text, words text);
  return 'saved';
end $$;

create function vayad_private.change_message_plan(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if p_action = 'remove' then
    delete from vayad_private.message_plans where id = p_id and owner_id = p_actor;
    return true;
  elsif p_action not in ('pause', 'continue') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  update vayad_private.message_plans set status = case p_action when 'pause' then 'paused' else 'active' end
    where id = p_id and owner_id = p_actor and status <> 'finished';
  return found;
end $$;

-- The person says what they did with a message. Older ones that were never sent are closed with it.
create function vayad_private.settle_message(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_position int, p_channel text, p_sent boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform 1 from vayad_private.message_plans m where m.id = p_id and m.owner_id = p_actor for update;
  if not found then
    return false;
  end if;
  update vayad_private.message_steps s set channel = p_channel, status = case when p_sent then 'sent' else 'skipped' end, settled_at = clock_timestamp()
    where s.plan_id = p_id and s.position = p_position and s.status = 'planned';
  if not found then
    return exists (select from vayad_private.message_steps s where s.plan_id = p_id and s.position = p_position);
  end if;
  update vayad_private.message_steps s set status = 'skipped', settled_at = clock_timestamp()
    where s.plan_id = p_id and s.position < p_position and s.status = 'planned';
  update vayad_private.message_plans m set status = 'finished', finished_at = clock_timestamp()
    where m.id = p_id and m.status <> 'finished'
      and not exists (select from vayad_private.message_steps s where s.plan_id = p_id and s.status = 'planned');
  return true;
end $$;

revoke all on function vayad_private.list_message_plans(uuid, uuid, text), vayad_private.start_message_plan(uuid, uuid, text, uuid, uuid, text, jsonb),
  vayad_private.change_message_plan(uuid, uuid, text, uuid, text), vayad_private.settle_message(uuid, uuid, text, uuid, int, text, boolean)
  from public, anon, authenticated;
grant execute on function vayad_private.list_message_plans(uuid, uuid, text), vayad_private.start_message_plan(uuid, uuid, text, uuid, uuid, text, jsonb),
  vayad_private.change_message_plan(uuid, uuid, text, uuid, text), vayad_private.settle_message(uuid, uuid, text, uuid, int, text, boolean)
  to vayad_draft_api;
commit;
