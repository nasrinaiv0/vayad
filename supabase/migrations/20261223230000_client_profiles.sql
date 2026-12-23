-- A client's page: their estimates, the payments the person recorded, and their default design.
-- Money here is only what the account's owner typed in. It never comes from a payment provider.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create function vayad_private.client_key(p_name text) returns text
language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')))
$$;

-- A small copy of what the page lists, so opening it never reads the stored logos and pictures.
create table vayad_private.client_estimates (
  draft_id uuid primary key,
  owner_id uuid not null,
  root_id uuid not null,
  latest boolean not null default true,
  client_key text not null,
  client_email text not null,
  draft_number text,
  issue_date date not null,
  due_date date not null,
  currency text not null,
  total numeric not null,
  saved_at timestamptz not null,
  foreign key (draft_id, owner_id) references public.invoice_draft_snapshots(draft_id, owner_id) on delete cascade
);
create index client_estimates_name on vayad_private.client_estimates (owner_id, client_key) where latest;
create index client_estimates_email on vayad_private.client_estimates (owner_id, client_email) where latest and client_email <> '';
create index client_estimates_root on vayad_private.client_estimates (root_id);

create table vayad_private.recorded_payments (
  id uuid primary key,
  owner_id uuid not null,
  draft_id uuid not null,  -- the estimate's first revision, so later edits keep their payments
  amount numeric(24, 4) not null check (amount > 0),
  paid_on date not null,
  recorded_at timestamptz not null default clock_timestamp(),
  foreign key (draft_id, owner_id) references public.invoice_drafts(id, owner_id) on delete cascade
);
create index recorded_payments_draft on vayad_private.recorded_payments (draft_id, owner_id);
create index recorded_payments_owner on vayad_private.recorded_payments (owner_id, id);

