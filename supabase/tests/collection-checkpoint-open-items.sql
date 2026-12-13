-- Audit CX17: a disputed invoice, a pending payment or a proof under review is the client
-- responding, so day-7/day-30 checkpoints must not record "no client reply".
begin;
set local timezone = 'UTC';

insert into auth.users(id) values ('81300000-0000-4000-8000-000000000001');
insert into public.workspaces(id, name, created_by) values
  ('82300000-0000-4000-8000-000000000001', 'Open item checkpoints', '81300000-0000-4000-8000-000000000001');
insert into public.workspace_members(workspace_id, user_id, role)
  values ('82300000-0000-4000-8000-000000000001', '81300000-0000-4000-8000-000000000001', 'owner');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email)
  select ('83300000-0000-4000-8000-00000000000' || n)::uuid, '81300000-0000-4000-8000-000000000001',
    '82300000-0000-4000-8000-000000000001', 'Open item client ' || n, n || '@example.test'
  from generate_series(1,4) n;
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor,
  issue_date, due_date, snapshot, snapshot_sha256, disputed)
  select ('84300000-0000-4000-8000-00000000000' || n)::uuid, '82300000-0000-4000-8000-000000000001',
    ('83300000-0000-4000-8000-00000000000' || n)::uuid, 'OPEN-' || n, 'PHP', 1000,
    current_date-40, current_date-30, '{}', repeat('a',64), n = 1
  from generate_series(1,4) n;
insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor)
  values ('OPEN-2', '82300000-0000-4000-8000-000000000001', '84300000-0000-4000-8000-000000000002', 'pending', 1000);
insert into public.payment_proofs(workspace_id, invoice_id)
  values ('82300000-0000-4000-8000-000000000001', '84300000-0000-4000-8000-000000000003');

insert into public.email_connections(id, workspace_id, provider, sender, token_ref)
  values ('85300000-0000-4000-8000-000000000001','82300000-0000-4000-8000-000000000001',
    'gmail','owner@example.test','vault://synthetic');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by)
  values ('rv_dddddddddddddddddddddddd', '82300000-0000-4000-8000-000000000001',
    '{"timezone":"UTC","steps":[
      {"schedule":{"anchor":"due_date","offset_days":7},"profile_checkpoint":7},
      {"schedule":{"anchor":"due_date","offset_days":30},"profile_checkpoint":30}
    ]}', repeat('d',64), '81300000-0000-4000-8000-000000000001');
insert into public.automation_assignments(workspace_id,invoice_id,rule_version_id,connection_id)
  select workspace_id,id,'rv_dddddddddddddddddddddddd','85300000-0000-4000-8000-000000000001'
    from public.invoices where number like 'OPEN-%';
insert into public.automation_jobs(workspace_id,invoice_id,assignment_id,rule_version_id,step_index,
  run_at,local_intent,idempotency_key)
  select a.workspace_id,a.invoice_id,a.id,a.rule_version_id,n,
    i.due_date + case n when 0 then 7 else 30 end,
    ((i.due_date + case n when 0 then 7 else 30 end)::timestamptz)::text,
    encode(sha256(convert_to(a.id::text || ':' || n,'UTF8')),'hex')
  from public.automation_assignments a join public.invoices i on i.id = a.invoice_id
  cross join generate_series(0,1) n where i.number like 'OPEN-%';

set local role vayad_collection_runner;
do $$
declare
  worker uuid := gen_random_uuid();
  job record;
begin
  loop
    select * into job from vayad_private.claim_collection_job(worker);
    exit when not found;
    if job.gate = 'ready' then
      perform vayad_private.record_collection_checkpoint(worker, job.job_id);
    end if;
    perform vayad_private.settle_collection_job(worker, job.job_id, 'missed_run', '');
  end loop;
end $$;
reset role;

do $$ begin
  if exists (select from public.client_activity a join public.invoices i on i.id = a.invoice_id
             where a.kind = 'collection.no_response' and i.number in ('OPEN-1','OPEN-2','OPEN-3')) then
    raise exception 'A no-reply checkpoint was recorded for a disputed, pending or under-review invoice';
  end if;
  if (select count(*) from public.client_activity a join public.invoices i on i.id = a.invoice_id
      where a.kind = 'collection.no_response' and i.number = 'OPEN-4') <> 2 then
    raise exception 'The plain overdue invoice lost its checkpoints';
  end if;
end $$;
rollback;
