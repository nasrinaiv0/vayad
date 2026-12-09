-- Committed fictional fixtures for a multi-session worker rehearsal in disposable PostgreSQL.
insert into public.workspaces(id,name,created_by) values
 ('98700000-0000-4000-8000-000000000001','Synthetic group automation','91000000-0000-4000-8000-000000000001'),
 ('98800000-0000-4000-8000-000000000001','Other workspace','91000000-0000-4000-8000-000000000002');
insert into public.workspace_members values
 ('98700000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98800000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','owner'),
 ('98700000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','admin');
insert into public.email_connections(id,workspace_id,provider,sender) values
 ('98700000-0000-4000-8000-000000000002','98700000-0000-4000-8000-000000000001','fake','sender@example.test'),
 ('98700000-0000-4000-8000-000000000003','98700000-0000-4000-8000-000000000001','gmail','sender@example.test');
insert into public.workspace_clients(id,owner_id,workspace_id,name,email) values
 ('98700000-0000-4000-8000-000000000004','91000000-0000-4000-8000-000000000001',
  '98700000-0000-4000-8000-000000000001','Synthetic client','client@example.test');
insert into public.invoice_folders(id,workspace_id,name) values
 ('98700000-0000-4000-8000-000000000005','98700000-0000-4000-8000-000000000001','Synthetic folder'),
 ('98700000-0000-4000-8000-000000000006','98700000-0000-4000-8000-000000000001','Second folder'),
 ('98800000-0000-4000-8000-000000000005','98800000-0000-4000-8000-000000000001','Other folder');
insert into public.collection_client_groups(id,workspace_id,name) values
 ('98700000-0000-4000-8000-000000000007','98700000-0000-4000-8000-000000000001','Synthetic group'),
 ('98700000-0000-4000-8000-000000000008','98700000-0000-4000-8000-000000000001','Second group');
insert into public.collection_client_group_memberships(workspace_id,group_id,client_id)
select workspace_id,id,'98700000-0000-4000-8000-000000000004' from public.collection_client_groups
  where workspace_id='98700000-0000-4000-8000-000000000001';
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,disputed,snapshot,snapshot_sha256)
select s.id::uuid,
  '98700000-0000-4000-8000-000000000001','98700000-0000-4000-8000-000000000004',s.number,'PHP',10000,
  (clock_timestamp() at time zone 'UTC')::date-3,(clock_timestamp() at time zone 'UTC')::date+s.offset_days,
  s.disputed,'{}',repeat('1',64)
from (values
  ('98700000-0000-4000-8000-000000000010','AUTO-010',3,false),
  ('98700000-0000-4000-8000-000000000011','AUTO-011',2,false),
  ('98700000-0000-4000-8000-000000000012','AUTO-012',3,true),
  ('98700000-0000-4000-8000-000000000013','AUTO-013',3,false),
  ('98700000-0000-4000-8000-000000000014','AUTO-014',3,false)
) as s(id,number,offset_days,disputed);
insert into public.invoice_folder_memberships(workspace_id,folder_id,invoice_id)
select f.workspace_id,f.id,i.id from public.invoice_folders f
  join public.invoices i on i.workspace_id=f.workspace_id where i.number <> 'AUTO-013';
insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
values ('group-pending-example','98700000-0000-4000-8000-000000000001','98700000-0000-4000-8000-000000000014','pending',10000);
insert into vayad_private.workspace_issuance_releases(workspace_id,market,review_reference,expires_at,collection_enabled)
values ('98700000-0000-4000-8000-000000000001','PH','Isolated group fixture',
        clock_timestamp()+interval '1 hour',true);

do $$ begin
  if has_function_privilege('authenticated','vayad_private.claim_group_collection_candidate()','execute')
    or has_function_privilege('vayad_group_collection_api','vayad_private.claim_group_collection_candidate()','execute')
    or has_table_privilege('vayad_collection_runner','vayad_private.group_collection_versions','select') then
    raise exception 'Collection discovery exceeded its role boundary';
  end if;
end $$;
