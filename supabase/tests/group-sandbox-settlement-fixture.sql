-- A second fictional group invoice with three future jobs and one pending dispatch.
begin;
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
values ('98700000-0000-4000-8000-000000000020','98700000-0000-4000-8000-000000000001',
        '98700000-0000-4000-8000-000000000004','AUTO-020','PHP',30000,current_date-1,current_date+2,
        '{}',repeat('f',64));
insert into vayad_private.group_collection_workflows(workspace_id,id,revision,status,active_revision)
values ('98700000-0000-4000-8000-000000000001','98700000-0000-4000-8000-000000000021',1,'active',1);
insert into vayad_private.group_collection_versions
select v.workspace_id,'98700000-0000-4000-8000-000000000021',1,v.definition,v.digest,v.connection_id,
       v.all_folders,v.folder_ids,v.all_clients,v.client_ids,v.group_ids
from vayad_private.group_collection_versions v
where v.workflow_id='98700000-0000-4000-8000-000000000015' and v.revision=2;
insert into vayad_private.group_collection_approvals(workspace_id,workflow_id,revision,rule_version_id,approved_by)
select a.workspace_id,'98700000-0000-4000-8000-000000000021',1,a.rule_version_id,a.approved_by
  from vayad_private.group_collection_approvals a where a.workflow_id='98700000-0000-4000-8000-000000000015'
    and a.revision=2;
select vayad_private.insert_collection_schedule(a.workspace_id,a.approved_by,
  '98700000-0000-4000-8000-000000000020',a.rule_version_id,'98700000-0000-4000-8000-000000000002',
  '98700000-0000-4000-8000-000000000022',
  (select jsonb_agg(jsonb_build_object('step_index',j.step_index,'run_at',at_time,'local_intent',at_time::text))
    from generate_series(0,3) j(step_index)
    cross join lateral (select statement_timestamp()+make_interval(days=>j.step_index+1) as at_time) time))
  from vayad_private.group_collection_approvals a where a.workflow_id='98700000-0000-4000-8000-000000000021';
insert into vayad_private.group_collection_enrollments values
 ('98700000-0000-4000-8000-000000000001','98700000-0000-4000-8000-000000000021',1,
  '98700000-0000-4000-8000-000000000020','98700000-0000-4000-8000-000000000022');
update public.automation_jobs set state='dispatch_pending',lease_owner='previous-worker',
  lease_until=statement_timestamp()+interval '1 hour'
where invoice_id='98700000-0000-4000-8000-000000000020' and step_index=0;
insert into public.delivery_outbox(idempotency_key,workspace_id,digest,state)
select idempotency_key,workspace_id,repeat('a',64),'dispatch_pending' from public.automation_jobs
 where invoice_id='98700000-0000-4000-8000-000000000020' and step_index=0;
insert into public.portal_links(token_sha256,workspace_id,invoice_id,request_id,created_at,expires_at)
values (encode(sha256(convert_to('group-settlement-fixture-portal','UTF8')),'hex'),'98700000-0000-4000-8000-000000000001','98700000-0000-4000-8000-000000000020',
   '98700000-0000-4000-8000-000000000023',clock_timestamp()-interval '1 minute',
    clock_timestamp()+interval '30 minutes');
update vayad_private.workspace_issuance_releases set portal_enabled=true
 where workspace_id='98700000-0000-4000-8000-000000000001';
insert into vayad_private.group_sandbox_merchants values
 ('98700000-0000-4000-8000-000000000001','paymongo-sandbox','fixture-paymongo-merchant'),
 ('98700000-0000-4000-8000-000000000001','maya-sandbox','fixture-maya-merchant'),
 ('98800000-0000-4000-8000-000000000001','paymongo-sandbox','other-paymongo-merchant');
select vayad_private.register_group_sandbox_checkout('98700000-0000-4000-8000-000000000001',
  'paymongo-sandbox','cs_fixture','ORDER-fixture',encode(sha256(convert_to('group-settlement-fixture-portal','UTF8')),'hex'),20000);
select vayad_private.register_group_sandbox_checkout('98700000-0000-4000-8000-000000000001',
  'maya-sandbox','98200000-0000-4000-8000-000000000001','synthetic-ref',encode(sha256(convert_to('group-settlement-fixture-portal','UTF8')),'hex'),20000);
update public.portal_links set expires_at = clock_timestamp() - interval '1 second'
  where token_sha256 = encode(sha256(convert_to('group-settlement-fixture-portal','UTF8')),'hex');
commit;
