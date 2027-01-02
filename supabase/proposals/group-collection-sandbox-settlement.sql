-- Isolated-only checkout settlement. Apply after the group discovery and portal proposals.
begin;
do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_group_sandbox_settlement') then
    create role vayad_group_sandbox_settlement nologin;
  elsif exists (select from pg_catalog.pg_roles r where r.rolname = 'vayad_group_sandbox_settlement'
      and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
        or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))) then
    raise exception 'Existing sandbox settlement role has unexpected privileges';
  end if;
end $$;
grant usage on schema vayad_private to vayad_group_sandbox_settlement;

create table vayad_private.group_sandbox_merchants (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider in ('paymongo-sandbox','maya-sandbox')),
  merchant_id text not null check (char_length(merchant_id) between 1 and 128 and merchant_id !~ '[[:cntrl:]]'),
  primary key (workspace_id,provider),
  unique (provider,merchant_id)
);
alter table vayad_private.group_sandbox_merchants enable row level security;
revoke all on vayad_private.group_sandbox_merchants from public,anon,authenticated,vayad_worker,
  vayad_collection_runner,vayad_group_collection_api,vayad_group_sandbox_settlement;

create table vayad_private.group_sandbox_checkouts (
  workspace_id uuid not null,
  provider text not null,
  merchant_id text not null,
  checkout_id text not null check (checkout_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  checkout_reference text not null check (char_length(checkout_reference) between 1 and 128
    and checkout_reference !~ '[[:cntrl:]]'),
  link_digest text not null references public.portal_links(token_sha256),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency = 'PHP'),
  admitted_at timestamptz not null default clock_timestamp(),
  -- A checkout has one settled charge. Other reported charges need review.
  settled_payment_key text unique check (settled_payment_key ~ '^sandbox_[0-9a-f]{64}$'),
  primary key (workspace_id,provider,checkout_id),
  foreign key (workspace_id,provider) references vayad_private.group_sandbox_merchants(workspace_id,provider),
  foreign key (provider,merchant_id) references vayad_private.group_sandbox_merchants(provider,merchant_id)
);
create index group_sandbox_checkout_merchant on vayad_private.group_sandbox_checkouts(provider,merchant_id);
create index group_sandbox_checkout_portal on vayad_private.group_sandbox_checkouts(link_digest);
alter table vayad_private.group_sandbox_checkouts enable row level security;
revoke all on vayad_private.group_sandbox_checkouts from public,anon,authenticated,vayad_worker,
  vayad_collection_runner,vayad_group_collection_api,vayad_group_sandbox_settlement;

