-- Synthetic workflow transitions through the same Supabase RPC clients will use.
begin;

insert into public.workspaces(id,name,created_by)
values ('98200000-0000-4000-8000-000000000001','Synthetic collection','91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98200000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98200000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email)
values ('98200000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001',
        '98200000-0000-4000-8000-000000000001','Synthetic client','fixture@example.test');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
values ('98200000-0000-4000-8000-000000000003','98200000-0000-4000-8000-000000000001',
        '98200000-0000-4000-8000-000000000002','INV-0010','PHP',10000,current_date,current_date,'{}',repeat('1',64));
insert into public.automation_rule_versions(id,workspace_id,definition,digest,approved_by)
values ('rv_0123456789abcdefabcdef12','98200000-0000-4000-8000-000000000001','{}',repeat('2',64),
        '91000000-0000-4000-8000-000000000001');
insert into public.email_connections(id,workspace_id,provider,sender)
values ('98200000-0000-4000-8000-000000000004','98200000-0000-4000-8000-000000000001','fake','sender@example.test');
insert into public.automation_assignments(id,workspace_id,invoice_id,rule_version_id,connection_id)
values ('98200000-0000-4000-8000-000000000005','98200000-0000-4000-8000-000000000001',
        '98200000-0000-4000-8000-000000000003','rv_0123456789abcdefabcdef12','98200000-0000-4000-8000-000000000004');
insert into public.automation_jobs(id,workspace_id,invoice_id,assignment_id,rule_version_id,step_index,run_at,
                                   local_intent,idempotency_key,state)
select id,'98200000-0000-4000-8000-000000000001','98200000-0000-4000-8000-000000000003',
       '98200000-0000-4000-8000-000000000005','rv_0123456789abcdefabcdef12',n,now(),'test',repeat(n::text,64),state
from (values (3,'98200000-0000-4000-8000-000000000006'::uuid,'scheduled'),
             (4,'98200000-0000-4000-8000-000000000007'::uuid,'unknown')) AS test(n,id,state);

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  begin
    perform public.control_collection_assignment('98200000-0000-4000-8000-000000000001',
      '98200000-0000-4000-8000-000000000005',gen_random_uuid(),'pause','active');
    raise exception 'Viewer could pause collection';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000001"}',true);
do $$
declare
  ws constant uuid := '98200000-0000-4000-8000-000000000001';
  assignment constant uuid := '98200000-0000-4000-8000-000000000005';
  pause_id constant uuid := '98200000-0000-4000-8000-000000000008';
begin
  begin
    update public.automation_assignments set status = 'paused' where id = assignment;
    raise exception 'Direct browser update bypassed audited controls';
  exception when insufficient_privilege then null; end;
  if public.control_collection_assignment(ws,assignment,pause_id,'pause','active') <> 'paused'
    or public.control_collection_assignment(ws,assignment,pause_id,'pause','active') <> 'paused' then
    raise exception 'Pause or idempotent replay failed';
  end if;
  begin
    perform public.control_collection_assignment(ws,assignment,pause_id,'stop','paused');
    raise exception 'Reused command could change assignment';
  exception when unique_violation then null; end;
  begin
    perform public.control_collection_assignment(ws,assignment,gen_random_uuid(),'resume','paused');
    raise exception 'Unknown dispatch did not block automatic resumption';
  exception when check_violation then null; end;
end $$;
reset role;

update public.automation_jobs set state = 'delivered' where id = '98200000-0000-4000-8000-000000000007';
set local role authenticated;
do $$
declare
  ws constant uuid := '98200000-0000-4000-8000-000000000001';
  assignment constant uuid := '98200000-0000-4000-8000-000000000005';
begin
  if public.control_collection_assignment(ws,assignment,gen_random_uuid(),'resume','paused') <> 'active'
    or public.control_collection_assignment(ws,assignment,gen_random_uuid(),'stop','active') <> 'stopped' then
    raise exception 'Verified resume or stop failed';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.audit_events where action = 'automation.control') <> 3
    or (select state from public.automation_jobs where id = '98200000-0000-4000-8000-000000000006') <> 'cancelled'
    or (select state from public.automation_jobs where id = '98200000-0000-4000-8000-000000000007') <> 'delivered' then
    raise exception 'Collection control audit or job preservation failed';
  end if;
end $$;
rollback;
