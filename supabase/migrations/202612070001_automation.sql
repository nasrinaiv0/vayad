-- Vayad Autopilot: business workspaces, issued invoices, durable collection jobs, payment
-- ledger and client activity. ADDITIVE ONLY. Reviewed for disposable databases; do NOT apply
-- to production without owner approval and a backup (see docs/vayad/autopilot-progress.md).
-- Rollback: drop the objects created below in reverse order. Existing objects touched: four
-- columns, two constraints and one policy added to workspace_clients, and the personal
-- read/edit policies narrowed to rows without a workspace (restore their USING/WITH CHECK
-- to `owner_id = (select auth.uid())`).
-- Tenancy: every child row carries workspace_id and references its parent by
-- (workspace_id, id), so no role, bug or forged identifier can link records across tenants.
begin;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  -- No control characters: the name is used in mail headers.
  name text not null check (length(trim(name)) between 1 and 120 and name !~ '[[:cntrl:]]'),
  timezone text not null default 'Asia/Manila' check (length(timezone) between 1 and 64),
  automation_paused boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member', 'viewer')),
  primary key (workspace_id, user_id)
);

-- Membership check used by every policy. SECURITY DEFINER avoids recursive RLS on members.
create function vayad_private.is_member(ws uuid, roles text[] default
  array['owner', 'admin', 'member', 'viewer']) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m
                 where m.workspace_id = ws and m.user_id = (select auth.uid())
                   and m.role = any(roles))
$$;
revoke all on function vayad_private.is_member(uuid, text[]) from public;
grant usage on schema vayad_private to authenticated;
grant execute on function vayad_private.is_member(uuid, text[]) to authenticated;

