do $$
declare
  ws constant uuid := '98700000-0000-4000-8000-000000000001';
  invoice constant uuid := '98700000-0000-4000-8000-000000000020';
begin
  if (select count(*) from public.payments p where (p.workspace_id,p.invoice_id) = (ws,invoice)) <> 2
    or (select count(*) from vayad_private.group_sandbox_checkouts c join public.payments p
          on p.provider_payment_id=c.settled_payment_key and p.workspace_id=c.workspace_id
          where c.workspace_id=ws and p.invoice_id=invoice) <> 2
    or (select count(*) from public.audit_events a where a.workspace_id=ws
          and a.action='payment.sandbox_review' and a.detail->>'event_key' ~ '^[0-9a-f]{64}$') <> 2
    or (select sum(a.amount_minor) from public.payment_allocations a where (a.workspace_id,a.invoice_id) = (ws,invoice)) <> 30000
    or (select sum(a.excess_minor) from public.payment_allocations a where (a.workspace_id,a.invoice_id) = (ws,invoice)) <> 10000
    or (select count(*) from public.automation_jobs j where j.invoice_id=invoice and j.state='cancelled' and j.reason='paid') <> 3
    or (select count(*) from public.automation_jobs j where j.invoice_id=invoice and j.state='dispatch_pending') <> 1
    or (select count(*) from public.delivery_outbox o join public.automation_jobs j
      on (j.workspace_id,j.idempotency_key) = (o.workspace_id,o.idempotency_key)
      where j.invoice_id=invoice and o.state='dispatch_pending') <> 1
    or not exists (select from public.automation_assignments a where a.invoice_id=invoice
      and (a.status,a.stop_reason) = ('completed','paid'))
    or not exists (select from public.portal_links l where l.invoice_id=invoice and l.revoked_at is not null)
    or (select count(*) from public.client_activity a where a.invoice_id=invoice and a.kind='payment.verified') <> 2
    or not exists (select from public.client_activity a where a.invoice_id=invoice and
      a.data->>'applied_minor' = '20000' and a.data->>'outstanding_minor' = '10000' and a.data->>'cancelled_jobs' = '0')
    or (select count(*) from public.audit_events a where a.workspace_id=ws
      and a.action='payment.sandbox_replay_conflict') <> 1
    or exists (select from public.payment_events e where e.workspace_id=ws
      and e.provider in ('paymongo-sandbox','maya-sandbox') and e.event_id !~ '^[0-9a-f]{64}$')
    or has_function_privilege('anon','vayad_private.apply_group_sandbox_payment(text,text,text,text,text,bigint,text,text,text,timestamptz)','execute')
    or has_function_privilege('authenticated','vayad_private.apply_group_sandbox_payment(text,text,text,text,text,bigint,text,text,text,timestamptz)','execute') then
    raise exception 'Settlement failed arithmetic, transactional completion or privilege invariants';
  end if;
end $$;

set role vayad_worker;
do $$ begin
  if exists (select from public.payments where provider_payment_id like 'sandbox_%')
    or exists (select from public.payment_allocations where payment_id like 'sandbox_%')
    or exists (select from public.payment_events where provider in ('paymongo-sandbox','maya-sandbox')) then
    raise exception 'Legacy worker could access sandbox-owned financial rows';
  end if;
  begin
    insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
      values ('legacy-spoof','98700000-0000-4000-8000-000000000001',
              '98700000-0000-4000-8000-000000000020','paid',1);
    raise exception 'Legacy worker could write a group payment';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
