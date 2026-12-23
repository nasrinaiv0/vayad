-- The owner console: who may open it, what it may read, and the few changes it may make.
-- Every function checks the owner again, needs a two-factor session, and records each change.
-- It never returns invoices, drafts, clients or payment details. Creates no owner and no grant.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Only a database operator can add an owner. No function or browser role writes here.
create table vayad_private.console_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default statement_timestamp()
);

-- Backgrounds start off: each one is a paid request.
create table vayad_private.ai_switches (
  singleton boolean primary key default true check (singleton),
  designs boolean not null default true,
  help boolean not null default true,
  backgrounds boolean not null default false
);
insert into vayad_private.ai_switches default values;

-- Deleting an account removes the link to it and keeps the fact of the change.
create table vayad_private.console_history (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default clock_timestamp(),
  actor_id uuid references auth.users(id) on delete set null,
  subject_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('access_given','access_ended','ai_on','ai_off','ai_limit','request_moved')),
  detail text not null check (length(detail) <= 80)
);
create index console_history_actor on vayad_private.console_history(actor_id);
create index console_history_subject on vayad_private.console_history(subject_id);

alter table vayad_private.console_owners enable row level security;
alter table vayad_private.ai_switches enable row level security;
alter table vayad_private.console_history enable row level security;
revoke all on vayad_private.console_owners, vayad_private.ai_switches, vayad_private.console_history
  from public, anon, authenticated;

-- 'none' says nothing about why. 'verify' is only ever told to a signed-in owner.
create function vayad_private.console_access() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when (select vayad_private.active_workspace_session()) is not true
      or not exists (select from vayad_private.console_owners o where o.user_id = (select auth.uid())) then 'none'
    when (select auth.jwt() ->> 'aal') is distinct from 'aal2' then 'verify'
    else 'open'
  end
$$;

create function vayad_private.require_console() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if vayad_private.console_access() <> 'open' then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
end $$;

create function vayad_private.console_read(p_search text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  term text := lower(btrim(coalesce(p_search, '')));
begin
  perform vayad_private.require_console();
  if length(term) > 100 then
    raise exception 'Search is too long' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'accounts', jsonb_build_object(
      'total', (select count(*) from auth.users u where u.deleted_at is null and not u.is_anonymous),
      'rows', coalesce((select jsonb_agg(to_jsonb(a) order by a.joined desc nulls last, a.id) from (
        select u.id, u.email, u.created_at as joined, u.last_sign_in_at as last_seen,
          case when e.revoked_at is null then e.valid_until end as until,
          exists (select from vayad_private.console_owners o where o.user_id = u.id) as owner
        from auth.users u left join vayad_private.subscription_entitlements e on e.owner_id = u.id
        where u.deleted_at is null and not u.is_anonymous
          and (term = '' or strpos(lower(coalesce(u.email, '')), term) > 0)
        order by u.created_at desc nulls last, u.id limit 50) a), '[]'::jsonb)),
    'requests', coalesce((select jsonb_agg(to_jsonb(r) order by r.open desc, r.received) from (
      select p.id, p.kind, p.status, p.created_at as received, p.updated_at as changed, u.email,
        p.status in ('received','in_review') as open
      from public.privacy_requests p left join auth.users u on u.id = p.requester_id
      order by p.status in ('received','in_review') desc,
        case when p.status in ('received','in_review') then p.created_at end, p.updated_at desc limit 50) r), '[]'::jsonb),
    'ai', (select jsonb_build_object('designs', s.designs, 'help', s.help, 'backgrounds', s.backgrounds,
        'daily_limit', (select b.daily_attempt_limit from vayad_private.design_generation_budget b where b.singleton),
        'used', (select count(*) from vayad_private.design_generation_attempts t
          where t.reserved_at > statement_timestamp() - interval '24 hours'))
      from vayad_private.ai_switches s where s.singleton),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (
      select c.id, c.happened_at as at, c.action, c.detail, u.email
      from vayad_private.console_history c left join auth.users u on u.id = c.subject_id
      order by c.id desc limit 50) h), '[]'::jsonb));
end $$;

-- p_seen is the end date on the owner's screen, so a repeated or stale request changes nothing.
-- Store purchases must keep their own records before they write to this table.
create function vayad_private.console_set_access(p_account uuid, p_term text, p_seen timestamptz) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  held vayad_private.subscription_entitlements;
  has_record boolean;
  current_end timestamptz;
  new_end timestamptz;
begin
  perform vayad_private.require_console();
  if p_term is null or p_term not in ('month','year','end') then
    raise exception 'Unknown term' using errcode = '22023';
  end if;
  -- Serialize changes to one account, including its first record.
  perform from auth.users u where u.id = p_account and u.deleted_at is null and not u.is_anonymous for update;
  if not found then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  select * into held from vayad_private.subscription_entitlements e where e.owner_id = p_account for update;
  has_record := found;
  if held.revoked_at is null then
    current_end := held.valid_until;
  end if;
  if current_end is distinct from p_seen then
    raise exception 'Access changed since it was read' using errcode = '40001';
  end if;
  if p_term = 'end' then
    if current_end is null or current_end <= statement_timestamp() then
      raise exception 'No access to end' using errcode = '22023';
    end if;
    update vayad_private.subscription_entitlements set revoked_at = statement_timestamp() where owner_id = p_account;
    insert into vayad_private.console_history(actor_id, subject_id, action, detail)
      values ((select auth.uid()), p_account, 'access_ended', to_char(current_end at time zone 'UTC', 'YYYY-MM-DD'));
    return null;
  end if;
  new_end := greatest(statement_timestamp(), current_end)
    + case p_term when 'month' then interval '1 month' else interval '1 year' end;
  if new_end > statement_timestamp() + interval '3 years' then
    raise exception 'Access can run at most three years ahead' using errcode = '22023';
  end if;
  if has_record then
    update vayad_private.subscription_entitlements set
      plan = case p_term when 'month' then 'monthly' else 'annual' end,
      starts_at = case when current_end > statement_timestamp() then starts_at else statement_timestamp() end,
      valid_until = new_end, revoked_at = null
      where owner_id = p_account;
  else
    insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until)
      values (p_account, case p_term when 'month' then 'monthly' else 'annual' end, statement_timestamp(), new_end);
  end if;
  insert into vayad_private.console_history(actor_id, subject_id, action, detail)
    values ((select auth.uid()), p_account, 'access_given', to_char(new_end at time zone 'UTC', 'YYYY-MM-DD'));
  return new_end;
