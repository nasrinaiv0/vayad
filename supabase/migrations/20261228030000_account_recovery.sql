-- Only a new, explicit request starts a 720-hour recovery period. A NULL delete_at
-- keeps every existing privacy case and the manual review procedure unchanged.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $$ begin
  if not exists (select from pg_roles where rolname = 'vayad_deletion_runner') then
    create role vayad_deletion_runner nologin noinherit;
  elsif exists (select from pg_roles r where r.rolname = 'vayad_deletion_runner'
    and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
      or exists (select from pg_auth_members m where m.member = r.oid))) then
    raise exception 'Unsafe account deletion worker role';
  end if;
end $$;

alter table vayad_private.privacy_cases
  add column delete_at timestamptz,
  add column lease uuid,
  -- Next attempt, or the expiry of the current lease.
  add column retry_at timestamptz;
create index privacy_cases_due_deletion on vayad_private.privacy_cases(coalesce(retry_at, delete_at), request_id)
  where delete_at is not null and hold_reason is null;

create table vayad_private.deletion_worker_state (
  singleton boolean primary key default true check (singleton),
  last_run_at timestamptz
);
alter table vayad_private.deletion_worker_state enable row level security;
revoke all on vayad_private.deletion_worker_state from public, anon, authenticated, vayad_deletion_runner;
insert into vayad_private.deletion_worker_state default values;

-- The same live account and MFA check for the Data API and the trusted API's
-- verified actor. Only recovery and the Apple disconnect can use it without
-- also checking that the workspace is open.
create function vayad_private.live_account_session(p_actor uuid, p_session uuid, p_aal text)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from auth.sessions s join auth.users u on u.id = s.user_id
    where u.id = p_actor and s.id = p_session and p_aal in ('aal1','aal2')
      and (s.not_after is null or s.not_after > clock_timestamp())
      and (u.banned_until is null or u.banned_until <= clock_timestamp())
      and u.deleted_at is null and not u.is_anonymous
      and (p_aal = 'aal1' or s.aal::text = 'aal2')
      and (p_aal = 'aal2' or not exists (
        select from auth.mfa_factors m where m.user_id = u.id and m.status = 'verified'
      ))
  )
$$;

create function vayad_private.live_account_session()
returns boolean language sql stable set search_path = '' as $$
  select auth.jwt()->>'role' = 'authenticated' and auth.jwt()->'is_anonymous' = 'false'::jsonb
    and vayad_private.live_account_session(auth.uid(),
      case when auth.jwt()->>'session_id' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
        then (auth.jwt()->>'session_id')::uuid end, auth.jwt()->>'aal')
$$;

create function vayad_private.deletion_scheduled(p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
    where r.requester_id = p_actor and r.kind = 'account_deletion' and r.status in ('received','in_review')
      and c.delete_at is not null
  )
$$;

-- Preserve the OID used by restrictive policies, including installations that
-- applied the settings-session-assurance proposal before this migration.
create or replace function vayad_private.active_workspace_session()
returns boolean language sql stable security definer set search_path = '' as $$
  select vayad_private.live_account_session() and not vayad_private.deletion_scheduled(auth.uid())