-- The only way to create a workspace: the caller becomes its owner in the same transaction, so
-- no workspace exists without an owner and nobody can create one on someone else's behalf.
create function vayad_private.create_workspace(ws_name text, ws_timezone text default 'Asia/Manila')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare caller uuid := (select auth.uid()); ws uuid;
begin
  if caller is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  -- The worker schedules in this zone; an unknown name would fail every job later.
  if not exists (select from pg_catalog.pg_timezone_names where name = ws_timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  insert into public.workspaces(name, timezone, created_by) values (ws_name, ws_timezone, caller)
    returning id into ws;
  insert into public.workspace_members(workspace_id, user_id, role) values (ws, caller, 'owner');
  return ws;
end $$;
revoke all on function vayad_private.create_workspace(text, text) from public;
grant execute on function vayad_private.create_workspace(text, text) to authenticated;

-- Existing personal client table gains an optional workspace scope and contact fields.
alter table public.workspace_clients
  add column workspace_id uuid references public.workspaces(id) on delete cascade,
  add column phone text not null default '' check (length(phone) <= 32),
  add column tax_id text not null default '' check (length(tax_id) <= 32),
  add column opted_out boolean not null default false;
-- Composite key target for workspace-scoped references (id is already unique).
alter table public.workspace_clients
  add constraint workspace_clients_workspace_id_id unique (workspace_id, id),
  -- Recipients and names reach mail headers. NOT VALID: enforced for new and changed rows
  -- without rescanning existing personal clients.
  add constraint workspace_clients_no_control_chars
    check (name !~ '[[:cntrl:]]' and email !~ '[[:cntrl:]]') not valid;
create index workspace_clients_workspace on public.workspace_clients(workspace_id, name, id)
  where workspace_id is not null;
create policy read_workspace_clients on public.workspace_clients for select to authenticated
  using (workspace_id is not null and vayad_private.is_member(workspace_id));
-- Personal access covers personal rows only. Otherwise the creator of a workspace client keeps
-- reading and editing it after their membership is revoked.
alter policy read_clients on public.workspace_clients
  using (owner_id = (select auth.uid()) and workspace_id is null);
alter policy edit_clients on public.workspace_clients
  using (owner_id = (select auth.uid()) and workspace_id is null)
  with check (owner_id = (select auth.uid()) and workspace_id is null);

create table public.invoice_sequences (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  prefix text not null default 'INV' check (prefix ~ '^[A-Z]{2,6}$'),
  next_value bigint not null default 1 check (next_value between 1 and 99999999)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete restrict,
  client_id uuid not null,
  number text not null,
  currency text not null check (currency in ('PHP', 'USD', 'EUR', 'JPY')),
  total_minor bigint not null check (total_minor between 0 and 99999999999999),
  issue_date date not null,
  due_date date not null check (due_date >= issue_date),
  lifecycle text not null default 'issued' check (lifecycle in ('issued', 'void')),
  disputed boolean not null default false,
  snapshot jsonb not null,
  snapshot_sha256 text not null check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default now(),
  unique (workspace_id, number),
  unique (workspace_id, id),
  foreign key (workspace_id, client_id) references public.workspace_clients(workspace_id, id)
    on delete restrict
);

-- Issued snapshots are immutable; only lifecycle->void, dispute flag and an approved
-- due-date extension (audited by the API) may change.
create function vayad_private.protect_issued() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if (new.id, new.workspace_id, new.client_id, new.number, new.currency, new.total_minor,
      new.issue_date, new.snapshot, new.snapshot_sha256, new.issued_at) is distinct from
     (old.id, old.workspace_id, old.client_id, old.number, old.currency, old.total_minor,
      old.issue_date, old.snapshot, old.snapshot_sha256, old.issued_at) then
    raise exception 'Issued invoice snapshot is immutable' using errcode = '42501';
  end if;
  if old.lifecycle = 'void' and new.lifecycle <> 'void' then
    raise exception 'Void invoices cannot be reinstated' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger invoices_immutable before update on public.invoices
  for each row execute function vayad_private.protect_issued();
-- Issued invoices are retained records: they are voided, never deleted.
create function vayad_private.refuse_delete() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  raise exception '% rows are retained records and cannot be deleted', tg_table_name
    using errcode = '42501';
end $$;
create trigger invoices_retained before delete on public.invoices
  for each row execute function vayad_private.refuse_delete();

-- Atomic numbering: row lock on the sequence; gaps only if the issuing transaction aborts.
create function vayad_private.allocate_invoice_number(ws uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare prefix text; issued bigint;
begin
  if not vayad_private.is_member(ws, array['owner', 'admin']) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  insert into public.invoice_sequences(workspace_id) values (ws) on conflict do nothing;
  update public.invoice_sequences s set next_value = s.next_value + 1 where s.workspace_id = ws
    returning s.prefix, s.next_value - 1 into prefix, issued;
  -- Pad to at least four digits; never truncate (lpad cuts longer strings).
  return prefix || '-' || lpad(issued::text, greatest(4, length(issued::text)), '0');
end $$;
revoke all on function vayad_private.allocate_invoice_number(uuid) from public;
grant execute on function vayad_private.allocate_invoice_number(uuid) to authenticated;

create table public.email_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('fake', 'gmail', 'outlook')),
  sender text not null check (length(sender) <= 254),
  status text not null default 'connected'
    check (status in ('connected', 'revoked', 'expired', 'error')),
  scopes text[] not null default '{}',
  token_ref text not null default '' check (token_ref = '' or token_ref ~ '^vault://'),
  created_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create table public.automation_rule_versions (
  id text primary key check (id ~ '^rv_[0-9a-f]{24}$'),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  definition jsonb not null check (octet_length(definition::text) <= 32768),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'retired')),
  unique (workspace_id, id)
);
create function vayad_private.protect_rule_version() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if (new.definition, new.digest, new.workspace_id, new.approved_by, new.approved_at)
     is distinct from (old.definition, old.digest, old.workspace_id, old.approved_by,
                       old.approved_at) then
    raise exception 'Approved rule versions are immutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger rule_versions_immutable before update on public.automation_rule_versions
  for each row execute function vayad_private.protect_rule_version();

