begin;

insert into auth.users(id) values
  ('81000000-0000-4000-8000-000000000001'), ('81000000-0000-4000-8000-000000000002');
insert into public.workspaces(id, name, created_by) values
  ('82000000-0000-4000-8000-000000000001', 'Collection A', '81000000-0000-4000-8000-000000000001'),
  ('82000000-0000-4000-8000-000000000002', 'Collection B', '81000000-0000-4000-8000-000000000002');
insert into public.workspace_members(workspace_id, user_id, role)
  select id, created_by, 'owner' from public.workspaces where name in ('Collection A', 'Collection B');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email) values
  ('83000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001',
   '82000000-0000-4000-8000-000000000001', 'Workspace A client', 'a@example.test'),
  ('83000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000002',
   '82000000-0000-4000-8000-000000000002', 'Workspace B client', 'b@example.test'),
  ('83000000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-000000000001',
   null, 'Private personal client', 'private@example.test');
insert into public.invoices(
  id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot,
  snapshot_sha256
) values
  ('84000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000001',
   '83000000-0000-4000-8000-000000000001', 'WORKER-A1', 'PHP', 1000, current_date-1, current_date,
   '{}', repeat('a', 64)),
  ('84000000-0000-4000-8000-000000000002', '82000000-0000-4000-8000-000000000002',
   '83000000-0000-4000-8000-000000000002', 'WORKER-B1', 'PHP', 1000, current_date-1, current_date,
   '{}', repeat('b', 64)),
  ('84000000-0000-4000-8000-000000000003', '82000000-0000-4000-8000-000000000001',
   '83000000-0000-4000-8000-000000000001', 'WORKER-A2', 'PHP', 2000, current_date-1, current_date,
   '{}', repeat('c', 64));
insert into public.email_connections(id, workspace_id, provider, sender, token_ref) values
  ('85000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000001',
   'gmail', 'owner-a@example.test', 'vault://collection-a'),
  ('85000000-0000-4000-8000-000000000002', '82000000-0000-4000-8000-000000000002',
   'outlook', 'owner-b@example.test', 'vault://collection-b');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values
  ('rv_aaaaaaaaaaaaaaaaaaaaaaaa', '82000000-0000-4000-8000-000000000001',
   '{"name":"Collection A"}', repeat('a', 64), '81000000-0000-4000-8000-000000000001'),
  ('rv_bbbbbbbbbbbbbbbbbbbbbbbb', '82000000-0000-4000-8000-000000000002',
   '{"name":"Collection B"}', repeat('b', 64), '81000000-0000-4000-8000-000000000002');
insert into public.automation_assignments(
  id, workspace_id, invoice_id, rule_version_id, connection_id, status
) values
  ('86000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000001',
   '84000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa',
   '85000000-0000-4000-8000-000000000001', 'active'),
  ('86000000-0000-4000-8000-000000000002', '82000000-0000-4000-8000-000000000002',
   '84000000-0000-4000-8000-000000000002', 'rv_bbbbbbbbbbbbbbbbbbbbbbbb',
   '85000000-0000-4000-8000-000000000002', 'paused');
insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor) values
  ('collection-partial', '82000000-0000-4000-8000-000000000001',
   '84000000-0000-4000-8000-000000000001', 'paid', 400);
insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor) values
  ('82000000-0000-4000-8000-000000000001', '84000000-0000-4000-8000-000000000001',
   'collection-partial', 'payment', 400);

insert into public.automation_jobs(
  id, workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent,
  idempotency_key, state, lease_owner, lease_until, next_attempt_at
)
select ('87000000-0000-4000-8000-00000000000' || n)::uuid, a.workspace_id,
  case when n = 3 then '84000000-0000-4000-8000-000000000003'::uuid else a.invoice_id end,
  a.id, a.rule_version_id, n, now() + (n-8) * interval '1 hour', 'synthetic',
  repeat(n::text, 64),
  case when n = 1 then 'dispatch_pending' when n = 7 then 'leased' else 'scheduled' end,
  case when n in (1, 7) then 'expired' end,
  case when n in (1, 7) then now() - interval '1 minute' end,
  case when n = 7 then now() - interval '1 hour' end
from generate_series(1, 9) n join public.automation_assignments a
  on a.id = (case when n = 7 then '86000000-0000-4000-8000-000000000002'
    else '86000000-0000-4000-8000-000000000001' end)::uuid;
insert into public.delivery_outbox(idempotency_key, workspace_id, digest, state) values
  (repeat('1', 64), '82000000-0000-4000-8000-000000000001', repeat('a', 64), 'dispatch_pending');

do $$ begin
  if exists (
    select from unnest(array['anon', 'authenticated', 'vayad_invoice_issuer',
                             'vayad_recurring_runner', 'vayad_worker']) caller
    where has_function_privilege(caller, 'vayad_private.claim_collection_job(uuid)', 'execute')
      or has_function_privilege(caller, 'vayad_private.settle_collection_job(uuid,uuid,text,text)', 'execute')
  ) then
    raise exception 'An unrelated role can execute collection operations';
  end if;