create table vayad_private.client_designs (
  client_id uuid primary key references public.workspace_clients(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  design jsonb not null check (jsonb_typeof(design) = 'object' and octet_length(design::text) <= 262144),
  updated_at timestamptz not null default clock_timestamp()
);
create index client_designs_owner on vayad_private.client_designs (owner_id);

alter table vayad_private.client_estimates enable row level security;
alter table vayad_private.recorded_payments enable row level security;
alter table vayad_private.client_designs enable row level security;
revoke all on vayad_private.client_estimates, vayad_private.recorded_payments, vayad_private.client_designs
  from public, anon, authenticated, vayad_draft_api;

create function vayad_private.list_client_estimate(s public.invoice_draft_snapshots) returns void
language plpgsql set search_path = '' as $$
declare
  first_id uuid := s.draft_id;
begin
  if s.snapshot #>> '{totals,total}' is null or s.snapshot #>> '{content,invoice,due_date}' is null
      or s.snapshot #>> '{content,invoice,issue_date}' is null then
    return;
  end if;
  if s.previous_draft_id is not null then
    update vayad_private.client_estimates set latest = false
      where draft_id = s.previous_draft_id and owner_id = s.owner_id returning root_id into first_id;
    first_id := coalesce(first_id, s.draft_id);
  end if;
  insert into vayad_private.client_estimates(draft_id, owner_id, root_id, client_key, client_email, draft_number,
      issue_date, due_date, currency, total, saved_at)
    select s.draft_id, s.owner_id, first_id, vayad_private.client_key(s.snapshot #>> '{content,client_name}'),
      lower(btrim(coalesce(s.snapshot #>> '{content,customer,email}', ''))), nullif(btrim(s.snapshot #>> '{content,draft_number}'), ''),
      (s.snapshot #>> '{content,invoice,issue_date}')::date, (s.snapshot #>> '{content,invoice,due_date}')::date,
      d.currency, (s.snapshot #>> '{totals,total}')::numeric, d.created_at
    from public.invoice_drafts d where d.id = s.draft_id
    on conflict (draft_id) do nothing;
end $$;

create function vayad_private.list_saved_estimate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.list_client_estimate(new);
  return null;
end $$;
create trigger list_saved_estimate after insert on public.invoice_draft_snapshots
  for each row execute function vayad_private.list_saved_estimate();

-- Estimates saved before this change, each after the revision it follows.
do $$
declare
  s public.invoice_draft_snapshots;
begin
  for s in
    with recursive chain as (
      select draft_id, 0 as step from public.invoice_draft_snapshots where previous_draft_id is null
      union all
      select next.draft_id, chain.step + 1 from chain join public.invoice_draft_snapshots next on next.previous_draft_id = chain.draft_id
    )
    select saved.* from chain join public.invoice_draft_snapshots saved using (draft_id) order by chain.step
  loop
    perform vayad_private.list_client_estimate(s);
  end loop;
end $$;

create function vayad_private.read_client_profile(p_actor uuid, p_session uuid, p_aal text, p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  person public.workspace_clients;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  select * into person from public.workspace_clients c
    where c.id = p_client and c.owner_id = p_actor and c.workspace_id is null;
  if person.id is null then
    return null;
  end if;
  return (with mine as (
      select e.*, coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = e.root_id and p.owner_id = p_actor), 0) as paid
      from vayad_private.client_estimates e
      where e.owner_id = p_actor and e.latest and (e.client_key = vayad_private.client_key(person.name)
        or (e.client_email <> '' and e.client_email = lower(btrim(person.email))))
    )
    select jsonb_build_object(
      'client', jsonb_build_object('id', person.id, 'name', person.name, 'email', person.email),
      'design', (select d.design from vayad_private.client_designs d where d.client_id = person.id),
      'estimates', coalesce((select jsonb_agg(jsonb_build_object('id', m.draft_id, 'root_id', m.root_id, 'number', m.draft_number,
          'issue_date', m.issue_date, 'due_date', m.due_date, 'currency', m.currency, 'total', m.total::text, 'paid', m.paid::text,
          'saved_at', m.saved_at, 'revisions', (select count(*) from vayad_private.client_estimates r where r.root_id = m.root_id),
          'archived', exists (select from public.invoice_draft_archive a where a.draft_id = m.draft_id and a.owner_id = p_actor))
          order by m.saved_at desc, m.draft_id) from mine m), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'root_id', p.draft_id, 'amount', p.amount::text,
          'paid_on', p.paid_on, 'recorded_at', p.recorded_at) order by p.recorded_at desc, p.id)
          from vayad_private.recorded_payments p where p.owner_id = p_actor and p.draft_id in (select m.root_id from mine m)), '[]'::jsonb),
      'reminders', coalesce((select jsonb_agg(jsonb_build_object('label', f.label, 'sent_at', st.settled_at) order by st.settled_at desc)
          from vayad_private.follow_ups f join vayad_private.follow_up_steps st on st.follow_up_id = f.id
          where f.owner_id = p_actor and person.email <> '' and lower(f.client_address) = lower(btrim(person.email))
            and st.status = 'sent' and st.settled_at is not null), '[]'::jsonb)));
end $$;

create function vayad_private.save_client_design(p_actor uuid, p_session uuid, p_aal text, p_client uuid, p_design jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform 1 from public.workspace_clients c where c.id = p_client and c.owner_id = p_actor and c.workspace_id is null for key share;
  if not found then
    return false;
  end if;
  insert into vayad_private.client_designs(client_id, owner_id, design) values (p_client, p_actor, p_design)
    on conflict (client_id) do update set design = excluded.design, updated_at = clock_timestamp();
  return true;
end $$;

-- Saving an estimate keeps its design for that client. A name that is not in the directory yet is added to it.
create function vayad_private.save_named_client_design(p_actor uuid, p_session uuid, p_aal text, p_new uuid, p_name text, p_email text, p_design jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  wanted constant text := vayad_private.client_key(p_name);
  address constant text := lower(btrim(coalesce(p_email, '')));
  found_id uuid;
  shown text;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if wanted = '' then
    raise exception 'A client name is required' using errcode = '22023';
  end if;
  -- One at a time for each person, so two saves cannot add the same client twice.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670125));
  select c.id, c.name into found_id, shown from public.workspace_clients c
    where c.owner_id = p_actor and c.workspace_id is null and (vayad_private.client_key(c.name) = wanted or (address <> '' and lower(btrim(c.email)) = address))
    order by vayad_private.client_key(c.name) = wanted desc, address <> '' and lower(btrim(c.email)) = address desc, c.id limit 1;
  if found_id is null then
    insert into public.workspace_clients(id, owner_id, name, email) values (p_new, p_actor, btrim(p_name), btrim(coalesce(p_email, '')))
      returning id, name into found_id, shown;
    perform vayad_private.save_client_design(p_actor, p_session, p_aal, found_id, p_design);
    return jsonb_build_object('id', found_id, 'name', shown, 'created', true);
  end if;
  perform vayad_private.save_client_design(p_actor, p_session, p_aal, found_id, p_design);
  return jsonb_build_object('id', found_id, 'name', shown, 'created', false);
end $$;

create function vayad_private.record_payment(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_draft uuid, p_amount numeric, p_paid_on date)
returns text language plpgsql security definer set search_path = '' as $$
declare
  estimate vayad_private.client_estimates;
  known vayad_private.recorded_payments;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  -- The same lock as saving and deleting an estimate: the balance checked here is the current one.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  select * into estimate from vayad_private.client_estimates e where e.draft_id = p_draft and e.owner_id = p_actor;
  if estimate.draft_id is null then
    return 'missing';
  end if;
  select * into known from vayad_private.recorded_payments p where p.id = p_id;
  if known.id is not null then
    return case when known.owner_id = p_actor and known.draft_id = estimate.root_id and known.amount = p_amount and known.paid_on = p_paid_on
      then 'saved' else 'conflict' end;
  end if;
  if not estimate.latest then
    return 'stale';
  end if;
  if p_amount > estimate.total - coalesce((select sum(p.amount) from vayad_private.recorded_payments p
      where p.draft_id = estimate.root_id and p.owner_id = p_actor), 0) then
    return 'too_much';
  end if;
  insert into vayad_private.recorded_payments(id, owner_id, draft_id, amount, paid_on)
    values (p_id, p_actor, estimate.root_id, p_amount, p_paid_on);
  return 'saved';
end $$;

create function vayad_private.remove_payment(p_actor uuid, p_session uuid, p_aal text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  delete from vayad_private.recorded_payments where id = p_id and owner_id = p_actor;
  return found;
end $$;

-- The person's own download gains both kinds of record. A background picture is named, not copied.
create function vayad_private.export_client_records() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(vayad_private.active_workspace_session(), false) then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'recorded_payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'draft_id', p.draft_id, 'amount', p.amount::text,
        'currency', d.currency, 'paid_on', p.paid_on, 'recorded_at', p.recorded_at) order by p.recorded_at, p.id)
      from vayad_private.recorded_payments p join public.invoice_drafts d on d.id = p.draft_id where p.owner_id = (select auth.uid())), '[]'::jsonb),
    'client_designs', coalesce((select jsonb_agg(jsonb_build_object('client_id', c.client_id, 'design', c.design->'design',
        'has_background', coalesce(c.design->>'background', '') <> '', 'updated_at', c.updated_at) order by c.client_id)
      from vayad_private.client_designs c where c.owner_id = (select auth.uid())), '[]'::jsonb));