create table public.automation_assignments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  rule_version_id text not null,
  connection_id uuid not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'stopped', 'completed')),
  sends int not null default 0 check (sends between 0 and 10),
  last_sent_at timestamptz,
  stop_reason text not null default '' check (length(stop_reason) <= 120),
  unique (workspace_id, id),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete cascade,
  foreign key (workspace_id, rule_version_id)
    references public.automation_rule_versions(workspace_id, id),
  foreign key (workspace_id, connection_id) references public.email_connections(workspace_id, id)
);
create unique index one_open_workflow_per_invoice on public.automation_assignments(invoice_id)
  where status in ('active', 'paused');

create table public.automation_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  assignment_id uuid not null,
  rule_version_id text not null,
  step_index int not null check (step_index between -1 and 11),
  occurrence int not null default 0 check (occurrence >= 0),
  run_at timestamptz not null,
  local_intent text not null,
  idempotency_key text not null unique check (idempotency_key ~ '^[0-9a-f]{64}$'),
  state text not null default 'scheduled' check (state in (
    'scheduled', 'leased', 'dispatch_pending', 'retry_scheduled', 'provider_accepted',
    'delivered', 'bounced', 'unknown', 'skipped', 'cancelled', 'failed', 'dead_letter',
    'completed')),
  lease_owner text,
  lease_until timestamptz,
  transport_attempts int not null default 0 check (transport_attempts between 0 and 5),
  next_attempt_at timestamptz,
  action text not null default '',
  reason text not null default '' check (length(reason) <= 200),
  provider_message_id text,
  message_digest text,
  check ((state in ('leased', 'dispatch_pending')) = (lease_owner is not null and lease_until is not null)),
  check ((lease_owner is null) = (lease_until is null)),
  unique (workspace_id, idempotency_key),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete cascade,
  foreign key (workspace_id, assignment_id)
    references public.automation_assignments(workspace_id, id) on delete cascade,
  foreign key (workspace_id, rule_version_id)
    references public.automation_rule_versions(workspace_id, id)
);
create index automation_jobs_due on public.automation_jobs(run_at)
  where state in ('scheduled', 'retry_scheduled', 'leased', 'dispatch_pending');

create table public.delivery_outbox (
  idempotency_key text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  state text not null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, idempotency_key)
    references public.automation_jobs(workspace_id, idempotency_key)
);

create table public.portal_links (
  token_sha256 text primary key check (token_sha256 ~ '^[0-9a-f]{64}$'),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete cascade
);

create table public.payment_events (
  provider text not null,
  event_id text not null check (length(event_id) between 1 and 128),
  workspace_id uuid references public.workspaces(id) on delete cascade,
  type text not null,
  outcome text not null check (outcome in ('applied', 'duplicate', 'rejected', 'review', 'recorded')),
  received_at timestamptz not null default now(),
  primary key (provider, event_id)
);

create table public.payments (
  provider_payment_id text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  status text not null check (status in ('pending', 'paid', 'failed', 'refunded')),
  amount_minor bigint not null check (amount_minor >= 0),
  unique (workspace_id, provider_payment_id),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete restrict
);

create table public.payment_allocations (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  payment_id text not null,
  kind text not null check (kind in ('payment', 'refund', 'credit')),
  amount_minor bigint not null,
  excess_minor bigint not null default 0 check (excess_minor >= 0),
  created_at timestamptz not null default now(),
  check ((kind = 'payment' and amount_minor >= 0) or (kind = 'refund' and amount_minor <= 0)
         or (kind = 'credit' and amount_minor = 0)),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete restrict,
  foreign key (workspace_id, payment_id)
    references public.payments(workspace_id, provider_payment_id)
);
-- The ledger is append-only for every role: corrections are new refund or credit rows.
create function vayad_private.refuse_ledger_change() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'The payment ledger is append-only' using errcode = '42501';
end $$;
create trigger payment_allocations_append_only before update or delete
  on public.payment_allocations
  for each row execute function vayad_private.refuse_ledger_change();
