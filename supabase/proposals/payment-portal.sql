-- ISOLATED PROPOSAL. Apply after invoice corrections and collection enrollment.
begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_payment_portal_api') then
    create role vayad_payment_portal_api nologin;
  elsif exists (
    select from pg_catalog.pg_roles r where r.rolname = 'vayad_payment_portal_api'
      and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
        or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))
  ) then
    raise exception 'Existing portal API role has unexpected privileges';
  end if;
end $$;
grant usage on schema vayad_private to vayad_payment_portal_api;

alter table vayad_private.workspace_issuance_releases
  add column portal_enabled boolean not null default false;
alter table public.portal_links add column request_id uuid;
-- Legacy workers retain their prior rows. Only the scoped portal functions
-- may read or write manager-issued capabilities.
alter policy worker_all on public.portal_links
  using (request_id is null) with check (request_id is null);
create unique index portal_links_request on public.portal_links(workspace_id, invoice_id, request_id)
  where request_id is not null;

create function vayad_private.create_invoice_portal_link(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_invoice uuid, p_request uuid, p_token_digest text
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  existing public.portal_links;
  balance record;
  observed_at timestamptz;
  until_at timestamptz;
  release_until timestamptz;
begin
  perform vayad_private.require_collection_manager(p_workspace, p_actor, p_session, p_aal);
  if p_request is null or p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid portal request' using errcode = '22023';
  end if;
  select r.expires_at into release_until from vayad_private.workspace_issuance_releases r
    where r.workspace_id = p_workspace and r.portal_enabled and r.revoked_at is null
      and clock_timestamp() >= r.authorized_at and clock_timestamp() < r.expires_at for share;
  if not found then raise exception 'Payment portal workspace unavailable' using errcode = '42501'; end if;
  select i.* into inv from public.invoices i
    where i.workspace_id = p_workspace and i.id = p_invoice for update;
  if not found then return null; end if;
  if exists (
    select from vayad_private.invoice_corrections c
    where (c.workspace_id, c.invoice_id) = (p_workspace, p_invoice)
  ) then return null; end if;

  select * into strict balance from vayad_private.invoice_receivable(p_workspace, p_invoice);
  if inv.lifecycle <> 'issued' or inv.disputed or balance.net_minor <= balance.paid_minor
      or balance.paid_minor < 0 then
    return null;
  end if;

  observed_at := clock_timestamp();
  if observed_at >= release_until then return null; end if;
  select l.* into existing from public.portal_links l
    where (l.workspace_id, l.invoice_id, l.request_id) = (p_workspace, p_invoice, p_request);
  if found then
    if existing.token_sha256 <> p_token_digest or existing.revoked_at is not null
        or existing.expires_at <= observed_at then
      raise exception 'Payment portal request already used' using errcode = '23505';
    end if;
    return least(existing.expires_at, release_until);
  end if;

  until_at := least(observed_at + interval '60 days', release_until);
  insert into public.portal_links(token_sha256, workspace_id, invoice_id, created_at, expires_at, request_id)
    values (p_token_digest, p_workspace, p_invoice, observed_at, until_at, p_request);
  insert into public.audit_events(workspace_id, actor, action, detail)
    values (p_workspace, p_actor::text, 'portal_link.create',
            jsonb_build_object('invoice_id', p_invoice, 'request_id', p_request));
  return until_at;
end $$;

create function vayad_private.revoke_invoice_portal_link(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_invoice uuid, p_request uuid
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace, p_actor, p_session, p_aal);
  perform 1 from public.invoices i where (i.workspace_id, i.id) = (p_workspace, p_invoice) for update;
  if not found then return; end if;
  update public.portal_links l set revoked_at = clock_timestamp()
    where (l.workspace_id, l.invoice_id, l.request_id) = (p_workspace, p_invoice, p_request)
      and l.revoked_at is null;
  if found then
    insert into public.audit_events(workspace_id, actor, action, detail)
      values (p_workspace, p_actor::text, 'portal_link.revoke',
              jsonb_build_object('invoice_id', p_invoice, 'request_id', p_request));
  end if;
end $$;

create function vayad_private.read_invoice_portal_link(p_token_digest text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'business_name', w.name, 'invoice_number', i.number, 'currency', i.currency,
    'due_date', i.due_date, 'outstanding_minor', (b.net_minor - b.paid_minor)::text,
    'expires_at', least(l.expires_at, r.expires_at)
  )
  from public.portal_links l
  join public.invoices i on (i.workspace_id, i.id) = (l.workspace_id, l.invoice_id)
  join public.workspaces w on w.id = l.workspace_id
  join vayad_private.workspace_issuance_releases r on r.workspace_id = l.workspace_id
  cross join lateral vayad_private.invoice_receivable(l.workspace_id, l.invoice_id) b
  where l.token_sha256 = p_token_digest and l.request_id is not null and l.revoked_at is null
    and l.expires_at > statement_timestamp() and i.lifecycle = 'issued' and not i.disputed
    and b.paid_minor >= 0 and b.net_minor > b.paid_minor
    and not exists (
      select from vayad_private.invoice_corrections c
      where (c.workspace_id, c.invoice_id) = (l.workspace_id, l.invoice_id)
    )
    and r.portal_enabled and r.revoked_at is null and r.authorized_at <= statement_timestamp()
    and r.expires_at > statement_timestamp()
$$;

-- Admission is shared by all instances. A genuine link has its own allowance and
-- never touches the shared budget, so made-up tokens cannot lock recipients out.
-- Unrecognized tokens share one budget and cannot create rows keyed by attacker input.
create table vayad_private.portal_lookup_budget (
  singleton boolean primary key default true check (singleton),
  window_start timestamptz not null,
  attempts integer not null check (attempts between 0 and 600)
);
insert into vayad_private.portal_lookup_budget(window_start, attempts)
values (date_trunc('minute', clock_timestamp()), 0);
create table vayad_private.portal_lookup_limits (
  token_sha256 text primary key references public.portal_links(token_sha256) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 30)
);
alter table vayad_private.portal_lookup_budget enable row level security;
alter table vayad_private.portal_lookup_limits enable row level security;
revoke all on vayad_private.portal_lookup_budget, vayad_private.portal_lookup_limits
  from public, anon, authenticated, vayad_payment_portal_api;

