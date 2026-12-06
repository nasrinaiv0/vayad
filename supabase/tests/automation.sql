-- Automation / payments isolation tests on a disposable PostgreSQL (CI draft-isolation job).
-- Run after bootstrap.sql and all migrations. Every assertion raises on failure; the
-- transaction rolls back so the race test (automation-race.sh) starts from a clean state.
begin;
insert into auth.users(id) values
  ('a0000000-0000-4000-8000-00000000000a'), ('b0000000-0000-4000-8000-00000000000b'), ('c0000000-0000-4000-8000-00000000000c');

-- Fixture as the migration owner: workspace A (owner A, viewer C), workspace B (owner B).
insert into public.workspaces(id, name, created_by) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Workspace A', 'a0000000-0000-4000-8000-00000000000a'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Workspace B', 'b0000000-0000-4000-8000-00000000000b');
insert into public.workspace_members values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'owner'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'viewer'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'owner');
insert into public.workspace_clients(id, owner_id, workspace_id, name, email) values
  ('ca000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'Client A', 'a@example.test'),
  ('cb000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-000000000002', 'Client B', 'b@example.test');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256) values
  ('1a000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 'INV-0001', 'PHP', 2500000, '2027-01-06', '2027-01-20', '{}', repeat('a', 64)),
  ('1b000000-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'cb000000-0000-4000-8000-000000000002', 'INV-0001', 'PHP', 990000, '2027-01-06', '2027-01-20', '{}', repeat('b', 64));
insert into public.email_connections(id, workspace_id, provider, sender) values
  ('e0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'fake', 'billing@a.example.test');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values
  ('rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaa-0000-4000-8000-000000000001', '{"name":"r"}', repeat('c', 64), 'a0000000-0000-4000-8000-00000000000a');
insert into public.automation_assignments(id, workspace_id, invoice_id, rule_version_id, connection_id) values
  ('a5000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'e0000000-0000-4000-8000-00000000000a');
insert into public.automation_jobs(id, workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key) values
  ('d0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 0, '2027-01-17 01:00+00', '2027-01-17T09:00:00+08:00', repeat('1', 64)),
  ('d0000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 1, '2027-01-19 01:00+00', '2027-01-19T09:00:00+08:00', repeat('2', 64));
insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor) values
  ('pay_1', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'paid', 1000000);
insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_1', 'payment', 1000000);
insert into public.client_activity(workspace_id, client_id, invoice_id, kind, summary, source, certainty) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'payment.verified', 'Verified payment', 'provider', 'verified');

-- 1. Database invariants (as owner) -------------------------------------------------------------
do $$ begin
  begin
    insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 0, now(), 'x', repeat('1', 64));
    raise exception 'Duplicate idempotency key accepted';
  exception when unique_violation then null; end;
  begin
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_1', 'payment', 1000000);
    raise exception 'Second allocation for one provider payment accepted (double credit)';
  exception when unique_violation then null; end;
  begin
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_1', 'refund', 500);
    raise exception 'Positive refund allocation accepted';
  exception when check_violation then null; end;
  begin
    update public.automation_jobs set lease_owner = 'w1' where id = 'd0000000-0000-4000-8000-000000000001';
    raise exception 'Lease owner without expiry accepted';
  exception when check_violation then null; end;
  begin
    update public.invoices set total_minor = 1 where id = '1a000000-0000-4000-8000-000000000001';
    raise exception 'Issued snapshot amount was editable';
  exception when insufficient_privilege then null; end;
  begin
    update public.automation_rule_versions set definition = '{"name":"edited"}' where id = 'rv_aaaaaaaaaaaaaaaaaaaaaaaa';
    raise exception 'Approved rule version was editable';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.automation_assignments(workspace_id, invoice_id, rule_version_id, connection_id)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'e0000000-0000-4000-8000-00000000000a');
    raise exception 'Second open workflow for one invoice accepted';
  exception when unique_violation then null; end;
end $$;

-- 2. Owner A sees and controls only workspace A -------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-00000000000a', true);
do $$ begin
  if (select count(*) from public.invoices) <> 1 then raise exception 'Owner A sees % invoices', (select count(*) from public.invoices); end if;
  if exists (select from public.invoices where workspace_id = 'bbbbbbbb-0000-4000-8000-000000000002') then raise exception 'Cross-tenant invoice read'; end if;
  if (select count(*) from public.client_activity) <> 1 then raise exception 'Owner A activity visibility wrong'; end if;
  update public.automation_assignments set status = 'paused', stop_reason = 'owner' where id = 'a5000000-0000-4000-8000-000000000001';
  if not found then raise exception 'Owner could not pause own workflow'; end if;
  begin
    update public.automation_assignments set status = 'completed' where id = 'a5000000-0000-4000-8000-000000000001';
    raise exception 'Owner could mark a workflow completed directly';
  exception when insufficient_privilege or check_violation then null; end;
  if vayad_private.allocate_invoice_number('aaaaaaaa-0000-4000-8000-000000000001') <> 'INV-0001' then raise exception 'First number wrong'; end if;
  if vayad_private.allocate_invoice_number('aaaaaaaa-0000-4000-8000-000000000001') <> 'INV-0002' then raise exception 'Numbering not sequential'; end if;
  begin
    perform vayad_private.allocate_invoice_number('bbbbbbbb-0000-4000-8000-000000000002');
    raise exception 'Owner A allocated a number in workspace B';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_1', 'credit', 0);
    raise exception 'Browser role wrote to the payment ledger';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 2, now(), 'x', repeat('3', 64));
    raise exception 'Browser role enqueued a job';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.claim_jobs('browser', now(), interval '5 minutes', 10);
    raise exception 'Browser role could claim worker jobs';
  exception when insufficient_privilege then null; end;
end $$;

-- 3. Owner B is isolated from workspace A -------------------------------------------------------
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000b', true);
do $$ begin
  if exists (select from public.invoices where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001') then raise exception 'B read A invoices'; end if;
  if exists (select from public.automation_jobs) then raise exception 'B read A jobs'; end if;
  if exists (select from public.payments) or exists (select from public.payment_allocations) then raise exception 'B read A payments'; end if;
  if exists (select from public.client_activity) then raise exception 'B read A activity'; end if;
  update public.automation_assignments set status = 'stopped' where id = 'a5000000-0000-4000-8000-000000000001';
  if found then raise exception 'B changed A workflow'; end if;
  update public.workspaces set automation_paused = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if found then raise exception 'B paused A workspace'; end if;
end $$;

-- 4. Viewer C reads workspace A but cannot change it --------------------------------------------
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-00000000000c', true);
do $$ begin
  if (select count(*) from public.invoices) <> 1 then raise exception 'Viewer cannot read own workspace'; end if;
  update public.automation_assignments set status = 'active' where id = 'a5000000-0000-4000-8000-000000000001';
  if found then raise exception 'Viewer changed a workflow'; end if;
  update public.workspaces set automation_paused = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if found then raise exception 'Viewer paused the workspace'; end if;
  begin
    perform vayad_private.allocate_invoice_number('aaaaaaaa-0000-4000-8000-000000000001');
    raise exception 'Viewer allocated an invoice number';
  exception when insufficient_privilege then null; end;
end $$;

-- 5. Anonymous has no access at all ---------------------------------------------------------------
set local role anon;
do $$ begin
  begin perform 1 from public.invoices; raise exception 'Anonymous read invoices';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.payment_allocations; raise exception 'Anonymous read the ledger';
  exception when insufficient_privilege then null; end;
end $$;

-- 6. Worker holds jobs of paused workflows, claims due jobs once and recovers expired leases ------
reset role;
set local role vayad_worker;
do $$
declare first_id uuid; second_id uuid; recovered text;
begin
  -- Owner A paused the workflow in section 2: its due jobs are held, not claimed or skipped.
  if exists (select from vayad_private.claim_jobs('w0', '2027-01-20 00:00+00', interval '5 minutes', 10)) then
    raise exception 'Worker claimed a job of a paused workflow';
  end if;
  update public.automation_assignments set status = 'active', stop_reason = '' where id = 'a5000000-0000-4000-8000-000000000001';
  select id into first_id from vayad_private.claim_jobs('w1', '2027-01-20 00:00+00', interval '5 minutes', 1);
  select id into second_id from vayad_private.claim_jobs('w2', '2027-01-20 00:00+00', interval '5 minutes', 1);
  if first_id is null or second_id is null or first_id = second_id then raise exception 'Workers claimed the same job (% / %)', first_id, second_id; end if;
  if exists (select from vayad_private.claim_jobs('w3', '2027-01-20 00:01+00', interval '5 minutes', 10)) then
    raise exception 'A leased job was claimed again before its lease expired';
  end if;
  select reason into recovered from vayad_private.claim_jobs('w3', '2027-01-20 00:10+00', interval '5 minutes', 1);
  if recovered is distinct from 'lease recovered' then raise exception 'Expired lease was not recovered (%)', recovered; end if;
end $$;
rollback;