$$;
create or replace function vayad_private.require_draft_session(p_actor uuid, p_session uuid, p_aal text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not vayad_private.live_account_session(p_actor, p_session, p_aal)
     or vayad_private.deletion_scheduled(p_actor) then
    raise exception 'Verified personal session required' using errcode = '42501';
  end if;
end $$;

create function vayad_private.deleting_workspace_session()
returns boolean language sql stable security definer set search_path = '' as $$
  select vayad_private.live_account_session() and vayad_private.deletion_scheduled(auth.uid())
$$;
create or replace function public.verify_workspace_access(requested_workspace text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case
    when role_name is not null then jsonb_build_array(role_name, vayad_private.subscribed())
    when requested_workspace = 'personal' and vayad_private.deleting_workspace_session() then '["deleting",false]'::jsonb
  end from public.verify_workspace_identity(requested_workspace) as role_name
$$;

-- Personal sends and recurrence already consult leaving(). Business jobs must
-- not rely on an approval from someone whose workspace is suspended, either.
create or replace function vayad_private.collection_plan_active(p_approver uuid)
returns boolean language sql security invoker set search_path = '' as $$
  select not vayad_private.deletion_scheduled(p_approver) and exists (
    select from vayad_private.subscription_entitlements e
    where e.owner_id = p_approver and e.revoked_at is null
      and e.starts_at <= statement_timestamp() and e.valid_until > statement_timestamp()
    for share of e
  )
$$;

-- The schedule is private. Neither a PATCH, the console nor the manual
-- reviewer may cancel, advance or close it. The two authorized transitions
-- below remove the schedule while holding this same request lock.
create function vayad_private.guard_scheduled_deletion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from vayad_private.privacy_cases c where c.request_id = old.id and c.delete_at is not null) then
    raise exception 'A scheduled deletion requires recovery or the deletion job' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger guard_scheduled_deletion before update of status on public.privacy_requests
  for each row when (old.status is distinct from new.status) execute function vayad_private.guard_scheduled_deletion();

create function vayad_private.account_deletion_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  asked record;
  checked timestamptz;
begin
  if vayad_private.live_account_session() is not true then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;
  select r.id, r.created_at, c.delete_at into asked
    from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
    where r.requester_id = auth.uid() and r.kind = 'account_deletion' and r.status in ('received','in_review')
      and c.delete_at is not null;
  checked := clock_timestamp();
  return jsonb_build_object(
    'status', case when asked.id is null then 'active' when checked < asked.delete_at then 'pending' else 'processing' end,
    'request_id', asked.id,
    'delete_at', to_char(asked.delete_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'can_reactivate', asked.id is not null and checked < asked.delete_at and exists (
      select from auth.sessions s where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = auth.uid()
        and s.created_at > asked.created_at and s.created_at <= checked),
    'ready', exists (select from vayad_private.deletion_worker_state w where w.singleton
      and w.last_run_at > checked - interval '2 hours' and w.last_run_at <= checked));
end $$;

create function vayad_private.schedule_account_deletion() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  person constant uuid := auth.uid();
  current_status jsonb;
  started timestamptz;
  request uuid;
begin
  -- Concurrent taps on two devices share one request and one immutable clock.
  perform pg_advisory_xact_lock(hashtextextended(person::text, 720030));
  current_status := vayad_private.account_deletion_status();
  if current_status->>'status' <> 'active' then return current_status; end if;
  if vayad_private.leaving(person) then
    raise exception 'A manual deletion request is already open' using errcode = '23505';
  end if;
  if not (current_status->>'ready')::boolean then
    raise exception 'The deletion service is unavailable' using errcode = '55000';
  end if;
  started := clock_timestamp();
  insert into public.privacy_requests(requester_id, kind, created_at, updated_at)
    values (person, 'account_deletion', started, started) returning id into request;
  update vayad_private.privacy_cases set delete_at = started + interval '720 hours', notify_address = null
    where request_id = request;
  if not found then raise exception 'Missing privacy case' using errcode = '55000'; end if;
  return vayad_private.account_deletion_status();
end $$;

create function vayad_private.reactivate_account(p_request uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare current_status jsonb;
begin
  perform from public.privacy_requests r where r.id = p_request and r.requester_id = auth.uid()
    and r.kind = 'account_deletion' and r.status = 'received' for update;
  current_status := vayad_private.account_deletion_status();
  if (current_status->>'request_id')::uuid is distinct from p_request
     or not (current_status->>'can_reactivate')::boolean then return false; end if;
  update vayad_private.privacy_cases set delete_at = null
    where request_id = p_request and delete_at > clock_timestamp();
  if not found then return false; end if;
  update public.privacy_requests set status = 'cancelled' where id = p_request;
  return true;
end $$;

create function public.account_deletion_status() returns jsonb
language sql security invoker set search_path = '' as $$ select vayad_private.account_deletion_status() $$;
create function public.schedule_account_deletion() returns jsonb
language sql security invoker set search_path = '' as $$ select vayad_private.schedule_account_deletion() $$;
create function public.reactivate_account(p_request uuid) returns boolean
language sql security invoker set search_path = '' as $$ select vayad_private.reactivate_account(p_request) $$;

revoke all on function vayad_private.live_account_session(uuid,uuid,text), vayad_private.live_account_session(),
  vayad_private.deletion_scheduled(uuid), vayad_private.guard_scheduled_deletion(), vayad_private.deleting_workspace_session(),
  vayad_private.account_deletion_status(), vayad_private.schedule_account_deletion(), vayad_private.reactivate_account(uuid),
  public.account_deletion_status(), public.schedule_account_deletion(), public.reactivate_account(uuid)
  from public, anon, authenticated;
grant execute on function vayad_private.deleting_workspace_session(), vayad_private.account_deletion_status(),
  vayad_private.schedule_account_deletion(), vayad_private.reactivate_account(uuid),
  public.account_deletion_status(), public.schedule_account_deletion(), public.reactivate_account(uuid) to authenticated;

-- Accept Apple authorization up to the deadline, even though invoices are paused.
create or replace function vayad_private.store_apple_deletion_grant(
  p_actor uuid, p_session uuid, p_aal text, p_request uuid, p_subject text, p_envelope bytea
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform from public.privacy_requests r where r.id = p_request and r.requester_id = p_actor
    and r.kind = 'account_deletion' and r.status in ('received','in_review') for update;
  if not vayad_private.live_account_session(p_actor, p_session, p_aal) then
    raise exception 'Verified personal session required' using errcode = '42501';
  end if;
  if not found or not exists (select from vayad_private.privacy_cases c where c.request_id = p_request
      and (c.delete_at is null or c.delete_at > clock_timestamp()))
    or not exists (select from auth.identities i where i.user_id = p_actor and i.provider = 'apple' and i.provider_id = p_subject)
  then return false; end if;
  insert into vayad_private.apple_deletion_grants(request_id, envelope) values (p_request, p_envelope)
    on conflict (request_id) do update set envelope = excluded.envelope, created_at = clock_timestamp();
  return true;
end $$;

create or replace function vayad_private.forget_apple_deletion_grant(p_request uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from vayad_private.apple_deletion_grants g using vayad_private.privacy_cases c
    where g.request_id = p_request and c.request_id = g.request_id and c.delete_at is null;
  return found;
end $$;

-- Use one set of provider queries for the reviewer's manual requests and the
-- job's due leases. Neither caller can look up credentials by account ID.
create function vayad_private.account_mailboxes(p_owner uuid)
returns table(id uuid, owner_id uuid, provider text, address text, credential bytea, held_elsewhere boolean)
language sql stable set search_path = '' as $$
  select m.id, m.owner_id, m.provider, m.address, m.credential,
    exists (select from vayad_private.personal_mailboxes o where o.provider = 'gmail' and o.address = m.address and o.owner_id <> m.owner_id)
      or exists (select from public.email_connections c where c.provider = 'gmail' and lower(c.sender) = m.address and c.status = 'connected')
  from vayad_private.personal_mailboxes m where m.owner_id = p_owner order by m.address
$$;
create function vayad_private.account_message_accounts(p_owner uuid)
returns table(id uuid, owner_id uuid, provider text, credential bytea, held_elsewhere boolean)
language sql stable set search_path = '' as $$
  select a.id, a.owner_id, a.provider, a.credential,
    exists (select from vayad_private.message_accounts o where o.provider = a.provider and o.address = a.address and o.owner_id <> a.owner_id)
  from vayad_private.message_accounts a where a.owner_id = p_owner order by a.channel
$$;

create or replace function vayad_private.deletion_mailboxes(p_request uuid)
returns table(id uuid, owner_id uuid, provider text, address text, credential bytea, held_elsewhere boolean)
language sql stable security definer set search_path = '' as $$
  select * from vayad_private.account_mailboxes((select r.requester_id from public.privacy_requests r
    where r.id = p_request and r.kind = 'account_deletion' and r.status = 'in_review'))
$$;
create or replace function vayad_private.deletion_message_accounts(p_request uuid)
returns table(id uuid, owner_id uuid, provider text, credential bytea, held_elsewhere boolean)
language sql stable security definer set search_path = '' as $$
  select * from vayad_private.account_message_accounts((select r.requester_id from public.privacy_requests r
    where r.id = p_request and r.kind = 'account_deletion' and r.status = 'in_review'))
$$;

-- All deletion paths lock the same workspaces in ID order before evaluating
-- sole ownership. If two owners leave together the second sees the first go.
-- Lock the membership rows as well so a concurrent demotion cannot slip in.
create function vayad_private.lock_deletion_scope(p_request uuid) returns void
language plpgsql set search_path = '' as $$
declare person uuid;
begin
  select r.requester_id into person from public.privacy_requests r
    where r.id = p_request and r.kind = 'account_deletion' for update;
  if person is null then return; end if;
  perform from auth.users u where u.id = person for update;
  perform from public.privacy_requests r where r.requester_id = person and r.status in ('received','in_review')
    order by r.id for update;
  perform from public.workspaces w join public.workspace_members m on m.workspace_id = w.id
    where m.user_id = person order by w.id for update of w;
  perform from public.workspace_members m where m.workspace_id in (
    select mine.workspace_id from public.workspace_members mine where mine.user_id = person
  ) order by m.workspace_id, m.user_id for update;
end $$;

alter function vayad_private.erase_account(uuid, boolean) rename to erase_locked_account;
revoke all on function vayad_private.erase_locked_account(uuid,boolean) from public, anon, authenticated, vayad_privacy_reviewer;
create function vayad_private.erase_account(p_request uuid, p_keep_business_records boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.lock_deletion_scope(p_request);
  return vayad_private.erase_locked_account(p_request,p_keep_business_records);
end $$;
revoke all on function vayad_private.erase_account(uuid,boolean) from public, anon, authenticated;
grant execute on function vayad_private.erase_account(uuid,boolean) to vayad_privacy_reviewer;

-- The automatic path stays 'received' until its final transaction. The manual
-- review requirement is the only stop replaced by the timer. No override for
-- accounting records, files, backup copies, unknown links or any current hold.
create function vayad_private.deletion_clear(p_request uuid, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (
    select from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
    where r.requester_id = p_actor and r.status in ('received','in_review') and c.hold_reason is not null
  ) and ((vayad_private.deletion_report(p_request)->'stops') - 'not_in_review') = '{}'::jsonb
$$;

create function vayad_private.claim_due_deletion() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  candidate record;
  ticket uuid;
begin
  -- Another polling transaction may already be updating the heartbeat.
  update vayad_private.deletion_worker_state set last_run_at = clock_timestamp()
    where singleton = (select w.singleton from vayad_private.deletion_worker_state w for update skip locked);
  -- Select one row at a time. A cursor can prefetch and lock the next
  -- worker's eligible requests before the first iteration even runs.
  for attempt in 1..25 loop
    select r.id, r.requester_id into candidate
    from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
    where r.kind = 'account_deletion' and r.status = 'received' and r.requester_id is not null
      and c.delete_at is not null and c.delete_at <= statement_timestamp() and c.hold_reason is null
      and coalesce(c.retry_at, c.delete_at) <= statement_timestamp()
    order by coalesce(c.retry_at, c.delete_at), c.request_id
    limit 1 for update of r,c skip locked;
    if not found then return null; end if;
    if vayad_private.deletion_clear(candidate.id, candidate.requester_id) is not true then
      update vayad_private.privacy_cases set lease = null, retry_at = clock_timestamp() + interval '1 hour'
        where request_id = candidate.id;
      continue;
    end if;
    ticket := gen_random_uuid();
    update vayad_private.privacy_cases set lease = ticket, retry_at = clock_timestamp() + interval '5 minutes'
      where request_id = candidate.id;
    return jsonb_build_object('request_id', candidate.id, 'lease', ticket);
  end loop;
  return null;
end $$;

-- Never treat a lost lease as "this person has no provider to disconnect".
create function vayad_private.deletion_lease_owner(p_request uuid, p_lease uuid) returns uuid
language plpgsql set search_path = '' as $$
declare person uuid;
begin
  select r.requester_id into person from public.privacy_requests r
    join vayad_private.privacy_cases c on c.request_id = r.id
    where r.id = p_request and r.kind = 'account_deletion' and r.status = 'received'
      and c.lease = p_lease and c.hold_reason is null for update of r,c;
  if person is null or vayad_private.deletion_clear(p_request, person) is not true
    or not exists (select from vayad_private.privacy_cases c where c.request_id = p_request
      and c.delete_at <= clock_timestamp() and c.retry_at > clock_timestamp()) then
    raise exception 'Deletion lease unavailable' using errcode = '55000';
  end if;
  return person;
end $$;

create function vayad_private.due_apple_grant(p_request uuid, p_lease uuid) returns bytea
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.deletion_lease_owner(p_request, p_lease);
  return (select g.envelope from vayad_private.apple_deletion_grants g where g.request_id = p_request);
end $$;

create function vayad_private.due_mailboxes(p_request uuid, p_lease uuid)
returns table(id uuid, owner_id uuid, provider text, address text, credential bytea, held_elsewhere boolean)
language plpgsql security definer set search_path = '' as $$
begin
  return query select * from vayad_private.account_mailboxes(vayad_private.deletion_lease_owner(p_request,p_lease));
end $$;

create function vayad_private.due_message_accounts(p_request uuid, p_lease uuid)
returns table(id uuid, owner_id uuid, provider text, credential bytea, held_elsewhere boolean)
language plpgsql security definer set search_path = '' as $$
begin
  return query select * from vayad_private.account_message_accounts(vayad_private.deletion_lease_owner(p_request,p_lease));
end $$;

create function vayad_private.fail_due_deletion(p_request uuid, p_lease uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update vayad_private.privacy_cases set lease = null, retry_at = clock_timestamp() + interval '15 minutes'
    where request_id = p_request and lease = p_lease and delete_at <= clock_timestamp() and retry_at > clock_timestamp();
  return found;
end $$;

create function vayad_private.finish_due_deletion(p_request uuid, p_lease uuid, p_apple bytea) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from vayad_private.privacy_cases c where c.request_id = p_request and c.lease = p_lease
    and c.delete_at <= clock_timestamp() and c.retry_at > clock_timestamp()) then return false; end if;
  perform vayad_private.lock_deletion_scope(p_request);
  perform vayad_private.deletion_lease_owner(p_request,p_lease);
  if p_apple is distinct from (select g.envelope from vayad_private.apple_deletion_grants g
    where g.request_id = p_request for update) then return false; end if;

  -- The schedule, Apple grant and notification address disappear together
  -- with the account. A failed erase rolls all of these changes back.
  update vayad_private.privacy_cases set delete_at = null, lease = null, retry_at = null
    where request_id = p_request and lease = p_lease and retry_at > clock_timestamp();
  if not found then return false; end if;
  update public.privacy_requests set status = 'in_review' where id = p_request;
  perform vayad_private.forget_apple_deletion_grant(p_request);
  perform vayad_private.erase_locked_account(p_request, false);
  update vayad_private.privacy_cases set notify_address = null where request_id = p_request;
  return true;
exception when object_not_in_prerequisite_state then return false;
end $$;

revoke all on function vayad_private.account_mailboxes(uuid), vayad_private.account_message_accounts(uuid),
  vayad_private.lock_deletion_scope(uuid), vayad_private.deletion_clear(uuid,uuid),
  vayad_private.deletion_lease_owner(uuid,uuid), vayad_private.claim_due_deletion(),
  vayad_private.due_apple_grant(uuid,uuid), vayad_private.due_mailboxes(uuid,uuid),
  vayad_private.due_message_accounts(uuid,uuid), vayad_private.fail_due_deletion(uuid,uuid),
  vayad_private.finish_due_deletion(uuid,uuid,bytea)
  from public, anon, authenticated, vayad_deletion_runner;
-- A schema grant otherwise picks up these five original PUBLIC grants.
-- Triggers have no direct callers. Keep the invoice check for its writers.
revoke execute on function vayad_private.protect_issued(), vayad_private.refuse_delete(),
  vayad_private.protect_rule_version(), vayad_private.refuse_ledger_change(), vayad_private.valid_items(jsonb)
  from public;
grant execute on function vayad_private.valid_items(jsonb) to authenticated;
grant usage on schema vayad_private to vayad_deletion_runner;
grant execute on function vayad_private.claim_due_deletion(), vayad_private.due_apple_grant(uuid,uuid),
  vayad_private.due_mailboxes(uuid,uuid), vayad_private.due_message_accounts(uuid,uuid),
  vayad_private.fail_due_deletion(uuid,uuid), vayad_private.finish_due_deletion(uuid,uuid,bytea)
  to vayad_deletion_runner;

commit;