-- One applied allocation per provider payment: replays cannot double-credit.
create unique index one_payment_allocation on public.payment_allocations(payment_id)
  where kind = 'payment';

create table public.payment_proofs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  invoice_id uuid not null,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'accepted', 'rejected')),
  note text not null default '' check (length(note) <= 500),
  submitted_at timestamptz not null default now(),
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
    on delete cascade
);

create table public.client_activity (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid not null,
  invoice_id uuid,
  at timestamptz not null default now(),
  kind text not null check (kind ~ '^[a-z_]+\.[a-z_]+$'),
  summary text not null check (length(summary) <= 300),
  source text not null check (source in ('system', 'provider', 'owner', 'client_portal')),
  certainty text not null check (certainty in
    ('verified', 'provider_reported', 'owner_recorded', 'observed', 'unverified')),
  actor text not null default 'system',
  data jsonb not null default '{}' check (octet_length(data::text) <= 4096),
  foreign key (workspace_id, client_id) references public.workspace_clients(workspace_id, id)
    on delete cascade,
  -- Invoices are never deleted (invoices_retained), so no delete action is needed here.
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
);
create index client_activity_client on public.client_activity(workspace_id, client_id, at desc);

create table public.audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor text not null,
  action text not null,
  at timestamptz not null default now(),
  detail jsonb not null default '{}'
);

-- Foreign keys used by RLS policies, joins and cascades are indexed (Postgres does not do it).
create index workspace_members_user on public.workspace_members(user_id);
-- Composite references index (workspace_id, child_id); workspace-only indexes are omitted where
-- a unique or composite index already leads with workspace_id.
create index invoices_client on public.invoices(workspace_id, client_id);
create index assignments_invoice on public.automation_assignments(workspace_id, invoice_id);
create index assignments_rule_version on public.automation_assignments(workspace_id, rule_version_id);
create index assignments_connection on public.automation_assignments(workspace_id, connection_id);
create index jobs_invoice on public.automation_jobs(workspace_id, invoice_id);
create index jobs_assignment on public.automation_jobs(workspace_id, assignment_id);
create index jobs_rule_version on public.automation_jobs(workspace_id, rule_version_id);
create index outbox_job on public.delivery_outbox(workspace_id, idempotency_key);
create index portal_links_invoice on public.portal_links(workspace_id, invoice_id);
create index payment_events_workspace on public.payment_events(workspace_id);
create index payments_invoice on public.payments(workspace_id, invoice_id);
create index allocations_invoice on public.payment_allocations(workspace_id, invoice_id);
create index allocations_payment on public.payment_allocations(workspace_id, payment_id);
create index proofs_invoice on public.payment_proofs(workspace_id, invoice_id);
create index activity_invoice on public.client_activity(workspace_id, invoice_id);
create index audit_workspace on public.audit_events(workspace_id, at desc);

