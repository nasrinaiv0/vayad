-- One owner-approved, non-renewing year. No billing action and no control of the console.
-- Grant decisions stay on the server. No approved email is stored with the redemption.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table vayad_private.guest_year_redemption (
  singleton boolean primary key default true check (singleton),
  owner_id uuid references auth.users(id) on delete set null,
  starts_at timestamptz not null,
  valid_until timestamptz not null check (valid_until > starts_at)
);
alter table vayad_private.guest_year_redemption enable row level security;
revoke all on vayad_private.guest_year_redemption from public, anon, authenticated, vayad_draft_api;

-- p_address is the reserved test identity in the signed session, never the invitation email.
-- Also check auth.users here. A previously valid JWT can outlive an account or email change.
create function vayad_private.claim_guest_year(p_actor uuid, p_session uuid, p_aal text, p_address text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  started constant timestamptz := statement_timestamp();
  expires constant timestamptz := ((started at time zone 'UTC') + interval '1 year') at time zone 'UTC';
  prior vayad_private.guest_year_redemption;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform from auth.users u where u.id = p_actor and lower(u.email) = p_address
    and p_address ~ '^review-[0-9a-f]{32}@review[.]vayad[.]invalid$'
    and not exists (select from vayad_private.console_owners c where c.user_id = u.id)
    and u.email_confirmed_at is not null and not vayad_private.leaving(p_actor) for update;
  if not found then raise exception 'Verified owner required' using errcode = '42501'; end if;

  -- A retry can only read the original expiration of the same, still active benefit.
  select * into prior from vayad_private.guest_year_redemption where singleton for update;
  if found then
    if prior.owner_id = p_actor and started >= prior.starts_at and started < prior.valid_until and exists (
      select from vayad_private.subscription_entitlements s where s.owner_id = p_actor
        and s.plan = 'annual' and s.starts_at = prior.starts_at and s.valid_until = prior.valid_until and s.revoked_at is null
    ) then return prior.valid_until; end if;
    return null;
  end if;

  -- A competing insert rolls this entire block back. Never replace an active, future or revoked plan.
  insert into vayad_private.guest_year_redemption(owner_id,starts_at,valid_until) values(p_actor,started,expires);
  insert into vayad_private.subscription_entitlements as current_plan(owner_id,plan,starts_at,valid_until)
    values(p_actor,'annual',started,expires)
    on conflict(owner_id) do update set plan='annual', starts_at=excluded.starts_at, valid_until=excluded.valid_until
      where current_plan.valid_until <= started and current_plan.revoked_at is null;
  if not found then raise unique_violation; end if;
  return expires;
exception when unique_violation then
  return null;
end $$;
revoke all on function vayad_private.claim_guest_year(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function vayad_private.claim_guest_year(uuid,uuid,text,text) to vayad_draft_api;
commit;
