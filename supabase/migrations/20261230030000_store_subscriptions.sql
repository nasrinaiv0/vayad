-- Production store bindings are separate from TestFlight / license tests. The
-- application worker can execute these functions only, never read account tables.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $$ begin
  if not exists (select from pg_roles where rolname = 'vayad_store_runner') then
    create role vayad_store_runner nologin noinherit;
  elsif exists (select from pg_roles r where r.rolname = 'vayad_store_runner'
    and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
      or r.rolinherit or exists (select from pg_auth_members m where m.member = r.oid))) then
    raise exception 'Unsafe subscription worker role';
  end if;
end $$;

-- Pre-existing grants with unknown provenance can never be displaced by a sale.
alter table vayad_private.subscription_entitlements
  add column store_managed boolean not null default false,
  add constraint one_subscription_source check (not (console_grant and store_managed));

create table vayad_private.store_accounts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  store text not null check (store in ('play','apple')),
  account_tag text not null check (
    (store = 'apple' and account_tag ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    or (store = 'play' and account_tag ~ '^[0-9a-f]{64}$')),
  primary key (owner_id, store),
  unique (store, account_tag)
);
create table vayad_private.store_receipts (
  owner_id uuid not null,
  store text not null,
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  sealed bytea not null check (octet_length(sealed) between 29 and 4124),
  plan text not null check (plan in ('monthly','annual')),
  state text not null check (state in ('ACTIVE','CANCELED','EXPIRED') or
    (store = 'apple' and state in ('REVOKED','BILLING_RETRY','GRACE_PERIOD','UPGRADED')) or
    (store = 'play' and state in ('ON_HOLD','PAUSED','IN_GRACE_PERIOD'))),
  starts_at timestamptz not null,
  valid_until timestamptz not null,
  active boolean not null,
  ack_pending boolean not null,
  revision bigint not null check (revision > 0),
  next_check timestamptz not null,
  failures integer not null default 0,
  primary key (store, fingerprint),
  foreign key (owner_id, store) references vayad_private.store_accounts on delete cascade,
  check (isfinite(starts_at) and isfinite(valid_until) and valid_until > starts_at),
  check (not active or state in ('ACTIVE','CANCELED','GRACE_PERIOD','IN_GRACE_PERIOD')),
  check (not ack_pending or (store = 'play' and active))
);
create index store_owner on vayad_private.store_receipts(owner_id, store);
create index store_due on vayad_private.store_receipts(store, next_check);
-- A linked Play purchase replaces its predecessor permanently. No old secret is needed.
create table vayad_private.store_retired (
  owner_id uuid not null,
  store text not null check (store = 'play'),
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  successor bytea not null check (octet_length(successor) = 32 and successor <> fingerprint),
  primary key (store, fingerprint),
  foreign key (owner_id, store) references vayad_private.store_accounts on delete cascade
);
create index store_retired_owner on vayad_private.store_retired(owner_id, store);
create table vayad_private.store_events (
  owner_id uuid not null,
  store text not null,
  notice bytea not null check (octet_length(notice) = 32),
  received_at timestamptz not null default statement_timestamp(),
  primary key (store, notice),
  foreign key (owner_id, store) references vayad_private.store_accounts on delete cascade
);
create index store_event_owner on vayad_private.store_events(owner_id, store);
create index store_event_expiry on vayad_private.store_events(received_at);

alter table vayad_private.store_accounts enable row level security;
alter table vayad_private.store_receipts enable row level security;
alter table vayad_private.store_retired enable row level security;
alter table vayad_private.store_events enable row level security;
revoke all on vayad_private.store_accounts, vayad_private.store_receipts,
  vayad_private.store_retired, vayad_private.store_events from public, anon, authenticated, vayad_store_runner;

-- Allocate the revision before a remote read. A slow response cannot overwrite
-- a later check. No transaction or row lock needs to span the network request.
create sequence vayad_private.store_revisions;
revoke all on sequence vayad_private.store_revisions from public, anon, authenticated, vayad_store_runner;
create function vayad_private.store_attempt() returns bigint
language sql volatile security definer set search_path = '' as $$
  select nextval('vayad_private.store_revisions'::regclass)
