-- Synthetic correction acceptance against the restored disposable release database.
begin;
insert into public.workspaces(id,name,created_by)
values ('98000000-0000-4000-8000-000000000001','Synthetic corrections','91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer');
insert into public.workspace_clients(id,owner_id,workspace_id,name)
values ('98000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001',
'98000000-0000-4000-8000-000000000001','Synthetic correction client');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
select id,'98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000002',
       'INV-00' || n,'PHP',10000,current_date,current_date,'{"preserve":true}'::jsonb,repeat('1',64)
from (values (1,'98000000-0000-4000-8000-000000000003'::uuid),
             (2,'98000000-0000-4000-8000-000000000004'::uuid)) as sample(n,id);
insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
values ('synthetic-correction-payment','98000000-0000-4000-8000-000000000001',
        '98000000-0000-4000-8000-000000000003','paid',1000);
insert into public.payment_allocations(workspace_id,invoice_id,payment_id,kind,amount_minor)
values ('98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000003',
        'synthetic-correction-payment','payment',1000);
insert into public.portal_links(token_sha256,workspace_id,invoice_id,expires_at)
values (repeat('9',64),'98000000-0000-4000-8000-000000000001',
        '98000000-0000-4000-8000-000000000003',statement_timestamp() + interval '1 hour');

do $$ begin
  if has_function_privilege('authenticated',
    'vayad_private.record_invoice_correction(uuid,uuid,uuid,uuid,text,uuid,text,text,bigint,text)', 'execute')
    or has_table_privilege('vayad_invoice_issuer','vayad_private.invoice_corrections','insert') then
    raise exception 'Unexpected correction grants';
  end if;
end $$;

set local role vayad_invoice_issuer;
do $$ begin
  begin
    perform vayad_private.record_invoice_correction(
      '98000000-0000-4000-8000-000000000001','98000000-0000-4000-8000-000000000003',
      '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1',
      '98000000-0000-4000-8000-000000000005','credit','PHP',2000,'pricing');
    raise exception 'Unapproved correction was accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into vayad_private.workspace_issuance_releases
  (workspace_id,market,review_reference,expires_at,corrections_enabled)
values ('98000000-0000-4000-8000-000000000001','PH','Synthetic correction clearance',
        clock_timestamp() + interval '1 hour',true);

set local role vayad_invoice_issuer;
do $$
declare
  ws constant uuid := '98000000-0000-4000-8000-000000000001';
  invoice constant uuid := '98000000-0000-4000-8000-000000000003';
  unpaid constant uuid := '98000000-0000-4000-8000-000000000004';
  correction constant uuid := '98000000-0000-4000-8000-000000000005';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  session constant uuid := '92000000-0000-4000-8000-000000000001';
  first_result record;
  replay record;
begin
  begin
    perform vayad_private.record_invoice_correction(ws, invoice,
      '91000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000002','aal1',
      correction,'credit','PHP',2000,'pricing');
    raise exception 'Viewer could correct an invoice';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',correction,'credit','USD',2000,'pricing');
    raise exception 'Mismatched currency accepted';
  exception when invalid_parameter_value then null; end;
  select * into strict first_result from
    vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',correction,'credit','PHP',2000,'pricing');
  select * into strict replay from
    vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',correction,'credit','PHP',2000,'pricing');
  if (first_result.reduction_minor,first_result.outstanding_after_minor) <> (2000,7000)
     or first_result is distinct from replay then
    raise exception 'Credit balance or replay mismatch';
  end if;
  begin
    perform vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',correction,'credit','PHP',2001,'pricing');
    raise exception 'Changed correction replay accepted';
  exception when unique_violation then null; end;
  begin
    perform vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',gen_random_uuid(),'credit','PHP',7001,'pricing');
    raise exception 'Credit could exceed outstanding balance';
  exception when check_violation then null; end;
  begin
    perform vayad_private.record_invoice_correction(ws,invoice,owner,session,'aal1',gen_random_uuid(),'void','PHP',null,'duplicate');
    raise exception 'Paid invoice could be voided';
  exception when check_violation then null; end;
  if (select r.outstanding_after_minor from
      vayad_private.record_invoice_correction(ws,unpaid,owner,session,'aal1',gen_random_uuid(),'void','PHP',null,'duplicate') r) <> 0 then
    raise exception 'Void left an unpaid balance';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$
declare
  ws constant uuid := '98000000-0000-4000-8000-000000000001';
  invoice constant uuid := '98000000-0000-4000-8000-000000000003';
  balance record;
begin
  select * into strict balance from public.read_workspace_invoice_balance(ws,invoice);
  if (balance.currency,balance.issued_minor,balance.credits_minor,balance.applied_minor,balance.outstanding_minor)
    is distinct from ('PHP'::text,'10000'::text,'2000'::text,'1000'::text,'7000'::text) then
    raise exception 'Workspace balance did not reflect the immutable invoice and credit';
  end if;
  if exists (select from public.read_workspace_invoice_balance(ws, gen_random_uuid())) then
    raise exception 'Unknown invoice returned a balance';
  end if;
  begin
    perform public.read_workspace_invoice_balance(gen_random_uuid(),invoice);
    raise exception 'A workspace outside membership returned invoice data';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.audit_events where action = 'invoice.corrected') <> 2
     or not exists (select from public.invoices where id = '98000000-0000-4000-8000-000000000003'
         and total_minor = 10000 and snapshot = '{"preserve":true}'::jsonb and snapshot_sha256 = repeat('1',64))
     or not exists (select from public.invoices where id = '98000000-0000-4000-8000-000000000004'
         and lifecycle = 'void' and total_minor = 10000)
     or not exists (select from public.portal_links where token_sha256 = repeat('9',64) and revoked_at is not null) then
    raise exception 'Corrected invoice history, audit or portal revocation failed';
  end if;
  begin
    insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
      values ('synthetic-after-correction','98000000-0000-4000-8000-000000000001',
        '98000000-0000-4000-8000-000000000003','pending',1000);
    raise exception 'New collection payment admitted after correction';
  exception when check_violation then null; end;
  begin
    delete from vayad_private.invoice_corrections where id = '98000000-0000-4000-8000-000000000005';
    raise exception 'Correction ledger allowed deletion';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