end $$;

set local role vayad_worker;
do $$ begin
  if exists (select from public.workspace_clients where workspace_id is null)
    or not exists (select from public.workspace_clients where name = 'Workspace A client') then
    raise exception 'The legacy worker did not have business-only client access';
  end if;
end $$;
reset role;

set local role vayad_collection_runner;
do $$
declare
  worker uuid := gen_random_uuid();
  job record;
  expected text;
  step int;
begin
  if has_function_privilege('vayad_private.claim_jobs(text,timestamptz,interval,int)', 'execute')
    or has_function_privilege('vayad_private.run_recurring_drafts_now()', 'execute')
    or exists (
      select from unnest(array['automation_jobs', 'workspace_clients', 'email_connections', 'payments',
                               'payment_allocations', 'client_activity', 'delivery_outbox']) relation
      where has_table_privilege('public.' || relation, 'select, insert, update')
    ) then
    raise exception 'Collection worker can bypass its private functions';
  end if;
  begin
    select * into strict job from vayad_private.claim_collection_job(worker);
    if vayad_private.settle_collection_job(worker, job.job_id, job.gate, '') <> 'unknown' then
      raise exception 'Expired dispatch could not be settled before rollback';
    end if;
    raise exception 'Simulated transaction interruption' using errcode = 'ZX001';
  exception when sqlstate 'ZX001' then
    null;
  end;
  for step in 1..8 loop
    select * into strict job from vayad_private.claim_collection_job(worker);
    if job.job_id <> ('87000000-0000-4000-8000-00000000000' || step)::uuid then
      raise exception 'Wrong job claimed at step %', step;
    end if;
    expected := case step when 1 then 'dispatch_pending' when 3 then 'invalid_link'
      when 6 then 'workflow_inactive' when 7 then 'workflow_paused'
      when 8 then 'workflow_inactive' else 'ready' end;
    if job.gate <> expected then raise exception 'Unexpected guard result at step %', step; end if;
    if step = 2 then
      if job.details->'paid_minor' is distinct from '400'::jsonb or job.details::text like '%example.test%'
        or job.details::text like '%vault://%' then
        raise exception 'The runner did not receive a scoped, minimal ledger snapshot';
      end if;
      if vayad_private.settle_collection_job(gen_random_uuid(), job.job_id, 'stop', 'else') <> 'lease_lost' then
        raise exception 'A stale owner can settle an active claim';
      end if;
    end if;
    expected := case step when 1 then 'unknown' when 2 then 'completed' when 3 then 'failed'
      when 5 then 'completed' when 7 then 'retry_scheduled' else 'skipped' end;
    if vayad_private.settle_collection_job(worker, job.job_id,
      case step when 2 then 'record_activity' when 4 then 'send_reminder' when 5 then 'stop'
        when 6 then 'record_activity'
        else job.gate end, 'else') <> expected then
      raise exception 'Unexpected settlement at step %', step;
    end if;
    if vayad_private.settle_collection_job(worker, job.job_id, 'stop', 'else') <> 'lease_lost' then
      raise exception 'A settled claim executed twice';
    end if;
  end loop;
  if exists (select from vayad_private.claim_collection_job(worker)) then
    raise exception 'A paused or future job was claimed';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.client_activity
      where invoice_id = '84000000-0000-4000-8000-000000000001') <> 6
      or exists (select from public.client_activity where invoice_id in (
        '84000000-0000-4000-8000-000000000002', '84000000-0000-4000-8000-000000000003'))
      or (select status from public.automation_assignments
          where id = '86000000-0000-4000-8000-000000000001') <> 'stopped' then
    raise exception 'Collection side effects do not match recorded outcomes';
  end if;
  if (select count(*) from public.delivery_outbox where workspace_id in (
      '82000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000002')) <> 1
    or (select state from public.delivery_outbox where idempotency_key = repeat('1', 64)) <> 'unknown' then
    raise exception 'The worker did not preserve outbound dispatch history';
  end if;
end $$;

update public.workspaces set automation_paused = true
  where id = '82000000-0000-4000-8000-000000000002';
update public.automation_assignments set status = 'active'
  where id = '86000000-0000-4000-8000-000000000002';
set local role vayad_collection_runner;
do $$
declare
  worker uuid := gen_random_uuid();
  job record;
begin
  select * into strict job from vayad_private.claim_collection_job(worker);
  if job.gate <> 'workspace_paused' or job.details is not null
    or vayad_private.settle_collection_job(worker, job.job_id, 'stop', 'else') <> 'skipped' then
    raise exception 'Collection worker ignored the database workspace pause';
  end if;
end $$;
reset role;

rollback;
