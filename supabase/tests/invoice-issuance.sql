-- Exercise the private issuance permissions and write boundaries on a disposable database.
begin;

insert into auth.users(id) values
  ('91000000-0000-4000-8000-000000000001'),
  ('91000000-0000-4000-8000-000000000002');
insert into public.workspaces(id, name, created_by) values
  ('92000000-0000-4000-8000-000000000001', 'Issuance test', '91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001', 'owner'),
  ('92000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000002', 'viewer');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email) values
  ('93000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000001',
   '92000000-0000-4000-8000-000000000001', 'Fixture client', 'client@example.test');

do $$ begin
  if exists (
    select from unnest(array['anon', 'authenticated', 'vayad_worker']) as caller(role_name)
    where has_function_privilege(role_name, 'vayad_private.lock_invoice_issuance(uuid,uuid,uuid,uuid)', 'execute')
       or has_function_privilege(role_name, 'vayad_private.persist_issued_invoice(uuid,uuid,uuid,uuid,text,bigint)', 'execute')
  ) or has_table_privilege('vayad_invoice_issuer', 'public.invoices', 'insert') then
    raise exception 'Invoice persistence grants exceed the private server contract';
  end if;
end $$;

set local role vayad_invoice_issuer;
do $$
declare
  ws constant uuid := '92000000-0000-4000-8000-000000000001';
  actor constant uuid := '91000000-0000-4000-8000-000000000001';
  viewer constant uuid := '91000000-0000-4000-8000-000000000002';
  customer constant uuid := '93000000-0000-4000-8000-000000000001';
  invoice_id constant uuid := '94000000-0000-4000-8000-000000000001';
  snapshot text := jsonb_build_object(
    'number', 'INV-0001', 'workspace_id', ws, 'client_id', customer,
    'draft', '{"currency":"PHP","issue_date":"2026-12-07","due_date":"2026-12-27"}'::jsonb,
    'totals', '{"currency":"PHP","total":"100.01"}'::jsonb, 'issued_at', '2026-12-07T09:00:00Z'
  )::text;
  issuance_state record;
begin
  begin
    perform * from vayad_private.lock_invoice_issuance(ws, customer, viewer, invoice_id);
    raise exception 'Viewer obtained issuance access';
  exception when insufficient_privilege then null; end;
  begin
    perform * from vayad_private.lock_invoice_issuance(ws, gen_random_uuid(), actor, invoice_id);
    raise exception 'Unscoped client obtained issuance access';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.persist_issued_invoice(ws, customer, actor, invoice_id, snapshot, 10000);
    raise exception 'Mismatched minor units accepted';
  exception when invalid_parameter_value then null; end;

  if vayad_private.persist_issued_invoice(ws, customer, actor, invoice_id, snapshot, 10001)
      is distinct from encode(sha256(convert_to(snapshot, 'UTF8')), 'hex') then
    raise exception 'Stored digest mismatch';
  end if;
  select * into strict issuance_state from vayad_private.lock_invoice_issuance(ws, customer, actor, invoice_id);
  if (issuance_state.existing_number, issuance_state.next_value) is distinct from ('INV-0001'::text, 2::bigint) then
    raise exception 'Existing invoice or next sequence was incorrect';
  end if;
  begin
    perform vayad_private.persist_issued_invoice(ws, customer, actor, invoice_id, snapshot, 10001);
    raise exception 'Repeated insert succeeded';
  exception when unique_violation then null; end;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.audit_events where action = 'invoice.issued'
      and detail->>'invoice_id' = '94000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Expected exactly one issuance audit event';
  end if;
  if (select total_minor from public.invoices where id = '94000000-0000-4000-8000-000000000001') is distinct from 10001::bigint then
    raise exception 'Stored amount was incorrect';
  end if;
end $$;
rollback;