end $$;

create function vayad_private.console_set_ai(p_feature text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  if p_feature is null or p_feature not in ('designs','help','backgrounds') or p_on is null then
    raise exception 'Unknown AI feature' using errcode = '22023';
  end if;
  update vayad_private.ai_switches set
    designs = case p_feature when 'designs' then p_on else designs end,
    help = case p_feature when 'help' then p_on else help end,
    backgrounds = case p_feature when 'backgrounds' then p_on else backgrounds end
    where singleton;
  insert into vayad_private.console_history(actor_id, action, detail)
    values ((select auth.uid()), case when p_on then 'ai_on' else 'ai_off' end, p_feature);
end $$;

create function vayad_private.console_set_ai_limit(p_limit integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Choose a limit from 1 to 1000' using errcode = '22023';
  end if;
  update vayad_private.design_generation_budget set daily_attempt_limit = p_limit where singleton;
  insert into vayad_private.console_history(actor_id, action, detail)
    values ((select auth.uid()), 'ai_limit', p_limit::text);
end $$;

-- The table's own trigger still decides which steps are allowed.
create function vayad_private.console_move_request(p_request uuid, p_from text, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare requester uuid;
declare request_kind text;
begin
  perform vayad_private.require_console();
  if p_to is null or p_to not in ('in_review','completed','closed') or p_from is not distinct from p_to then
    raise exception 'Unknown step' using errcode = '22023';
  end if;
  update public.privacy_requests set status = p_to where id = p_request and status = p_from
    returning requester_id, kind into requester, request_kind;
  if not found then
    raise exception 'Request changed since it was read' using errcode = '40001';
  end if;
  insert into vayad_private.console_history(actor_id, subject_id, action, detail)
    values ((select auth.uid()), requester, 'request_moved', request_kind || ' ' || p_to);
end $$;

-- The design service reads the switches and checks them again when it reserves a paid call.
create function vayad_private.read_ai_switches() returns table (designs boolean, help boolean, backgrounds boolean)
language sql stable security definer set search_path = '' as $$
  select s.designs, s.help, s.backgrounds from vayad_private.ai_switches s where s.singleton
$$;

create function vayad_private.reserve_design_generation(p_subject uuid, p_feature text)
returns table (status text, attempt_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if (select case p_feature when 'designs' then s.designs when 'help' then s.help when 'backgrounds' then s.backgrounds end
      from vayad_private.ai_switches s where s.singleton) is not true then
    return query select 'disabled'::text, null::uuid;
    return;
  end if;
  return query select r.status, r.attempt_id from vayad_private.reserve_design_generation(p_subject) r;
end $$;

-- Thin public entry points for the Data API. All checks live in the private functions.
create function public.console_access() returns text
language sql stable security invoker set search_path = '' as $$ select vayad_private.console_access() $$;
create function public.console_read(p_search text default '') returns jsonb
language sql stable security invoker set search_path = '' as $$ select vayad_private.console_read(p_search) $$;
create function public.console_set_access(p_account uuid, p_term text, p_seen timestamptz) returns timestamptz
language sql security invoker set search_path = '' as $$ select vayad_private.console_set_access(p_account, p_term, p_seen) $$;
create function public.console_set_ai(p_feature text, p_on boolean) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.console_set_ai(p_feature, p_on) $$;
create function public.console_set_ai_limit(p_limit integer) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.console_set_ai_limit(p_limit) $$;
create function public.console_move_request(p_request uuid, p_from text, p_to text) returns void
language sql security invoker set search_path = '' as $$ select vayad_private.console_move_request(p_request, p_from, p_to) $$;

revoke all on function vayad_private.console_access(), vayad_private.require_console(), vayad_private.console_read(text),
  vayad_private.console_set_access(uuid,text,timestamptz), vayad_private.console_set_ai(text,boolean),
  vayad_private.console_set_ai_limit(integer), vayad_private.console_move_request(uuid,text,text),
  vayad_private.read_ai_switches(), vayad_private.reserve_design_generation(uuid,text),
  public.console_access(), public.console_read(text), public.console_set_access(uuid,text,timestamptz),
  public.console_set_ai(text,boolean), public.console_set_ai_limit(integer), public.console_move_request(uuid,text,text)
  from public, anon, authenticated;
grant execute on function vayad_private.console_access(), vayad_private.console_read(text),
  vayad_private.console_set_access(uuid,text,timestamptz), vayad_private.console_set_ai(text,boolean),
  vayad_private.console_set_ai_limit(integer), vayad_private.console_move_request(uuid,text,text),
  public.console_access(), public.console_read(text), public.console_set_access(uuid,text,timestamptz),
  public.console_set_ai(text,boolean), public.console_set_ai_limit(integer), public.console_move_request(uuid,text,text)
  to authenticated;
grant execute on function vayad_private.read_ai_switches(), vayad_private.reserve_design_generation(uuid,text)
  to vayad_design_api;

commit;
