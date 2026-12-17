-- Disposable database only. Use two managers so a second subscription cannot
-- authorize a different manager's group schedule. All rows are rolled back.
begin;
set local time zone 'UTC';
do $$
declare
  manager uuid := gen_random_uuid();
  colleague uuid := gen_random_uuid();
  ws uuid := gen_random_uuid();
  client uuid := gen_random_uuid();
  invoice uuid := gen_random_uuid();
  direct_invoice uuid := gen_random_uuid();
  sender uuid := gen_random_uuid();
  workflow uuid := gen_random_uuid();
  runner uuid := gen_random_uuid();
  version text := 'rv_' || left(replace(gen_random_uuid()::text,'-',''),24);
  definition jsonb := '{"timezone":"UTC","steps":[{}]}'::jsonb;
  jobs jsonb := jsonb_build_array(jsonb_build_object('step_index',0,
    'run_at', now() - interval '1 minute','local_intent',(now() - interval '1 minute')::text));
  item record;
begin
  perform set_config('vayad.plan_test_ws',ws::text,true);
  insert into auth.users(id) values (manager),(colleague);
  insert into public.workspaces(id,name,created_by) values (ws,'Plan test',manager);
  insert into public.workspace_members values (ws,manager,'owner'),(ws,colleague,'admin');
  insert into public.workspace_clients(id,owner_id,workspace_id,name,email)
    values (client,manager,ws,'Test client','client@example.test');
  insert into public.email_connections(id,workspace_id,provider,sender)
    values (sender,ws,'fake','sender@example.test');
  insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
    values (invoice,ws,client,'PLAN-01','PHP',2500,current_date,current_date+3,'{}',repeat('1',64)),
           (direct_invoice,ws,client,'PLAN-02','PHP',1500,current_date,current_date+1,'{}',repeat('2',64));
  insert into vayad_private.workspace_issuance_releases(workspace_id,market,review_reference,authorized_at,expires_at,collection_enabled)
    values (ws,'PH','Isolated plan test',now()-interval '1 hour',now()+interval '1 hour',true);
  -- The same immutable definition can be reused by a different approver.
  insert into public.automation_rule_versions(id,workspace_id,definition,digest,approved_by)
    values (version,ws,definition,repeat('a',64),colleague);
  insert into vayad_private.group_collection_workflows(workspace_id,id,revision,status,active_revision)
    values (ws,workflow,1,'active',1);
  insert into vayad_private.group_collection_versions values
    (ws,workflow,1,definition,repeat('a',64),sender,true,'{}',true,'{}','{}');
  insert into vayad_private.group_collection_approvals(workspace_id,workflow_id,revision,rule_version_id,approved_by)
    values (ws,workflow,1,version,manager);
  insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until) values
    (colleague,'monthly',now()-interval '2 days',now()+interval '1 day');
  if exists (select from vayad_private.claim_group_collection_candidate() where invoice_id=invoice) then
    raise exception 'A different member funded the group approval';
  end if;
  insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until) values
    (manager,'annual',now()-interval '2 days',now()-interval '1 day');
  if exists (select from vayad_private.claim_group_collection_candidate() where invoice_id=invoice) then
    raise exception 'An expired plan allowed discovery';
  end if;
  update vayad_private.subscription_entitlements set valid_until=now()+interval '1 day' where owner_id=manager;
  if not exists (select from vayad_private.claim_group_collection_candidate() where invoice_id=invoice) then
    raise exception 'Paid group is missing';
  end if;
  update vayad_private.subscription_entitlements set revoked_at=now() where owner_id=manager;
  if vayad_private.finish_group_collection_candidate(ws,workflow,1,invoice,jobs) is distinct from 0 then
    raise exception 'A revoked plan enrolled a new invoice';
  end if;
  update vayad_private.subscription_entitlements set revoked_at=null where owner_id=manager;
  if vayad_private.finish_group_collection_candidate(ws,workflow,1,invoice,jobs) is distinct from 1 then
    raise exception 'Paid enrollment failed';
  end if;
  -- Verify effective worker permissions on the final schema, without consuming the job.
  begin
    set local role vayad_collection_runner;
    select * into strict item from vayad_private.claim_collection_job(runner);
    if current_user <> 'vayad_collection_runner' or item.gate is distinct from 'ready' or item.details is null then
      raise exception 'Paid group approval blocked for the collection runner';
    end if;
    raise exception 'Undo worker claim' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then null;
  end;
  -- A later revocation must withhold the rule and its financial facts. The
  -- settlement fence must reject an optimistic decision from an older worker.
  update vayad_private.subscription_entitlements set revoked_at=now() where owner_id=manager;
  select * into strict item from vayad_private.claim_collection_job(runner);
  if item.gate is distinct from 'invalid_approval' or item.details is not null or
     vayad_private.settle_collection_job(runner,item.job_id,'record_activity','else') is distinct from 'failed' then
    raise exception 'The queued group job ignored the revoked plan';
  end if;
  perform vayad_private.insert_collection_schedule(ws,colleague,direct_invoice,version,sender,gen_random_uuid(),jobs);
  -- The direct rule holder is still paid. A rolled-back claim must be recoverable.
  begin
    set local role vayad_collection_runner;
    select * into strict item from vayad_private.claim_collection_job(runner);
    if item.gate is distinct from 'ready' or item.details is null then
      raise exception 'Paid direct approval blocked';
    end if;
    raise exception 'Release synthetic claim' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then null;
  end;
  update vayad_private.subscription_entitlements set valid_until=now()-interval '1 hour' where owner_id=colleague;
  select * into strict item from vayad_private.claim_collection_job(runner);
  if item.gate is distinct from 'invalid_approval' or item.details is not null or
     vayad_private.settle_collection_job(runner,item.job_id,'record_activity','else') is distinct from 'failed' then
    raise exception 'An expired direct approval executed';
  end if;
  if (select count(*) from public.automation_jobs where workspace_id=ws and state='failed') <> 2 or
     exists (select from public.delivery_outbox where workspace_id=ws) or
     exists (select from public.payment_allocations where workspace_id=ws) then
    raise exception 'Unexpected queue, delivery or payment effects';
  end if;
end $$;
set local role vayad_worker;
do $$
declare ws uuid := current_setting('vayad.plan_test_ws')::uuid;
begin
  if exists (select from public.automation_jobs where workspace_id=ws)
      or exists (select from public.automation_assignments where workspace_id=ws) then
    raise exception 'A legacy worker could process an expired or grouped assignment';
  end if;
  if has_function_privilege('authenticated','vayad_private.legacy_collection_plan(uuid,text)','execute')
      or has_function_privilege('vayad_collection_runner','vayad_private.collection_plan_active(uuid)','execute')
      or has_table_privilege('vayad_worker','vayad_private.subscription_entitlements','select') then
    raise exception 'Collection plan enforcement expanded access';
  end if;
end $$;
rollback;