create function vayad_private.lookup_invoice_portal_link(p_token_digest text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  bucket timestamptz := date_trunc('minute', statement_timestamp());
  projection jsonb;
begin
  if p_token_digest is null or p_token_digest !~ '^[0-9a-f]{64}$' then
    return '{"status":"missing"}'::jsonb;
  end if;
  projection := vayad_private.read_invoice_portal_link(p_token_digest);
  if projection is null then
    update vayad_private.portal_lookup_budget q
      set window_start = bucket,
          attempts = case when q.window_start = bucket then q.attempts + 1 else 1 end
      where q.singleton and (q.window_start < bucket or (q.window_start = bucket and q.attempts < 600));
    if not found then return '{"status":"limited"}'::jsonb; end if;
    return '{"status":"missing"}'::jsonb;
  end if;

  insert into vayad_private.portal_lookup_limits as q(token_sha256, window_start, attempts)
    values (p_token_digest, bucket, 1)
    on conflict (token_sha256) do update
    set window_start = excluded.window_start,
        attempts = case when q.window_start = excluded.window_start then q.attempts + 1 else 1 end
    where q.window_start < excluded.window_start or
      (q.window_start = excluded.window_start and q.attempts < 30);
  if not found then return '{"status":"limited"}'::jsonb; end if;
  return jsonb_build_object('status', 'available', 'invoice', projection);
end $$;

revoke all on function
  vayad_private.create_invoice_portal_link(uuid, uuid, uuid, text, uuid, uuid, text),
  vayad_private.revoke_invoice_portal_link(uuid, uuid, uuid, text, uuid, uuid),
  vayad_private.read_invoice_portal_link(text),
  vayad_private.lookup_invoice_portal_link(text) from public, anon, authenticated;
revoke all on function vayad_private.read_invoice_portal_link(text) from vayad_payment_portal_api;
grant execute on function
  vayad_private.create_invoice_portal_link(uuid, uuid, uuid, text, uuid, uuid, text),
  vayad_private.revoke_invoice_portal_link(uuid, uuid, uuid, text, uuid, uuid),
  vayad_private.lookup_invoice_portal_link(text) to vayad_payment_portal_api;
commit;
