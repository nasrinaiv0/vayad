-- Preserve unclassified and externally managed entitlements. Only new owner grants are editable.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
alter table vayad_private.subscription_entitlements add column console_grant boolean not null default false;

create table vayad_private.release_notices (
  platform text primary key check (platform in ('web','android','ios','ipados','macos')),
  kind text not null default 'off' check (kind in ('off','maintenance','info','update')),
  message text not null default '' check (length(message)<=240),
  version text check (version ~ '^[0-9]{1,5}([.][0-9]{1,5}){1,2}$'),
  revision integer not null default 0,
  changed timestamptz
);
alter table vayad_private.release_notices enable row level security;
revoke all on vayad_private.release_notices from public, anon, authenticated;
insert into vayad_private.release_notices(platform) values ('web'), ('android'), ('ios'), ('ipados'), ('macos');

create or replace function vayad_private.console_read(p_search text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  term text := lower(btrim(coalesce(p_search, '')));
begin
  perform vayad_private.require_console();
  if length(term) > 100 then
    raise exception 'Search is too long' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'releases', (select jsonb_agg(to_jsonb(r) order by r.platform) from vayad_private.release_notices r),
    'accounts', jsonb_build_object(
      'premium', (select count(*) from vayad_private.subscription_entitlements e join auth.users u on u.id=e.owner_id
        where u.deleted_at is null and not u.is_anonymous and e.revoked_at is null and e.starts_at<=statement_timestamp() and e.valid_until>statement_timestamp()),
      'expiring', (select count(*) from vayad_private.subscription_entitlements e join auth.users u on u.id=e.owner_id
        where u.deleted_at is null and not u.is_anonymous and e.revoked_at is null and e.starts_at<=statement_timestamp()
          and e.valid_until>statement_timestamp() and e.valid_until<=statement_timestamp()+interval '7 days'),
      'total', (select count(*) from auth.users u where u.deleted_at is null and not u.is_anonymous),
      'rows', coalesce((select jsonb_agg(to_jsonb(a) order by a.joined desc nulls last, a.id) from (
        select u.id, u.email, u.created_at as joined, u.last_sign_in_at as last_seen,
          e.plan, e.starts_at as started, e.revoked_at as ended,
          case when e.owner_id is null then 'none' when e.console_grant then 'owner' else 'external' end as source,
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
create or replace function vayad_private.console_set_access(p_account uuid, p_term text, p_seen timestamptz) returns timestamptz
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
  if has_record and not held.console_grant then
    raise exception 'Externally managed entitlement' using errcode = '23514';
  end if;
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
    insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until, console_grant)
      values (p_account, case p_term when 'month' then 'monthly' else 'annual' end, statement_timestamp(), new_end, true);
  end if;
  insert into vayad_private.console_history(actor_id, subject_id, action, detail)
    values ((select auth.uid()), p_account, 'access_given', to_char(new_end at time zone 'UTC', 'YYYY-MM-DD'));
  return new_end;
end $$;

create function vayad_private.console_publish(p_platform text, p_kind text, p_message text, p_version text, p_seen integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  if p_platform is null or p_platform not in ('web','android','ios','ipados','macos') or
     p_kind is null or p_kind not in ('off','maintenance','info','update') or p_message is null or
     (p_kind <> 'off' and (length(btrim(p_message)) not between 1 and 240 or p_message ~ '[[:cntrl:]]')) or
     (p_version is not null and p_version !~ '^[0-9]{1,5}([.][0-9]{1,5}){1,2}$') then
    raise exception 'Invalid release notice' using errcode = '22023';
  end if;
  update vayad_private.release_notices set kind=p_kind,
    version=case when p_kind <> 'off' then p_version end,
    message=case when p_kind='off' then '' else btrim(p_message) end,
    changed=statement_timestamp(), revision=revision+1
    where platform=p_platform and revision=p_seen;
  if not found then raise exception 'Notice changed' using errcode='40001'; end if;
  insert into vayad_private.console_history(actor_id,action,detail)
    values (auth.uid(),case when p_kind='off' then 'notice_removed' else 'notice_published' end,
      p_platform || ' · ' || coalesce(p_version,'all versions') || ' · ' || p_kind);
end $$;

create function vayad_private.release_notice(p_platform text, p_version text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kind',kind,'message',message,'revision',revision)
    from vayad_private.release_notices
    where (select vayad_private.active_workspace_session()) is true
      and platform=p_platform and kind<>'off' and (version is null or version=p_version)
$$;
create function public.release_notice(p_platform text, p_version text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select vayad_private.release_notice(p_platform,p_version)
$$;
create function public.console_publish(p_platform text,p_kind text,p_message text,p_version text,p_seen integer)
returns void language sql security invoker set search_path = '' as $$
  select vayad_private.console_publish(p_platform,p_kind,p_message,p_version,p_seen)
$$;
revoke all on function public.console_publish(text,text,text,text,integer), vayad_private.console_publish(text,text,text,text,integer),
  public.release_notice(text,text), vayad_private.release_notice(text,text) from public, anon, authenticated;
grant execute on function public.console_publish(text,text,text,text,integer), vayad_private.console_publish(text,text,text,text,integer),
  public.release_notice(text,text), vayad_private.release_notice(text,text) to authenticated;
commit;