-- Row-level security: members read their workspace; owners/admins manage automation;
-- ledger, jobs, outbox, events and activity are written only by the worker role.
do $$
declare t text;
begin
  foreach t in array array['workspaces', 'workspace_members', 'invoice_sequences', 'invoices',
    'email_connections', 'automation_rule_versions', 'automation_assignments',
    'automation_jobs', 'delivery_outbox', 'portal_links', 'payment_events', 'payments',
    'payment_allocations', 'payment_proofs', 'client_activity', 'audit_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

grant select on public.workspaces, public.workspace_members, public.invoices,
  public.email_connections, public.automation_rule_versions, public.automation_assignments,
  public.automation_jobs, public.payments, public.payment_allocations, public.payment_proofs,
  public.client_activity to authenticated;
grant update (automation_paused) on public.workspaces to authenticated;
grant update (status, stop_reason) on public.automation_assignments to authenticated;
grant update (status) on public.email_connections to authenticated;

create policy member_reads_workspace on public.workspaces for select to authenticated
  using (vayad_private.is_member(id));
create policy owner_pauses_workspace on public.workspaces for update to authenticated
  using (vayad_private.is_member(id, array['owner', 'admin']))
  with check (vayad_private.is_member(id, array['owner', 'admin']));
create policy member_reads_members on public.workspace_members for select to authenticated
  using (vayad_private.is_member(workspace_id));

do $$
declare t text;
begin
  foreach t in array array['invoices', 'email_connections', 'automation_rule_versions',
    'automation_assignments', 'automation_jobs', 'payments', 'payment_allocations',
    'payment_proofs', 'client_activity'] loop
    execute format('create policy member_reads on public.%I for select to authenticated '
                   'using (vayad_private.is_member(workspace_id))', t);
  end loop;
end $$;
create policy owner_controls_assignment on public.automation_assignments for update
  to authenticated
  using (vayad_private.is_member(workspace_id, array['owner', 'admin']))
  with check (vayad_private.is_member(workspace_id, array['owner', 'admin'])
              and status in ('active', 'paused', 'stopped'));
create policy owner_revokes_connection on public.email_connections for update
  to authenticated
  using (vayad_private.is_member(workspace_id, array['owner', 'admin']))
  with check (vayad_private.is_member(workspace_id, array['owner', 'admin'])
              and status = 'revoked');

-- Worker role (no login; granted to the worker's database user by an operator).
do $$ begin
  if not exists (select from pg_roles where rolname = 'vayad_worker') then
    create role vayad_worker nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_worker;
grant select, insert, update on public.automation_jobs, public.delivery_outbox,
  public.automation_assignments, public.payment_events, public.payments,
  public.payment_proofs, public.portal_links, public.email_connections to vayad_worker;
grant select, insert on public.payment_allocations to vayad_worker;
grant insert on public.client_activity, public.audit_events to vayad_worker;
grant select on public.invoices, public.workspaces, public.workspace_clients,
  public.automation_rule_versions, public.workspace_members to vayad_worker;
grant update (disputed, due_date) on public.invoices to vayad_worker;
do $$
declare t text;
begin
  foreach t in array array['workspaces', 'workspace_members', 'invoices', 'email_connections',
    'automation_rule_versions', 'automation_assignments', 'automation_jobs', 'delivery_outbox',
    'portal_links', 'payment_events', 'payments', 'payment_allocations', 'payment_proofs',
    'client_activity', 'audit_events', 'workspace_clients'] loop
    execute format('create policy worker_all on public.%I to vayad_worker using (true) '
                   'with check (true)', t);
  end loop;
end $$;

-- Claim due jobs; concurrent workers never receive the same row.
create function vayad_private.claim_jobs(worker text, at timestamptz, lease interval,
                                         lim int) returns setof public.automation_jobs
language sql security invoker set search_path = '' as $$
  update public.automation_jobs j
     set state = case when j.state = 'dispatch_pending' then 'dispatch_pending' else 'leased' end,
         lease_owner = worker, lease_until = at + lease,
         reason = case when j.state in ('leased', 'dispatch_pending') then 'lease recovered'
                       else j.reason end
   where j.id in (
     select id from public.automation_jobs
      where ((state = 'scheduled' and run_at <= at)
             or (state = 'retry_scheduled' and next_attempt_at <= at))
            -- A paused workflow holds its jobs; resuming applies the missed-run grace policy.
            and not exists (select from public.automation_assignments a
                            where a.id = assignment_id and a.status = 'paused')
         or (state in ('leased', 'dispatch_pending') and lease_until < at)
      order by run_at, id
      limit least(greatest(lim, 1), 100)
      for update skip locked)
  returning j.*
$$;
revoke all on function vayad_private.claim_jobs(text, timestamptz, interval, int) from public;
grant execute on function vayad_private.claim_jobs(text, timestamptz, interval, int)
  to vayad_worker;
commit;
