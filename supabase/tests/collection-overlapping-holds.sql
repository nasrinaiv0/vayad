-- Disposable database only. A group pause overlaps a dispute, a pending proof and a pending
-- payment. Group and assignment controls must agree on what may resume. Rolled back at the end.
begin;
set local time zone 'UTC';
do $$
declare
  manager uuid := gen_random_uuid();
  session uuid := gen_random_uuid();
  ws uuid := gen_random_uuid();
  client uuid := gen_random_uuid();
  sender uuid := gen_random_uuid();
  workflow uuid := gen_random_uuid();
  runner uuid := gen_random_uuid();
  version text := 'rv_' || left(replace(gen_random_uuid()::text,'-',''),24);
  definition jsonb := '{"timezone":"UTC","steps":[{}]}'::jsonb;
  names text[] := array['clear','dispute','proof','payment','manual'];
  bill uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  held uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  item record;
begin
  insert into auth.users(id) values (manager);
  insert into auth.sessions(id,user_id) values (session,manager);
  insert into public.workspaces(id,name,created_by) values (ws,'Overlapping holds',manager);
  insert into public.workspace_members values (ws,manager,'owner');
  insert into public.workspace_clients(id,owner_id,workspace_id,name,email)
    values (client,manager,ws,'Test client','client@example.test');
  insert into public.email_connections(id,workspace_id,provider,sender)
    values (sender,ws,'fake','sender@example.test');
  insert into vayad_private.workspace_issuance_releases(workspace_id,market,review_reference,authorized_at,expires_at,collection_enabled)
    values (ws,'PH','Isolated hold test',now()-interval '1 hour',now()+interval '1 hour',true);
  insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
    values (manager,'monthly',now()-interval '1 day',now()+interval '1 day');
  insert into public.automation_rule_versions(id,workspace_id,definition,digest,approved_by)
    values (version,ws,definition,repeat('b',64),manager);
  insert into vayad_private.group_collection_workflows(workspace_id,id,revision,status,active_revision)
    values (ws,workflow,1,'active',1);
  insert into vayad_private.group_collection_versions values
    (ws,workflow,1,definition,repeat('b',64),sender,true,'{}',true,'{}','{}');
  insert into vayad_private.group_collection_approvals(workspace_id,workflow_id,revision,rule_version_id,approved_by)
    values (ws,workflow,1,version,manager);
  for n in 1..5 loop
    insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
      values (bill[n],ws,client,'HOLD-0'||n,'PHP',2500,current_date,current_date+3,'{}',repeat(n::text,64));
    insert into public.automation_assignments(id,workspace_id,invoice_id,rule_version_id,connection_id)
      values (held[n],ws,bill[n],version,sender);
    insert into vayad_private.group_collection_enrollments(workspace_id,workflow_id,revision,invoice_id,assignment_id)
      values (ws,workflow,1,bill[n],held[n]);
  end loop;
  insert into public.automation_jobs(workspace_id,invoice_id,assignment_id,rule_version_id,step_index,run_at,local_intent,idempotency_key)
    values (ws,bill[1],held[1],version,0,now()-interval '10 years','test',repeat('c',64));

  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',manager,
    'is_anonymous',false,'aal','aal1','session_id',session)::text,true);

  perform vayad_private.control_group_collection(ws,manager,session,'aal1',workflow,1,'active',gen_random_uuid(),'pause');
  update public.invoices set disputed = true where id = bill[2];
  insert into public.payment_proofs(workspace_id,invoice_id) values (ws,bill[3]);
  insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
    values ('hold-'||gen_random_uuid(),ws,bill[4],'pending',500);

  -- A manager can hold one invoice for longer than the group. Repeating it is refused, and so is
  -- pausing an assignment that is already held for another reason.
  if public.control_collection_assignment(ws,held[5],gen_random_uuid(),'pause','paused') <> 'paused' then
    raise exception 'A manual hold inside a paused group failed';
  end if;
  begin
    perform public.control_collection_assignment(ws,held[5],gen_random_uuid(),'pause','paused');
    raise exception 'A manual hold was recorded twice';
  exception when check_violation then null; end;

  -- One assignment cannot restart while its group is paused. The worker would refuse the
  -- job as an invalid approval and the approved step would be lost.
  begin
    perform public.control_collection_assignment(ws,held[1],gen_random_uuid(),'resume','paused');
    raise exception 'An assignment resumed inside a paused group';
  exception when check_violation then null; end;

  -- The worker leaves the due job in place while the group is paused.
  select * into item from vayad_private.claim_collection_job(runner);
  if found and (item.gate is distinct from 'workflow_paused' or
     vayad_private.settle_collection_job(runner,item.job_id,'request_review','else') is distinct from 'scheduled')
     or (select state from public.automation_jobs where assignment_id = held[1]) <> 'scheduled' then
    raise exception 'The worker did not hold a paused group job';
  end if;

  perform vayad_private.control_group_collection(ws,manager,session,'aal1',workflow,1,'paused',gen_random_uuid(),'resume');
  if (select status from public.automation_assignments where id = held[1]) <> 'active' then
    raise exception 'A group resume did not restart a clear assignment';
  end if;
  if (select (status,stop_reason) from public.automation_assignments where id = held[5])
     is distinct from ('paused'::text,'manual pause'::text) then
    raise exception 'A group resume restarted an assignment the manager held';
  end if;
  if public.control_collection_assignment(ws,held[5],gen_random_uuid(),'resume','paused') <> 'active' then
    raise exception 'A manual hold could not be resumed after the group';
  end if;
  for n in 2..4 loop
    if (select status from public.automation_assignments where id = held[n]) <> 'paused' then
      raise exception 'A group resume restarted an assignment with a % review due', names[n];
    end if;
    begin
      perform public.control_collection_assignment(ws,held[n],gen_random_uuid(),'resume','paused');
      raise exception 'An assignment resumed with a % review due', names[n];
    exception when check_violation then null; end;
  end loop;

  -- Finishing the review never restarts collection. The manager resumes each one.
  update public.invoices set disputed = false where id = bill[2];
  update public.payment_proofs set status = 'rejected' where invoice_id = bill[3];
  update public.payments set status = 'failed' where invoice_id = bill[4];
  for n in 2..4 loop
    if (select status from public.automation_assignments where id = held[n]) <> 'paused' then
      raise exception 'Finishing the % review restarted collection', names[n];
    end if;
    if public.control_collection_assignment(ws,held[n],gen_random_uuid(),'resume','paused') <> 'active' then
      raise exception 'An explicit resume failed after the % review', names[n];
    end if;
  end loop;

  -- A lapsed plan blocks the queue. The database boundary still lets a current manager stop work.
  -- The API requires an active plan for the group route; changing that needs a separate decision.
  update vayad_private.subscription_entitlements set valid_until = now()-interval '1 hour' where owner_id = manager;
  if public.control_collection_assignment(ws,held[2],gen_random_uuid(),'stop','active') <> 'stopped' then
    raise exception 'A lapsed manager could not stop one assignment';
  end if;
  perform vayad_private.control_group_collection(ws,manager,session,'aal1',workflow,1,'active',gen_random_uuid(),'stop');
  if exists (select from public.automation_assignments where workspace_id = ws and status <> 'stopped')
     or exists (select from public.automation_jobs where workspace_id = ws and state <> 'cancelled')
     or exists (select from public.delivery_outbox where workspace_id = ws)
     or exists (select from public.payment_allocations where workspace_id = ws) then
    raise exception 'A lapsed stop left work queued or changed the ledger';
  end if;
end $$;
rollback;
