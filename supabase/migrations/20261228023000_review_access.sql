-- A server-side switch for the isolated review invitation. The one-PDF guest path is separate.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table vayad_private.review_control (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  version integer not null default 0 check(version >= 0),
  paused_at timestamptz
);
alter table vayad_private.review_control enable row level security;
revoke all on vayad_private.review_control from public, anon, authenticated, vayad_draft_api;
-- Preserve the state of an existing grant during an upgrade. New installations start off.
insert into vayad_private.review_control(enabled)
select exists (select from vayad_private.guest_year_redemption where owner_id is not null);

create function vayad_private.review_enabled() returns boolean
language sql stable security definer set search_path = '' as $$
  select enabled from vayad_private.review_control where singleton
$$;

-- Serialize final redemption with toggles. The preflight before Auth is only an optimization.
alter function vayad_private.claim_guest_year(uuid,uuid,text,text) rename to redeem_review_year;
revoke all on function vayad_private.redeem_review_year(uuid,uuid,text,text) from public,anon,authenticated,vayad_draft_api;
create function vayad_private.claim_guest_year(p_actor uuid, p_session uuid, p_aal text, p_address text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
begin
  perform from vayad_private.review_control where singleton and enabled for share;
  if not found then return null; end if;
  return vayad_private.redeem_review_year(p_actor,p_session,p_aal,p_address);
end $$;

create function vayad_private.console_review_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  return (select jsonb_build_object('enabled', c.enabled, 'version', c.version, 'until', g.valid_until)
    from vayad_private.review_control c left join vayad_private.guest_year_redemption g using(singleton)
    where c.singleton);
end $$;

create or replace function public.console_read(p_search text default '') returns jsonb
language sql stable security invoker set search_path = '' as $$
  select vayad_private.console_read(p_search) || jsonb_build_object('review',vayad_private.console_review_state())
$$;

create function vayad_private.console_set_review_access(p_on boolean, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_control vayad_private.review_control;
  stamp timestamptz;
begin
  perform vayad_private.require_console();
  if p_on is null then raise exception 'Choose on or off' using errcode='22023'; end if;
  select * into current_control from vayad_private.review_control where singleton for update;
  if not found or current_control.version is distinct from p_version then
    raise exception 'Review access changed' using errcode='40001';
  end if;
  if p_on = current_control.enabled then return; end if;

  -- Resume only the entitlement paused by this switch. Never renew, replace a different
  -- subscription or undo an independent revocation. The calendar keeps running while off.
  if not p_on or current_control.paused_at is not null then
    update vayad_private.subscription_entitlements s set revoked_at =
      case when p_on then null else clock_timestamp() end
    from vayad_private.guest_year_redemption g
    where s.owner_id = g.owner_id and s.plan = 'annual' and s.starts_at = g.starts_at
      and s.valid_until = g.valid_until and s.valid_until > clock_timestamp()
      and s.revoked_at is not distinct from current_control.paused_at
    returning s.revoked_at into stamp;
  end if;
  update vayad_private.review_control set enabled=p_on, version=version+1, paused_at=stamp where singleton;
  insert into vayad_private.console_history(actor_id,action,detail)
    values (auth.uid(), case when p_on then 'review_on' else 'review_off' end, 'review');
end $$;

create function public.console_set_review_access(p_on boolean,p_version integer) returns void
language sql security invoker set search_path = '' as $$
  select vayad_private.console_set_review_access(p_on,p_version)
$$;
revoke all on function vayad_private.review_enabled(),vayad_private.claim_guest_year(uuid,uuid,text,text),
  vayad_private.console_review_state(),vayad_private.console_set_review_access(boolean,integer),
  public.console_set_review_access(boolean,integer) from public,anon,authenticated,vayad_draft_api;
grant execute on function vayad_private.review_enabled(),vayad_private.claim_guest_year(uuid,uuid,text,text) to vayad_draft_api;
grant execute on function vayad_private.console_review_state(),vayad_private.console_set_review_access(boolean,integer),
  public.console_set_review_access(boolean,integer) to authenticated;
commit;
