-- ISOLATED PROPOSAL ONLY. No hosted history change until CLI-generated
-- forward migration, backup restoration and independent review are complete.
begin;
do $$
begin
  begin
    create role vayad_draft_api nologin;
  exception when duplicate_object then
    if exists (
      select from pg_catalog.pg_roles r where r.rolname = 'vayad_draft_api'
        and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole
          or r.rolreplication or r.rolbypassrls
          or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))
    ) then
      raise exception 'Existing draft API role has unexpected privileges';
    end if;
  end;
end $$;
grant usage on schema vayad_private to vayad_draft_api;
grant execute on function vayad_private.draft_currency_minor_units(text) to vayad_draft_api;
alter table public.invoice_drafts add constraint invoice_drafts_id_owner_unique unique(id, owner_id);
create table public.invoice_draft_snapshots (
  draft_id uuid primary key,
  owner_id uuid not null,
  previous_draft_id uuid unique,
  snapshot jsonb not null,
  constraint complete_draft_id_owner_unique unique(draft_id, owner_id),
  constraint complete_draft_previous_owner_fk foreign key(previous_draft_id, owner_id)
    references public.invoice_draft_snapshots(draft_id, owner_id),
  constraint complete_draft_previous_matches check (
    previous_draft_id is distinct from draft_id
    and previous_draft_id::text is not distinct from snapshot #>> '{content,previous_draft_id}'
  ),
  constraint complete_draft_owner_fk foreign key(draft_id, owner_id)
    references public.invoice_drafts(id, owner_id) on delete cascade,
  constraint complete_draft_shape check ((
    jsonb_typeof(snapshot) = 'object'
    and snapshot->'version' = '1'::jsonb
    and jsonb_typeof(snapshot->'content') = 'object'
    and jsonb_typeof(snapshot #> '{content,invoice}') = 'object'
    and jsonb_typeof(snapshot #> '{content,invoice,items}') = 'array'
    and jsonb_typeof(snapshot->'totals') = 'object'
    and snapshot #> '{content,payment_terms_days}' in ('0','7','14','30','60')
    and octet_length(snapshot::text) <= 524288
  ) is true)
);
create index complete_drafts_owner on public.invoice_draft_snapshots(owner_id, draft_id);
alter table public.invoice_draft_snapshots enable row level security;
revoke all on public.invoice_draft_snapshots from public, anon, authenticated, vayad_draft_api;
grant select on public.invoice_draft_snapshots to authenticated;
create policy owner_reads_complete_drafts on public.invoice_draft_snapshots
  for select to authenticated using (
    owner_id = (select auth.uid()) and (select vayad_private.active_workspace_session())
  );

-- Keep only identifiers to reject stale save retries after privacy deletion.
create table vayad_private.deleted_draft_revisions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  draft_id uuid not null,
  primary key(owner_id, draft_id)
);
alter table vayad_private.deleted_draft_revisions enable row level security;
revoke all on vayad_private.deleted_draft_revisions from public, anon, authenticated, vayad_draft_api;

-- Actor/session/AAL come only from the trusted signed-JWT server verifier.
-- Recheck live session, account and MFA before each server-side operation.
create function vayad_private.require_draft_session(p_actor uuid, p_session uuid, p_aal text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_aal is null or p_aal not in ('aal1', 'aal2') or not exists (
    select from auth.sessions s join auth.users u on u.id = s.user_id
    where u.id = p_actor and s.id = p_session
      and (s.not_after is null or s.not_after > statement_timestamp())
      and (u.banned_until is null or u.banned_until <= statement_timestamp())
      and u.deleted_at is null and not u.is_anonymous
      and (p_aal = 'aal1' or s.aal::text = 'aal2')
      and (p_aal = 'aal2' or not exists (
        select from auth.mfa_factors m where m.user_id = u.id and m.status = 'verified'
      ))
  ) then
    raise exception 'Verified personal session required' using errcode = '42501';
  end if;
end $$;
revoke all on function vayad_private.require_draft_session(uuid, uuid, text)
  from public, anon, authenticated, vayad_draft_api;

-- The trusted Python adapter validates full content and calculates Decimal totals.
-- Derive the old storage projection; bind the new snapshot with the composite FK.
create function vayad_private.persist_complete_draft(
  p_actor uuid, p_session uuid, p_aal text, p_draft uuid, p_snapshot jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  projected jsonb;
  cur text;
  inserted_id uuid;
  previous jsonb;
  predecessor uuid;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  if exists (select from vayad_private.deleted_draft_revisions
             where owner_id = p_actor and draft_id = p_draft) then
    raise exception 'Draft identifier conflict' using errcode = '23505';
  end if;
  if p_draft is null or not coalesce(
    jsonb_typeof(p_snapshot) = 'object' and p_snapshot->'version' = '1'::jsonb
    and jsonb_typeof(p_snapshot #> '{content,invoice,items}') = 'array'
    and octet_length(p_snapshot::text) <= 524288, false
  ) then
    raise exception 'Invalid complete draft' using errcode = '22023';
  end if;
  cur := p_snapshot #>> '{content,invoice,currency}';
  predecessor := (p_snapshot #>> '{content,previous_draft_id}')::uuid;
  if predecessor is not null and not exists (
    select from public.invoice_draft_snapshots s where s.draft_id = predecessor and s.owner_id = p_actor
  ) then
    raise exception 'Previous complete draft not found' using errcode = '23503';
  end if;
  select jsonb_agg(jsonb_build_object('quantity', line->'quantity', 'unit_price', line->'unit_price')
                   order by ord)
    into projected
    from jsonb_array_elements(p_snapshot #> '{content,invoice,items}') with ordinality as i(line, ord);
  if not coalesce(vayad_private.valid_items(projected)
      and vayad_private.valid_draft_currency(cur, projected), false) then
    raise exception 'Invalid draft storage projection' using errcode = '22023';
  end if;
  insert into public.invoice_drafts(id, owner_id, currency, items)
    values (p_draft, p_actor, cur, projected)
    -- Both the primary and owner-binding unique constraints can arbitrate
    -- a concurrent insert. Handle either, then compare the exact owner/payload.
    on conflict do nothing returning id into inserted_id;
  if inserted_id is not null then
    insert into public.invoice_draft_snapshots(draft_id, owner_id, previous_draft_id, snapshot)
      values (p_draft, p_actor, predecessor, p_snapshot);
    return p_draft;
  end if;
  -- READ COMMITTED retry observes the committed winner; other owners and
  -- pre-existing partial records never replay as complete.
  select s.snapshot into previous from public.invoice_draft_snapshots s
    where s.draft_id = p_draft and s.owner_id = p_actor;
  if previous is distinct from p_snapshot or previous is null then
    raise exception 'Draft identifier conflict' using errcode = '23505';
  end if;
  return p_draft;
end $$;
revoke all on function vayad_private.persist_complete_draft(uuid, uuid, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function vayad_private.persist_complete_draft(uuid, uuid, text, uuid, jsonb)
  to vayad_draft_api;

create function vayad_private.read_complete_draft(
  p_actor uuid, p_session uuid, p_aal text, p_draft uuid
) returns table(snapshot jsonb, next_draft_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return query
    select s.snapshot, next.draft_id from public.invoice_drafts d
    left join public.invoice_draft_snapshots s on s.draft_id = d.id and s.owner_id = d.owner_id
    left join public.invoice_draft_snapshots next
      on next.previous_draft_id = d.id and next.owner_id = d.owner_id
    where d.id = p_draft and d.owner_id = p_actor;
end $$;
revoke all on function vayad_private.read_complete_draft(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function vayad_private.read_complete_draft(uuid, uuid, text, uuid)
  to vayad_draft_api;

create function vayad_private.delete_complete_draft(
  p_actor uuid, p_session uuid, p_aal text, p_draft uuid
) returns text language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  -- Use the same lock as saves so a stale revision cannot delete a newer edit.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  if exists (select from vayad_private.deleted_draft_revisions
             where owner_id = p_actor and draft_id = p_draft) then
    return 'deleted';
  end if;
  if not exists (select from public.invoice_draft_snapshots
                 where owner_id = p_actor and draft_id = p_draft) then
    return 'missing';
  end if;
  if exists (select from public.invoice_draft_snapshots
             where owner_id = p_actor and previous_draft_id = p_draft) then
    return 'stale';
  end if;

  with recursive revisions as (
    select draft_id, previous_draft_id from public.invoice_draft_snapshots
    where owner_id = p_actor and draft_id = p_draft
    union all
    select s.draft_id, s.previous_draft_id from public.invoice_draft_snapshots s
    join revisions r on s.draft_id = r.previous_draft_id where s.owner_id = p_actor
  ), deleted_ids as (
    insert into vayad_private.deleted_draft_revisions(owner_id, draft_id)
    select p_actor, draft_id from revisions returning draft_id
  )
  delete from public.invoice_drafts d using deleted_ids
    where d.owner_id = p_actor and d.id = deleted_ids.draft_id;
  return 'deleted';
end $$;
revoke all on function vayad_private.delete_complete_draft(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function vayad_private.delete_complete_draft(uuid, uuid, text, uuid)
  to vayad_draft_api;

-- Existing partial drafts remain accessible, along with their run history.
-- A partial source cannot stay enabled at cutover or be enabled later.
update public.recurring_draft_rules schedule set enabled = false
where schedule.enabled and not exists (
  select from public.invoice_draft_snapshots source
  where source.draft_id = schedule.source_draft_id and source.owner_id = schedule.owner_id
);

create function vayad_private.require_complete_recurring_source()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.enabled and not exists (
    select from public.invoice_draft_snapshots source
    where source.draft_id = new.source_draft_id and source.owner_id = new.owner_id
  ) then
    raise exception 'Recurring drafts require a complete saved draft' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function vayad_private.require_complete_recurring_source()
  from public, anon, authenticated;
create trigger require_complete_recurring_source
  before insert or update of enabled, source_draft_id, owner_id on public.recurring_draft_rules
  for each row execute function vayad_private.require_complete_recurring_source();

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
    where schedule.enabled and schedule.next_run_at <= run_time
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

-- Extend the version-one export with complete snapshot (null for legacy rows).
create or replace function public.export_personal_records() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  drafts jsonb;
  clients jsonb;
  rules jsonb;
  runs jsonb;
  requests jsonb;
  business_profile jsonb;
  records jsonb;
  draft_count integer;
  snapshot_bytes bigint;
begin
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;

  -- Check the costly portion before aggregating a caller's snapshots. A long
  -- revision history can meet the row limit while exceeding the byte budget.
  select count(*), coalesce(sum(octet_length(rows.snapshot::text)), 0)
    into draft_count, snapshot_bytes
  from (
    select s.snapshot from public.invoice_drafts d
    left join public.invoice_draft_snapshots s on s.draft_id = d.id and s.owner_id = d.owner_id
    where d.owner_id = (select auth.uid()) order by d.created_at, d.id limit 251
  ) rows;
  if draft_count > 250 or snapshot_bytes > 8388608 then
    raise exception 'Personal records exceed the direct download limit' using errcode = '54000';
  end if;

  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at, rows.id), '[]') into drafts from (
    select d.id, d.created_at, d.currency, d.items, s.snapshot from public.invoice_drafts d
    left join public.invoice_draft_snapshots s on s.draft_id = d.id and s.owner_id = d.owner_id
    where d.owner_id = (select auth.uid()) order by d.created_at, d.id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.id), '[]') into clients from (
    select id, name, email from public.workspace_clients
    where owner_id = (select auth.uid()) and workspace_id is null order by id limit 1001
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.id), '[]') into rules from (
    select id, source_draft_id, cadence, timezone, start_date, next_run_at, enabled, last_generated_at
    from public.recurring_draft_rules where owner_id = (select auth.uid()) order by id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.generated_at, rows.draft_id), '[]') into runs from (
    select draft_id, timezone, scheduled_at, generated_at from public.recurring_draft_runs
    where owner_id = (select auth.uid()) order by generated_at, draft_id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at, rows.id), '[]') into requests from (
    select id, kind, status, created_at, updated_at from public.privacy_requests
    where requester_id = (select auth.uid()) order by created_at, id limit 251
  ) rows;
  select to_jsonb(row) into business_profile from (
    select profile, updated_at from public.business_profiles where owner_id = (select auth.uid())
  ) row;

  if jsonb_array_length(clients) > 1000
     or jsonb_array_length(rules) > 250 or jsonb_array_length(runs) > 250 or jsonb_array_length(requests) > 250
  then
    raise exception 'Personal records exceed the direct download limit' using errcode = '54000';
  end if;
  records := jsonb_build_object('version', 1, 'exported_at', statement_timestamp(), 'drafts', drafts,
    'clients', clients, 'recurring_drafts', rules, 'recurring_runs', runs, 'privacy_requests', requests,
    'business_profile', business_profile);
  if octet_length(records::text) > 8388608 then
    raise exception 'Personal records exceed the direct download limit' using errcode = '54000';
  end if;
  return records;
end $$;

commit;
