begin;
set local timezone = 'UTC';

insert into auth.users(id) values
  ('81100000-0000-4000-8000-000000000001'), ('81100000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
  ('81200000-0000-4000-8000-000000000001','81100000-0000-4000-8000-000000000001','aal1'),
  ('81200000-0000-4000-8000-000000000002','81100000-0000-4000-8000-000000000002','aal1');
insert into public.workspaces(id, name, created_by) values
  ('82100000-0000-4000-8000-000000000001', 'Group checkpoints', '81100000-0000-4000-8000-000000000001'),
  ('82100000-0000-4000-8000-000000000002', 'Other tenant', '81100000-0000-4000-8000-000000000002');
insert into public.workspace_members(workspace_id, user_id, role)
  select id, created_by, 'owner' from public.workspaces where name in ('Group checkpoints', 'Other tenant');

insert into public.workspace_clients(id, owner_id, workspace_id, name, email)
  select ('83100000-0000-4000-8000-00000000000' || n)::uuid,
    '81100000-0000-4000-8000-000000000001', '82100000-0000-4000-8000-000000000001',
    'Synthetic client ' || n, n || '@example.test'
  from generate_series(1,4) n;
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor,
  issue_date, due_date, snapshot, snapshot_sha256)
  select ('84100000-0000-4000-8000-00000000000' || n)::uuid,
    '82100000-0000-4000-8000-000000000001', ('83100000-0000-4000-8000-00000000000' || n)::uuid,
    'GROUP-' || n, 'PHP', 1000, current_date-40, current_date-30, '{}', repeat('a',64)
  from generate_series(1,4) n;

insert into public.email_connections(id, workspace_id, provider, sender, token_ref)
  values ('85100000-0000-4000-8000-000000000001','82100000-0000-4000-8000-000000000001',
    'gmail','owner@example.test','vault://synthetic');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by)
  values ('rv_cccccccccccccccccccccccc', '82100000-0000-4000-8000-000000000001',
    '{"timezone":"UTC","steps":[
      {"schedule":{"anchor":"due_date","offset_days":7},"profile_checkpoint":7},
      {"schedule":{"anchor":"due_date","offset_days":30},"profile_checkpoint":30}
    ]}', repeat('c',64), '81100000-0000-4000-8000-000000000001');
insert into public.automation_assignments(workspace_id,invoice_id,rule_version_id,connection_id)
  select workspace_id,id,'rv_cccccccccccccccccccccccc','85100000-0000-4000-8000-000000000001'
    from public.invoices where number like 'GROUP-%';

insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor)
  select number,workspace_id,id,'paid',case number when 'GROUP-1' then 1000 else 400 end
  from public.invoices where number in ('GROUP-1','GROUP-2');
insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
  select workspace_id,invoice_id,provider_payment_id,'payment',amount_minor
  from public.payments where provider_payment_id in ('GROUP-1','GROUP-2');
insert into public.client_activity(workspace_id, client_id, invoice_id, kind, summary, source, certainty)
  select workspace_id,client_id,id,'reply.observed','Client replied','owner','owner_recorded'
  from public.invoices where number = 'GROUP-4';

insert into public.automation_jobs(workspace_id,invoice_id,assignment_id,rule_version_id,step_index,
  run_at,local_intent,idempotency_key)
  select a.workspace_id,a.invoice_id,a.id,a.rule_version_id,n,
    i.due_date + case n when 0 then 7 else 30 end,
    ((i.due_date + case n when 0 then 7 else 30 end)::timestamptz)::text,
    encode(sha256(convert_to(a.id::text || ':' || n,'UTF8')),'hex')
  from public.automation_assignments a join public.invoices i on i.id = a.invoice_id
  cross join generate_series(0,1) n where i.number like 'GROUP-%';

set local role vayad_collection_runner;
do $$
declare
  worker uuid := gen_random_uuid();
  job record;
  processed integer := 0;
begin
  if has_function_privilege('authenticated', 'vayad_private.record_collection_checkpoint(uuid,uuid)', 'execute')
     or has_function_privilege('anon', 'vayad_private.record_collection_checkpoint(uuid,uuid)', 'execute') then
    raise exception 'Public client can write checkpoint';
  end if;
  begin
    select * into strict job from vayad_private.claim_collection_job(worker);
    perform vayad_private.record_collection_checkpoint(worker, job.job_id);
    raise exception 'Simulated interrupted job' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then null;
  end;
  loop
    select * into job from vayad_private.claim_collection_job(worker);
    exit when not found;
    if job.gate <> 'ready' then raise exception 'Expected a ready job'; end if;
    begin
      perform vayad_private.record_collection_checkpoint(gen_random_uuid(), job.job_id);
      raise exception 'Wrong lease can write activity';
    exception when insufficient_privilege then null;
    end;
    perform vayad_private.record_collection_checkpoint(worker, job.job_id);
    perform vayad_private.record_collection_checkpoint(worker, job.job_id);
    if vayad_private.settle_collection_job(worker, job.job_id, 'missed_run', '') <> 'skipped' then
      raise exception 'Expected missed reminder to remain skipped';
    end if;
    processed := processed + 1;
  end loop;
  if processed <> 8 then raise exception 'Expected eight jobs, got %', processed; end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.client_activity where kind = 'collection.no_response') <> 4
    or exists (
      select from public.client_activity where kind = 'collection.no_response'
      and (data->>'invoice_number', data->>'outstanding_minor') not in (('GROUP-2','600'),('GROUP-3','1000'))
    )
    or (select count(*) from public.client_activity where kind = 'collection.no_response'
        and data->>'days_overdue_checkpoint' = '7') <> 2
    or (select count(*) from public.client_activity where kind = 'collection.no_response'
        and data->>'days_overdue_checkpoint' = '30') <> 2
    or exists (select from public.client_activity where kind = 'collection.no_response'
               and data->>'prior_delivery_confirmed' is distinct from 'false') then
    raise exception 'Profile activity did not match the payment and reply evidence';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '81100000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims',
  '{"role":"authenticated","aal":"aal1","is_anonymous":false,"session_id":"81200000-0000-4000-8000-000000000002"}', true);
do $$ begin
  if exists (select from public.client_activity where kind = 'collection.no_response') then
    raise exception 'Checkpoint leaked to another tenant';
  end if;
  begin
    perform public.read_collection_profile('82100000-0000-4000-8000-000000000001',
      '83100000-0000-4000-8000-000000000002');
    raise exception 'Profile RPC leaked to another tenant';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '81100000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims',
  '{"role":"authenticated","aal":"aal1","is_anonymous":false,"session_id":"81200000-0000-4000-8000-000000000001"}', true);
do $$
declare cursor_id bigint;
begin
  select id::bigint into strict cursor_id from public.read_collection_profile(
    '82100000-0000-4000-8000-000000000001','83100000-0000-4000-8000-000000000002',null,1);
  if (select count(*) from public.read_collection_profile(
        '82100000-0000-4000-8000-000000000001','83100000-0000-4000-8000-000000000002',cursor_id,1)) <> 1 then
    raise exception 'Expected an older checkpoint with the cursor';
  end if;
end $$;

rollback;