end $$;
create or replace function public.export_personal_records() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select vayad_private.export_verified_personal_records() || vayad_private.export_client_records()
$$;

revoke all on function vayad_private.client_key(text), vayad_private.list_client_estimate(public.invoice_draft_snapshots),
  vayad_private.list_saved_estimate(), vayad_private.read_client_profile(uuid, uuid, text, uuid),
  vayad_private.save_client_design(uuid, uuid, text, uuid, jsonb),
  vayad_private.save_named_client_design(uuid, uuid, text, uuid, text, text, jsonb),
  vayad_private.record_payment(uuid, uuid, text, uuid, uuid, numeric, date),
  vayad_private.remove_payment(uuid, uuid, text, uuid), vayad_private.export_client_records()
  from public, anon, authenticated;
grant execute on function vayad_private.read_client_profile(uuid, uuid, text, uuid),
  vayad_private.save_client_design(uuid, uuid, text, uuid, jsonb),
  vayad_private.save_named_client_design(uuid, uuid, text, uuid, text, text, jsonb),
  vayad_private.record_payment(uuid, uuid, text, uuid, uuid, numeric, date),
  vayad_private.remove_payment(uuid, uuid, text, uuid) to vayad_draft_api;
grant execute on function vayad_private.export_client_records() to authenticated;
commit;
