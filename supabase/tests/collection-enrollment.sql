-- Disposable synthetic approval and queue enrollment.
begin;
insert into public.workspaces(id,name,created_by)
values ('98400000-0000-4000-8000-000000000001','Synthetic collection enrollment','91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98400000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98400000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer');
insert into public.workspace_clients(id,owner_id,workspace_id,name,email)
values ('98400000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001',
        '98400000-0000-4000-8000-000000000001','Synthetic client','fixture@example.test');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
values ('98400000-0000-4000-8000-000000000003','98400000-0000-4000-8000-000000000001',
        '98400000-0000-4000-8000-000000000002','INV-0010','PHP',10000,current_date,current_date,'{}',repeat('1',64));
insert into public.email_connections(id,workspace_id,provider,sender)
values ('98400000-0000-4000-8000-000000000004','98400000-0000-4000-8000-000000000001','fake','sender@example.test');

set local role vayad_collection_enroller;
do $$
declare
  ws constant uuid := '98400000-0000-4000-8000-000000000001';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  session constant uuid := '92000000-0000-4000-8000-000000000001';
  invoice constant uuid := '98400000-0000-4000-8000-000000000003';
  connection constant uuid := '98400000-0000-4000-8000-000000000004';
  rule text;
begin
  rule := vayad_private.approve_collection_rule(ws,owner,session,'aal1','{"steps":[{},{}]}'::jsonb,repeat('1',64));
  if rule is distinct from vayad_private.approve_collection_rule(
      ws,owner,session,'aal1','{"steps":[{},{}]}'::jsonb,repeat('1',64)) then
    raise exception 'Rule approval was not idempotent';
  end if;
  begin
    perform vayad_private.approve_collection_rule(ws,'91000000-0000-4000-8000-000000000002',
      '92000000-0000-4000-8000-000000000002','aal1','{"steps":[{}]}'::jsonb,repeat('2',64));
    raise exception 'Viewer could approve a collection version';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.lock_collection_enrollment(ws,owner,session,'aal1',invoice,rule,connection);
    raise exception 'Unapproved collection scheduling was possible';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into vayad_private.workspace_issuance_releases
  (workspace_id,market,review_reference,expires_at,collection_enabled)
values ('98400000-0000-4000-8000-000000000001','PH','Synthetic enrollment clearance',
        clock_timestamp() + interval '1 hour',true);

set local role vayad_collection_enroller;
do $$
declare
  ws constant uuid := '98400000-0000-4000-8000-000000000001';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  session constant uuid := '92000000-0000-4000-8000-000000000001';
  invoice constant uuid := '98400000-0000-4000-8000-000000000003';
  connection constant uuid := '98400000-0000-4000-8000-000000000004';
  assignment constant uuid := '98400000-0000-4000-8000-000000000005';
  rule text;
  jobs jsonb := '[{"step_index":0,"run_at":"2027-01-17T01:00:00Z","local_intent":"2027-01-17T09:00:00+08:00"},
                  {"step_index":1,"run_at":"2027-01-19T01:00:00Z","local_intent":"2027-01-19T09:00:00+08:00"}]';
begin
  rule := vayad_private.approve_collection_rule(ws,owner,session,'aal1','{"steps":[{},{}]}'::jsonb,repeat('1',64));
  begin
    perform vayad_private.record_collection_enrollment(ws,owner,session,'aal1',invoice,rule,connection,assignment,
                                                        jsonb_set(jobs,'{1,step_index}','0'::jsonb));
    raise exception 'Enrollment accepted duplicate occurrences';
  exception when unique_violation then null; end;
  if vayad_private.record_collection_enrollment(ws,owner,session,'aal1',invoice,rule,connection,assignment,jobs) <> 2
    or vayad_private.record_collection_enrollment(ws,owner,session,'aal1',invoice,rule,connection,assignment,jobs) <> 2 then
    raise exception 'Enrollment did not record or replay the two approved occurrences';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.automation_assignments
      where id = '98400000-0000-4000-8000-000000000005') <> 1
    or (select count(*) from public.automation_jobs where assignment_id = '98400000-0000-4000-8000-000000000005') <> 2
    or (select count(*) from public.audit_events where workspace_id = '98400000-0000-4000-8000-000000000001'
          and action in ('rule.approve','workflow.assign')) <> 2 then
    raise exception 'Enrollment transaction left duplicate or incomplete records';
  end if;
end $$;
rollback;