$$;

create function vayad_private.store_register(p_owner uuid, p_store text, p_account text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform from auth.users u where u.id = p_owner and u.deleted_at is null and not u.is_anonymous for update;
  if not found or vayad_private.deletion_scheduled(p_owner) or exists (
    select from vayad_private.subscription_entitlements e where e.owner_id = p_owner and not e.store_managed
      and (not e.console_grant or (e.revoked_at is null and e.valid_until > statement_timestamp()))
  ) then return false; end if;
  insert into vayad_private.store_accounts(owner_id, store, account_tag)
    values (p_owner,p_store,p_account) on conflict do nothing;
  return exists (select from vayad_private.store_accounts a
    where a.owner_id = p_owner and a.store = p_store and a.account_tag = p_account);
end $$;

-- Every apply uses a fresh server-to-server status, never notification fields.
create function vayad_private.store_apply(
  p_store text, p_account text, p_ref bytea, p_sealed bytea, p_plan text, p_state text,
  p_start timestamptz, p_end timestamptz, p_active boolean, p_ack boolean,
  p_previous bytea, p_revision bigint, p_event bytea
) returns text language plpgsql security definer set search_path = '' as $$
declare
  person uuid;
  prior vayad_private.store_receipts;
  winner vayad_private.store_receipts;
  lock_id bigint;
  observed timestamptz := statement_timestamp();
begin
  select a.owner_id into person from vayad_private.store_accounts a
    where a.store = p_store and a.account_tag = p_account;
  if not found then return 'unknown'; end if;
  -- Same lock order as the owner console and account removal.
  perform from auth.users u where u.id = person and u.deleted_at is null and not u.is_anonymous for update;
  if not found then return 'unknown'; end if;
  if p_start > observed or (p_active and p_end <= observed) or
      (p_previous is not null and (p_previous = p_ref or p_store <> 'play')) then
    raise exception 'Invalid purchase time or linkage' using errcode = '22023';
  end if;
  for lock_id in
    select distinct hashtextextended(p_store || encode(k,'hex'), 290031)
    from unnest(array[p_ref,p_previous]) k where k is not null order by 1
  loop
    perform pg_advisory_xact_lock(lock_id);
  end loop;
  if exists (select from vayad_private.store_retired t
             where t.store = p_store and t.fingerprint = p_ref) then return 'retired'; end if;
  select * into prior from vayad_private.store_receipts r
    where r.store = p_store and r.fingerprint = p_ref for update;
  if found and prior.owner_id <> person then return 'conflict'; end if;
  if prior.revision >= p_revision then return 'stale'; end if;
  if exists (select from vayad_private.subscription_entitlements e
      where e.owner_id = person and not e.store_managed
      and (not e.console_grant or (e.revoked_at is null and e.valid_until > observed))) then
    return 'conflict';
  end if;
  if p_previous is not null and (
    exists (select from vayad_private.store_retired t where t.store = p_store and t.fingerprint = p_previous
            and (t.owner_id <> person or t.successor <> p_ref)) or
    exists (select from vayad_private.store_receipts r where r.store = p_store and r.fingerprint = p_previous
            and r.owner_id <> person)
  ) then return 'conflict'; end if;
  if p_event is not null then
    insert into vayad_private.store_events(owner_id, store, notice)
      values (person, p_store, p_event) on conflict do nothing;
    if not found then return 'duplicate'; end if;
  end if;
  if p_previous is not null then
    insert into vayad_private.store_retired(owner_id,store,fingerprint,successor)
      values (person,p_store,p_previous,p_ref) on conflict do nothing;
    delete from vayad_private.store_receipts where store = p_store and fingerprint = p_previous;
  end if;
  insert into vayad_private.store_receipts(owner_id,store,fingerprint,sealed,plan,state,starts_at,
     valid_until,active,ack_pending,revision,next_check)
  values (person,p_store,p_ref,p_sealed,p_plan,p_state,p_start,p_end,p_active,p_ack,p_revision,
    case when p_ack then observed + interval '1 minute'
         when p_active then least(p_end, observed + interval '12 hours')
         else observed + interval '1 day' end)
  on conflict (store, fingerprint) do update set sealed = excluded.sealed, plan = excluded.plan,
    state = excluded.state, starts_at = excluded.starts_at, valid_until = excluded.valid_until,
    active = excluded.active, ack_pending = excluded.ack_pending, revision = excluded.revision,
    next_check = excluded.next_check, failures = 0;

  -- A refund on one store must not remove a still-valid grant on the other.
  select * into winner from vayad_private.store_receipts r
    where r.owner_id = person and r.active and r.starts_at <= observed and r.valid_until > observed
    order by r.valid_until desc, r.revision desc limit 1;
  if found then
    insert into vayad_private.subscription_entitlements as e
      (owner_id,plan,starts_at,valid_until,store_managed)
      values (person,winner.plan,winner.starts_at,winner.valid_until,true)
      on conflict (owner_id) do update set plan = excluded.plan, starts_at = excluded.starts_at,
        valid_until = excluded.valid_until, revoked_at = null, console_grant = false, store_managed = true
        where e.store_managed or (e.console_grant and (e.revoked_at is not null or e.valid_until <= observed));
    if not found then raise exception 'Subscription changed' using errcode = '40001'; end if;
  else
    update vayad_private.subscription_entitlements set revoked_at = observed
      where owner_id = person and store_managed and revoked_at is null;
  end if;
  return 'ok';
end $$;

-- Lease one due observation. An outage leaves a bounded backoff and never
-- extends an expired grant. Google no longer resolves tokens 60 days after expiry.
create function vayad_private.store_recheck(p_store text)
returns table(fingerprint bytea, sealed bytea) language plpgsql security definer set search_path = '' as $$
begin
  delete from vayad_private.store_events where ctid in (
    select e.ctid from vayad_private.store_events e
    where e.received_at < statement_timestamp() - interval '45 days'
    order by e.received_at limit 100 for update skip locked
  );
  return query with due as (
    select r.store, r.fingerprint from vayad_private.store_receipts r
    where r.store = p_store and r.next_check <= statement_timestamp()
      and r.valid_until > statement_timestamp() - interval '60 days'
    order by r.next_check, r.fingerprint limit 1 for update skip locked
  )
  update vayad_private.store_receipts r set
    failures = least(10, r.failures + 1),
    next_check = statement_timestamp() + interval '1 minute' * least(360, 2 ^ r.failures)
    from due where r.store = due.store and r.fingerprint = due.fingerprint
    returning r.fingerprint, r.sealed;
end $$;

grant usage on schema vayad_private to vayad_store_runner;
revoke all on function vayad_private.store_attempt(), vayad_private.store_register(uuid,text,text),
  vayad_private.store_apply(text,text,bytea,bytea,text,text,timestamptz,timestamptz,boolean,boolean,bytea,bigint,bytea),
  vayad_private.store_recheck(text) from public,anon,authenticated;
grant execute on function vayad_private.store_attempt(), vayad_private.store_register(uuid,text,text),
  vayad_private.store_apply(text,text,bytea,bytea,text,text,timestamptz,timestamptz,boolean,boolean,bytea,bigint,bytea),
  vayad_private.store_recheck(text) to vayad_store_runner;
-- The direct and paged account copies share this source. Return subscription facts only.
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
      'store_purchases', coalesce((select jsonb_agg(jsonb_build_object(
        'store', r.store, 'plan', r.plan, 'state', r.state, 'starts_at', r.starts_at, 'valid_until', r.valid_until)
        order by r.starts_at, r.store, r.fingerprint)
        from vayad_private.store_receipts r where r.owner_id = p_owner), '[]'::jsonb),
      'plan', (select jsonb_build_object('plan', e.plan, 'starts_at', e.starts_at, 'valid_until', e.valid_until, 'ended_at', e.revoked_at)
        from vayad_private.subscription_entitlements e where e.owner_id = p_owner));
  else raise exception 'Unknown personal records section' using errcode = '22023';
  end case;
end $$;
commit;
