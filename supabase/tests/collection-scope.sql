begin;

insert into auth.users(id) values
  ('13000000-0000-4000-8000-000000000001'), ('13000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
  ('13100000-0000-4000-8000-000000000001','13000000-0000-4000-8000-000000000001','aal1'),
  ('13100000-0000-4000-8000-000000000002','13000000-0000-4000-8000-000000000002','aal1');
insert into public.workspaces(id,name,created_by) values
  ('13200000-0000-4000-8000-000000000001','Collect A','13000000-0000-4000-8000-000000000001'),
  ('13200000-0000-4000-8000-000000000002','Collect B','13000000-0000-4000-8000-000000000002');
insert into public.workspace_members(workspace_id,user_id,role)
  select id,created_by,'owner' from public.workspaces where name in ('Collect A','Collect B');
insert into public.workspace_clients(id,owner_id,workspace_id,name,email,opted_out)
  select ('13300000-0000-4000-8000-00000000000' || n)::uuid,
    '13000000-0000-4000-8000-000000000001','13200000-0000-4000-8000-000000000001',
    'Fixture ' || n,n || '@example.test',n=4 from generate_series(1,4) n;
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,
  issue_date,due_date,snapshot,snapshot_sha256)
  select ('13400000-0000-4000-8000-00000000000' || n)::uuid,
    '13200000-0000-4000-8000-000000000001',('13300000-0000-4000-8000-00000000000' || n)::uuid,
    'FIXTURE-' || n,'PHP',case when n=3 then 0 else 1000 end,
    '2027-01-03','2027-01-20','{}',repeat('b',64) from generate_series(1,4) n;

set local role authenticated;
select set_config('request.jwt.claim.sub','13000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims',
  '{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"13100000-0000-4000-8000-000000000001"}',true);
insert into public.invoice_folders(workspace_id,name) values
  ('13200000-0000-4000-8000-000000000001','January'),
  ('13200000-0000-4000-8000-000000000001','Fixtures');
insert into public.invoice_folder_memberships(workspace_id,folder_id,invoice_id)
  select f.workspace_id,f.id,i.id from public.invoice_folders f
  join public.invoices i using(workspace_id) where i.number like 'FIXTURE-%';
insert into public.collection_client_groups(workspace_id,name) values
  ('13200000-0000-4000-8000-000000000001','Group 1');
insert into public.collection_client_group_memberships(workspace_id,group_id,client_id)
  select g.workspace_id,g.id,c.id from public.collection_client_groups g
  join public.workspace_clients c using(workspace_id) where c.name in ('Fixture 2','Fixture 3','Fixture 4');

do $$
declare
  ws uuid := '13200000-0000-4000-8000-000000000001';
  folders uuid[] := array(select id from public.invoice_folders where workspace_id = ws);
  groups uuid[] := array(select id from public.collection_client_groups where workspace_id = ws);
  clients uuid[] := array['13300000-0000-4000-8000-000000000001']::uuid[];
  cursor_id uuid;
  got text[];
begin
  if has_column_privilege('public.invoice_folders', 'id', 'insert')
     or has_column_privilege('public.collection_client_groups', 'id', 'insert') then
    raise exception 'Caller can choose globally unique metadata IDs';
  end if;
  select array_agg(invoice_number order by invoice_id) into got
  from public.preview_collection_scope(ws,'2027-01-17',false,folders,false,clients,groups);
  if got is distinct from array['FIXTURE-1','FIXTURE-2'] then
    raise exception 'Wrong or duplicated eligible invoices: %', got;
  end if;
  select invoice_id into strict cursor_id
  from public.preview_collection_scope(ws,'2027-01-17',false,folders,false,clients,groups,null,1);
  if (select invoice_number from public.preview_collection_scope(
    ws,'2027-01-17',false,folders,false,clients,groups,cursor_id,1)) <> 'FIXTURE-2' then
    raise exception 'Wrong continuation invoice';
  end if;
  if exists (select from public.preview_collection_scope(
    ws,'2027-01-18',false,folders,false,clients,groups)) then
    raise exception 'Wrong workspace preview date matched';
  end if;
end $$;

select set_config('request.jwt.claim.sub','13000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims',
  '{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"13100000-0000-4000-8000-000000000002"}',true);
do $$ begin
  if exists (select from public.invoice_folders) or exists (select from public.collection_client_group_memberships) then
    raise exception 'Cross-tenant metadata leak';
  end if;
  begin
    perform public.preview_collection_scope('13200000-0000-4000-8000-000000000001',
      '2027-01-17',true,'{}',true,'{}','{}');
    raise exception 'Cross-tenant candidate list leak';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.invoice_folder_memberships values ('13200000-0000-4000-8000-000000000002',
      '13500000-0000-4000-8000-000000000001','13400000-0000-4000-8000-000000000001');
    raise exception 'Cross-tenant folder reference';
  exception when foreign_key_violation then null;
  end;
end $$;

rollback;