-- Only the isolated database operator may register a checkout. The provider
-- reconciler can consume verified receipts but cannot register its own target.
create function vayad_private.register_group_sandbox_checkout(
  p_workspace uuid,p_provider text,p_checkout text,p_reference text,p_link text,p_amount bigint
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  invoice uuid;
  original_merchant text;
  balance record;
begin
  perform pg_advisory_xact_lock(hashtextextended('vayad.collection',0));
  select i.id into invoice from public.portal_links l
    join public.invoices i on (i.workspace_id,i.id) = (l.workspace_id,l.invoice_id)
    join vayad_private.workspace_issuance_releases r on r.workspace_id = i.workspace_id
    where (l.workspace_id,l.token_sha256) = (p_workspace,p_link) and l.request_id is not null
      and l.revoked_at is null and l.expires_at > clock_timestamp() and i.currency = 'PHP'
      and i.lifecycle = 'issued' and not i.disputed and r.portal_enabled and r.collection_enabled
      and r.revoked_at is null and clock_timestamp() >= r.authorized_at and clock_timestamp() < r.expires_at
      and exists (select from vayad_private.group_collection_enrollments n
        where (n.workspace_id,n.invoice_id) = (p_workspace,i.id))
      and not exists (select from vayad_private.invoice_corrections x
        where (x.workspace_id,x.invoice_id) = (p_workspace,i.id))
    for no key update of i for share of r,l;
  if not found then raise exception 'Sandbox checkout unavailable' using errcode = '42501'; end if;
  select m.merchant_id into original_merchant from vayad_private.group_sandbox_merchants m
    where (m.workspace_id,m.provider) = (p_workspace,p_provider) for share;
  if not found then raise exception 'Sandbox merchant unavailable' using errcode = '42501'; end if;
  select * into strict balance from vayad_private.invoice_receivable(p_workspace,invoice);
  if p_amount is null or p_amount <= 0 or p_amount > balance.net_minor-balance.paid_minor then
    raise exception 'Sandbox checkout exceeds the outstanding balance' using errcode = '22023';
  end if;
  insert into vayad_private.group_sandbox_checkouts(workspace_id,provider,merchant_id,checkout_id,
    checkout_reference,link_digest,amount_minor,currency)
    values (p_workspace,p_provider,original_merchant,p_checkout,p_reference,p_link,p_amount,'PHP');
end $$;
revoke all on function vayad_private.register_group_sandbox_checkout(uuid,text,text,text,text,bigint)
  from public,anon,authenticated,vayad_group_sandbox_settlement,vayad_worker;

alter table public.payment_events add column sandbox_fingerprint text
  check (sandbox_fingerprint ~ '^[0-9a-f]{64}$');
create policy legacy_payment_event_provider on public.payment_events as restrictive to vayad_worker
  using (provider not in ('paymongo-sandbox','maya-sandbox'))
  with check (provider not in ('paymongo-sandbox','maya-sandbox'));
create policy legacy_payment_sandbox_identity on public.payments as restrictive to vayad_worker
  using (provider_payment_id !~ '^sandbox_') with check (provider_payment_id !~ '^sandbox_');
create policy legacy_allocation_sandbox_identity on public.payment_allocations as restrictive to vayad_worker
  using (payment_id !~ '^sandbox_') with check (payment_id !~ '^sandbox_');


-- Legacy financial writes share the invoice lock used by group discovery.
-- Recheck after a lock wait so a just-committed enrollment cannot be bypassed.
create function vayad_private.legacy_group_ledger_write_allowed(p_workspace uuid,p_invoice uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.invoices i where (i.workspace_id,i.id) = (p_workspace,p_invoice) for no key update;
  return found and not exists (select from vayad_private.group_collection_enrollments n
    where (n.workspace_id,n.invoice_id) = (p_workspace,p_invoice));
end $$;
revoke all on function vayad_private.legacy_group_ledger_write_allowed(uuid,uuid) from public,anon,authenticated;
grant execute on function vayad_private.legacy_group_ledger_write_allowed(uuid,uuid) to vayad_worker;
create policy legacy_group_payments_insert on public.payments as restrictive for insert to vayad_worker
  with check (vayad_private.legacy_group_ledger_write_allowed(workspace_id,invoice_id));
create policy legacy_group_payments_update on public.payments as restrictive for update to vayad_worker
  using (vayad_private.legacy_group_ledger_write_allowed(workspace_id,invoice_id))
  with check (vayad_private.legacy_group_ledger_write_allowed(workspace_id,invoice_id));
create policy legacy_group_allocations_insert on public.payment_allocations as restrictive for insert to vayad_worker
  with check (vayad_private.legacy_group_ledger_write_allowed(workspace_id,invoice_id));

create unique index sandbox_payment_conflict on public.audit_events
  (workspace_id,(detail->>'provider'),(detail->>'event_key'),(detail->>'fingerprint'))
  where action = 'payment.sandbox_replay_conflict';

create function vayad_private.apply_group_sandbox_payment(
  p_provider text,p_event text,p_payment text,p_merchant text,p_link text,p_amount bigint,p_currency text,
  p_checkout text,p_reference text,p_occurred_at timestamptz
) returns text language plpgsql security definer set search_path = '' as $$
declare
  ws uuid;
  invoice public.invoices;
  prior public.payments;
  checkout_payment text;
  previous_fingerprint text;
  expected_fingerprint text;
  event_key text;
  payment_id text;
  balance record;
  applied bigint;
  excess bigint;
  cancelled integer := 0;
  result_state text := 'review';
begin
  if p_provider is null or p_provider not in ('paymongo-sandbox','maya-sandbox')
    or p_event is null or p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_payment is null or p_payment !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_merchant is null or char_length(p_merchant) not between 1 and 128
    or p_link is null or p_link !~ '^[0-9a-f]{64}$'
    or p_amount is null or p_amount <= 0
    or p_currency is null or p_currency !~ '^[A-Z]{3}$'
    or p_checkout is null or p_checkout !~ '^[A-Za-z0-9_-]{1,128}$'
    or p_reference is null or char_length(p_reference) not between 1 and 128
    or p_occurred_at is null or not isfinite(p_occurred_at)
    or p_occurred_at > clock_timestamp()+interval '5 minutes' then
    raise exception 'Invalid sandbox payment evidence' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('vayad.collection',0));
  select m.workspace_id into ws from vayad_private.group_sandbox_merchants m
    where (m.provider,m.merchant_id) = (p_provider,p_merchant) for share;
  if not found then raise exception 'Sandbox merchant unavailable' using errcode = '42501'; end if;
  select i.* into invoice from public.portal_links l
    join public.invoices i on (i.workspace_id,i.id) = (l.workspace_id,l.invoice_id)
    where l.token_sha256 = p_link and l.workspace_id = ws and l.request_id is not null
    for no key update of i;
  if not found then return 'rejected'; end if;
  select c.settled_payment_key into checkout_payment from vayad_private.group_sandbox_checkouts c
    where (c.workspace_id,c.provider,c.merchant_id,c.checkout_id,c.checkout_reference,c.link_digest,c.amount_minor,c.currency)
      = (ws,p_provider,p_merchant,p_checkout,p_reference,p_link,p_amount,p_currency)
      and p_occurred_at >= c.admitted_at-interval '5 minutes' for update;
  if not found then return 'rejected'; end if;

  event_key := encode(sha256(convert_to(jsonb_build_array(p_merchant,p_event)::text,'UTF8')),'hex');
  expected_fingerprint := encode(sha256(convert_to(
    jsonb_build_array(p_merchant,p_payment,p_link,p_amount,p_currency,p_checkout,p_reference)::text,'UTF8')),'hex');
  insert into public.payment_events(provider,event_id,workspace_id,type,outcome,sandbox_fingerprint)
    values (p_provider,event_key,ws,'payment.paid','review',expected_fingerprint) on conflict do nothing;
  if not found then
    select e.sandbox_fingerprint into previous_fingerprint from public.payment_events e
      where (e.provider,e.event_id,e.workspace_id) = (p_provider,event_key,ws);
    if previous_fingerprint = expected_fingerprint then return 'duplicate'; end if;
    if found then
      insert into public.audit_events(workspace_id,actor,action,detail)
        values (ws,'system','payment.sandbox_replay_conflict',jsonb_build_object(
          'invoice_id',invoice.id,'provider',p_provider,'event_key',event_key,'fingerprint',expected_fingerprint))
        on conflict do nothing;
    end if;
    return 'review';
  end if;

  -- Gate new writes. A late verified checkout may use an expired link; the
  -- digest binds the original invoice and never reopens pay or document access.
  perform 1 from vayad_private.workspace_issuance_releases r where r.workspace_id = ws and r.portal_enabled
    and r.collection_enabled and r.revoked_at is null and clock_timestamp() >= r.authorized_at
    and clock_timestamp() < r.expires_at for share;
  if not found then raise exception 'Sandbox settlement unavailable' using errcode = '42501'; end if;
  if not exists (select from vayad_private.group_collection_enrollments n
      where (n.workspace_id,n.invoice_id) = (ws,invoice.id)) then
    update public.payment_events e set outcome = 'rejected' where (e.provider,e.event_id) = (p_provider,event_key);
    return 'rejected';
  end if;

  payment_id := 'sandbox_' || encode(sha256(convert_to(
    jsonb_build_array(p_provider,p_merchant,p_payment)::text,'UTF8')),'hex');
  select p.* into prior from public.payments p where p.provider_payment_id = payment_id;
  if found then
    result_state := case when checkout_payment = payment_id and prior.status = 'paid' and
      (prior.workspace_id,prior.invoice_id,prior.amount_minor,invoice.currency) =
      (ws,invoice.id,p_amount,p_currency) then 'duplicate' else 'review' end;
  elsif checkout_payment is null and invoice.currency = p_currency
    and invoice.lifecycle = 'issued' and not invoice.disputed
    and not exists (select from vayad_private.invoice_corrections x
      where (x.workspace_id,x.invoice_id) = (ws,invoice.id)) then
    select * into strict balance from vayad_private.invoice_receivable(ws,invoice.id);
    if balance.net_minor > 0 and balance.paid_minor >= 0 and balance.paid_minor <= balance.net_minor then
      applied := least(p_amount,balance.net_minor-balance.paid_minor);
      excess := p_amount-applied;
      update vayad_private.group_sandbox_checkouts c set settled_payment_key = payment_id
        where (c.workspace_id,c.provider,c.checkout_id) = (ws,p_provider,p_checkout);
      insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
        values (payment_id,ws,invoice.id,'paid',p_amount);
      if applied > 0 then
        insert into public.payment_allocations(workspace_id,invoice_id,payment_id,kind,amount_minor)
          values (ws,invoice.id,payment_id,'payment',applied);
      end if;
      if excess > 0 then
        insert into public.payment_allocations(workspace_id,invoice_id,payment_id,kind,amount_minor,excess_minor)
          values (ws,invoice.id,payment_id,'credit',0,excess);
      end if;
      if balance.paid_minor + applied = balance.net_minor then
        update public.automation_assignments a set status = 'completed',stop_reason = 'paid'
          where (a.workspace_id,a.invoice_id) = (ws,invoice.id) and a.status in ('active','paused');
        update public.automation_jobs j set state = 'cancelled',reason = 'paid',
          lease_owner = null,lease_until = null,next_attempt_at = null
          where (j.workspace_id,j.invoice_id) = (ws,invoice.id)
            and j.state in ('scheduled','retry_scheduled','leased') and j.action <> 'send_acknowledgment';
        get diagnostics cancelled = row_count;
        update public.portal_links l set revoked_at = clock_timestamp()
          where (l.workspace_id,l.invoice_id) = (ws,invoice.id) and l.revoked_at is null;
      end if;
      insert into public.client_activity(workspace_id,client_id,invoice_id,kind,summary,source,certainty,data)
        values (ws,invoice.client_id,invoice.id,'payment.verified','Verified sandbox payment applied',
          'provider','verified',jsonb_build_object('invoice_number',invoice.number,'currency',p_currency,
          'applied_minor',applied::text,'outstanding_minor',(balance.net_minor-balance.paid_minor-applied)::text,
          'excess_minor',excess::text,'cancelled_jobs',cancelled));
      result_state := case when excess > 0 then 'review' else 'applied' end;
    end if;
  end if;
  if result_state = 'review' then
    insert into public.audit_events(workspace_id,actor,action,detail)
      values (ws,'system','payment.sandbox_review',
        jsonb_build_object('invoice_id',invoice.id,'provider',p_provider,'event_key',event_key));
  end if;
  update public.payment_events e set outcome = result_state
    where (e.provider,e.event_id) = (p_provider,event_key);
  return result_state;
end $$;
revoke all on function vayad_private.apply_group_sandbox_payment(text,text,text,text,text,bigint,text,text,text,timestamptz)
  from public,anon,authenticated,vayad_worker,vayad_collection_runner,vayad_group_collection_api;
grant execute on function vayad_private.apply_group_sandbox_payment(text,text,text,text,text,bigint,text,text,text,timestamptz)
  to vayad_group_sandbox_settlement;
commit;
