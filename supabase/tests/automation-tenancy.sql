-- Tenant isolation on a disposable PostgreSQL (CI draft-isolation job), after automation.sql.
-- Covers malicious workspace identifiers, membership revocation and role changes, missing or
-- forged identity, workspace creation, numbering past 9999 and the append-only ledger.
-- Every assertion raises on failure; the transaction rolls back.
begin;
insert into auth.users(id) values
  ('a0000000-0000-4000-8000-00000000000a'), ('b0000000-0000-4000-8000-00000000000b'),
  ('c0000000-0000-4000-8000-00000000000c'), ('d0000000-0000-4000-8000-00000000000d'),
  ('e0000000-0000-4000-8000-00000000000e');

-- Workspace A: owner A, viewer C, admin D. Workspace B: owner B. E belongs to nothing.
insert into public.workspaces(id, name, created_by) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Workspace A', 'a0000000-0000-4000-8000-00000000000a'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'Workspace B', 'b0000000-0000-4000-8000-00000000000b');
insert into public.workspace_members values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'owner'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000c', 'viewer'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-00000000000d', 'admin'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'owner');
-- cd is a workspace A client whose row was created by admin D; dd is D's personal client.
insert into public.workspace_clients(id, owner_id, workspace_id, name, email) values
  ('ca000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'Client A', 'a@example.test'),
  ('cb000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-000000000002', 'Client B', 'b@example.test'),
  ('cd000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-00000000000d', 'aaaaaaaa-0000-4000-8000-000000000001', 'Client via D', 'd@example.test'),
  ('dd000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-00000000000d', null, 'Personal of D', '');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256) values
  ('1a000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 'INV-0001', 'PHP', 2500000, '2027-01-06', '2027-01-20', '{}', repeat('a', 64)),
  ('1a000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 'INV-0004', 'PHP', 1250000, '2027-01-06', '2027-01-20', '{}', repeat('a', 64)),
  ('1b000000-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'cb000000-0000-4000-8000-000000000002', 'INV-0001', 'PHP', 990000, '2027-01-06', '2027-01-20', '{}', repeat('b', 64));
insert into public.email_connections(id, workspace_id, provider, sender) values
  ('e0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'fake', 'billing@a.example.test'),
  ('e0000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-000000000002', 'fake', 'billing@b.example.test');
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values
  ('rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaaa-0000-4000-8000-000000000001', '{}', repeat('c', 64), 'a0000000-0000-4000-8000-00000000000a'),
  ('rv_bbbbbbbbbbbbbbbbbbbbbbbb', 'bbbbbbbb-0000-4000-8000-000000000002', '{}', repeat('d', 64), 'b0000000-0000-4000-8000-00000000000b');
insert into public.automation_assignments(id, workspace_id, invoice_id, rule_version_id, connection_id) values
  ('a5000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'e0000000-0000-4000-8000-00000000000a');
insert into public.automation_jobs(id, workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key) values
  ('d0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 0, '2027-01-17 01:00+00', '2027-01-17T09:00:00+08:00', repeat('1', 64));
insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor) values
  ('pay_a', 'aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'paid', 1000000);
insert into public.invoice_sequences(workspace_id, next_value) values ('bbbbbbbb-0000-4000-8000-000000000002', 9999);

-- 1. Invariants that hold even for the table owner --------------------------------------------
do $$ begin
  begin
    insert into public.workspaces(name, created_by) values (E'Evil\nBcc: x@example.test', 'a0000000-0000-4000-8000-00000000000a');
    raise exception 'Workspace name with a line break accepted (mail header injection)';
  exception when check_violation then null; end;
  begin
    insert into public.workspace_clients(owner_id, workspace_id, name, email) values
      ('a0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-000000000001', 'Client', E'x@example.test\r\nBcc: y@example.test');
    raise exception 'Client email with a line break accepted';
  exception when check_violation then null; end;
  begin
    insert into public.invoices(workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000002', 'INV-0002', 'PHP', 1, '2027-01-06', '2027-01-20', '{}', repeat('e', 64));
    raise exception 'Invoice in workspace A billed a client of workspace B';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.invoices(workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'dd000000-0000-4000-8000-000000000004', 'INV-0003', 'PHP', 1, '2027-01-06', '2027-01-20', '{}', repeat('e', 64));
    raise exception 'Invoice in workspace A billed a personal client outside the workspace';
  exception when foreign_key_violation then null; end;
  begin
    delete from public.invoices where id = '1b000000-0000-4000-8000-000000000002';
    raise exception 'Issued invoice was deleted';
  exception when insufficient_privilege then null; end;
  update public.invoices set lifecycle = 'void' where id = '1b000000-0000-4000-8000-000000000002';
  begin
    update public.invoices set lifecycle = 'issued' where id = '1b000000-0000-4000-8000-000000000002';
    raise exception 'Void invoice was reinstated';
  exception when insufficient_privilege then null; end;
end $$;

-- 2. The worker cannot link rows across workspaces or rewrite the ledger -----------------------
set local role vayad_worker;
do $$ begin
  begin
    insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key)
    values ('bbbbbbbb-0000-4000-8000-000000000002', '1a000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 1, now(), 'x', repeat('2', 64));
    raise exception 'Job in workspace B points at workspace A records';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.automation_jobs(workspace_id, invoice_id, assignment_id, rule_version_id, step_index, run_at, local_intent, idempotency_key)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1b000000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000001', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 1, now(), 'x', repeat('3', 64));
    raise exception 'Job in workspace A targets an invoice of workspace B';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.automation_assignments(workspace_id, invoice_id, rule_version_id, connection_id)
    values ('bbbbbbbb-0000-4000-8000-000000000002', '1b000000-0000-4000-8000-000000000002', 'rv_aaaaaaaaaaaaaaaaaaaaaaaa', 'e0000000-0000-4000-8000-00000000000a');
    raise exception 'Workspace B workflow used workspace A rule and mailbox';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.automation_assignments(workspace_id, invoice_id, rule_version_id, connection_id)
    values ('bbbbbbbb-0000-4000-8000-000000000002', '1b000000-0000-4000-8000-000000000002', 'rv_bbbbbbbbbbbbbbbbbbbbbbbb', 'e0000000-0000-4000-8000-00000000000a');
    raise exception 'Workspace B workflow sends from workspace A mailbox';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.payments(provider_payment_id, workspace_id, invoice_id, status, amount_minor)
    values ('pay_x', 'bbbbbbbb-0000-4000-8000-000000000002', '1a000000-0000-4000-8000-000000000001', 'paid', 1);
    raise exception 'Workspace B payment credited a workspace A invoice';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('bbbbbbbb-0000-4000-8000-000000000002', '1b000000-0000-4000-8000-000000000002', 'pay_a', 'payment', 1);
    raise exception 'Workspace A payment allocated to a workspace B invoice';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
    values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000003', 'pay_a', 'refund', -1);
    raise exception 'Refund applied to a different invoice in the same workspace';
  exception when foreign_key_violation then null; end;
  begin
    update public.payments set invoice_id = '1a000000-0000-4000-8000-000000000003'
    where provider_payment_id = 'pay_a';
    raise exception 'Worker reassigned a payment to another invoice';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.portal_links(token_sha256, workspace_id, invoice_id, expires_at)
    values (repeat('9', 64), 'bbbbbbbb-0000-4000-8000-000000000002', '1a000000-0000-4000-8000-000000000001', now() + interval '1 day');
    raise exception 'Workspace B portal link exposes a workspace A invoice';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.payment_proofs(workspace_id, invoice_id) values ('bbbbbbbb-0000-4000-8000-000000000002', '1a000000-0000-4000-8000-000000000001');
    raise exception 'Workspace B proof attached to a workspace A invoice';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.client_activity(workspace_id, client_id, kind, summary, source, certainty)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000002', 'reminder.sent', 'x', 'system', 'observed');
    raise exception 'Workspace A activity written to a workspace B client';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.client_activity(workspace_id, client_id, invoice_id, kind, summary, source, certainty)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', '1b000000-0000-4000-8000-000000000002', 'reminder.sent', 'x', 'system', 'observed');
    raise exception 'Workspace A activity references a workspace B invoice';
  exception when foreign_key_violation then null; end;
  begin
    insert into public.delivery_outbox(idempotency_key, workspace_id, digest, state)
    values (repeat('1', 64), 'bbbbbbbb-0000-4000-8000-000000000002', repeat('f', 64), 'pending');
    raise exception 'Workspace B outbox entry claims a workspace A job';
  exception when foreign_key_violation then null; end;

  -- Provider events are deduplicated globally, whichever workspace a replay names.
  insert into public.payment_events(provider, event_id, workspace_id, type, outcome)
  values ('fake', 'evt_1', 'aaaaaaaa-0000-4000-8000-000000000001', 'payment.paid', 'applied');
  begin
    insert into public.payment_events(provider, event_id, workspace_id, type, outcome)
    values ('fake', 'evt_1', 'bbbbbbbb-0000-4000-8000-000000000002', 'payment.paid', 'applied');
    raise exception 'Replayed provider event accepted under another workspace';
  exception when unique_violation then null; end;

  -- The ledger is append-only: corrections are new rows, never edits.
  insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
  values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_a', 'payment', 1000000);
  insert into public.payment_allocations(workspace_id, invoice_id, payment_id, kind, amount_minor)
  values ('aaaaaaaa-0000-4000-8000-000000000001', '1a000000-0000-4000-8000-000000000001', 'pay_a', 'refund', -1000000);
  update public.payments set status = 'refunded' where provider_payment_id = 'pay_a';
  if not found then raise exception 'Worker could not update payment status'; end if;
  begin
    update public.payment_allocations set amount_minor = 1 where payment_id = 'pay_a';
    raise exception 'Worker edited a ledger entry';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.payment_allocations where payment_id = 'pay_a';
    raise exception 'Worker deleted a ledger entry';
  exception when insufficient_privilege then null; end;
  begin
    update public.invoices set total_minor = 1 where id = '1a000000-0000-4000-8000-000000000001';
    raise exception 'Worker changed an issued total';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.invoices(workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000001', 'INV-0009', 'PHP', 1, '2027-01-06', '2027-01-20', '{}', repeat('e', 64));
    raise exception 'Worker issued an invoice';
  exception when insufficient_privilege then null; end;
  begin
    update public.workspace_members set role = 'owner' where user_id = 'c0000000-0000-4000-8000-00000000000c';
    raise exception 'Worker changed a membership role';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.automation_rule_versions where id = 'rv_aaaaaaaaaaaaaaaaaaaaaaaa';
    raise exception 'Worker deleted an approved rule version';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 3. Missing, expired or forged identity sees nothing ------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
  if exists (select from public.workspaces) or exists (select from public.invoices)
     or exists (select from public.workspace_clients) or exists (select from public.automation_jobs)
     or exists (select from public.payments) then
    raise exception 'A session without a subject read workspace data';
  end if;
  begin
    perform vayad_private.allocate_invoice_number('aaaaaaaa-0000-4000-8000-000000000001');
    raise exception 'A session without a subject allocated a number';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.create_workspace('Ghost');
    raise exception 'A session without a subject created a workspace';
  exception when insufficient_privilege then null; end;
end $$;
-- A subject that is not a member (a deleted or unknown account) sees nothing either.
select set_config('request.jwt.claim.sub', 'f0000000-0000-4000-8000-00000000000f', true);
do $$ begin
  if exists (select from public.workspaces) or exists (select from public.invoices) then
    raise exception 'Unknown subject read workspace data';
  end if;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-00000000000a', true);
do $$ begin
  begin perform 1 from public.workspace_clients; raise exception 'Anonymous role with a forged subject read clients';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.workspaces; raise exception 'Anonymous role with a forged subject read workspaces';
  exception when insufficient_privilege then null; end;
  begin perform vayad_private.allocate_invoice_number('aaaaaaaa-0000-4000-8000-000000000001');
    raise exception 'Anonymous role allocated a number';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 4. Workspace creation makes the caller its owner; nobody can create one for someone else ---
set local role authenticated;
select set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-00000000000e', true);
do $$
declare ws uuid;
begin
  begin
    insert into public.workspaces(name, created_by) values ('Direct', 'e0000000-0000-4000-8000-00000000000e');
    raise exception 'Workspace created without an owner membership';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.create_workspace(E'Line\nbreak');
    raise exception 'Workspace name with a line break accepted';
  exception when check_violation then null; end;
  begin
    perform vayad_private.create_workspace('Studio E', 'Mars/Olympus');
    raise exception 'Unknown time zone accepted';
  exception when invalid_parameter_value then null; end;
  ws := vayad_private.create_workspace('Studio E', 'Asia/Manila');
  if not exists (select from public.workspaces where id = ws and created_by = 'e0000000-0000-4000-8000-00000000000e') then
    raise exception 'Creator cannot read the new workspace';
  end if;
  if not exists (select from public.workspace_members where workspace_id = ws and user_id = 'e0000000-0000-4000-8000-00000000000e' and role = 'owner') then
    raise exception 'Creator is not the owner of the new workspace';
  end if;
  if (select count(*) from public.workspaces) <> 1 then raise exception 'Creator sees other workspaces'; end if;
  if vayad_private.allocate_invoice_number(ws) <> 'INV-0001' then raise exception 'New workspace numbering wrong'; end if;
end $$;

-- 5. Numbering keeps every digit past 9999 -----------------------------------------------------
select set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000b', true);
do $$ begin
  if vayad_private.allocate_invoice_number('bbbbbbbb-0000-4000-8000-000000000002') <> 'INV-9999' then raise exception 'INV-9999 wrong'; end if;
  if vayad_private.allocate_invoice_number('bbbbbbbb-0000-4000-8000-000000000002') <> 'INV-10000' then raise exception 'Number after 9999 truncated'; end if;
end $$;

-- 6. Role changes and revocation take effect on the next statement -----------------------------
select set_config('request.jwt.claim.sub', 'd0000000-0000-4000-8000-00000000000d', true);
do $$ begin
  update public.workspaces set automation_paused = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if not found then raise exception 'Admin could not pause the workspace'; end if;
  if (select count(*) from public.workspace_clients where workspace_id is not null) <> 2 then raise exception 'Admin cannot read workspace clients'; end if;
end $$;
reset role;
update public.workspace_members set role = 'viewer' where user_id = 'd0000000-0000-4000-8000-00000000000d';
set local role authenticated;
do $$ begin
  update public.workspaces set automation_paused = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if found then raise exception 'Demoted admin still paused the workspace'; end if;
  update public.workspace_clients set name = 'Edited by D' where id = 'cd000000-0000-4000-8000-000000000003';
  if found then raise exception 'A workspace client was edited through its creator''s personal access'; end if;
end $$;
reset role;
delete from public.workspace_members where workspace_id = 'aaaaaaaa-0000-4000-8000-000000000001'
  and user_id in ('c0000000-0000-4000-8000-00000000000c', 'd0000000-0000-4000-8000-00000000000d');
set local role authenticated;
do $$ begin
  if exists (select from public.workspaces) or exists (select from public.invoices)
     or exists (select from public.automation_jobs) or exists (select from public.payments) then
    raise exception 'Removed member still reads workspace A';
  end if;
  if exists (select from public.workspace_clients where id = 'cd000000-0000-4000-8000-000000000003') then
    raise exception 'Removed member still reads a workspace client they created';
  end if;
  update public.workspace_clients set email = 'exfil@example.test' where id = 'cd000000-0000-4000-8000-000000000003';
  if found then raise exception 'Removed member edited a workspace client they created'; end if;
  if not exists (select from public.workspace_clients where id = 'dd000000-0000-4000-8000-000000000004') then
    raise exception 'Personal client lost after leaving a workspace';
  end if;
end $$;
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-00000000000c', true);
do $$ begin
  if exists (select from public.workspaces) or exists (select from public.invoices)
     or exists (select from public.workspace_clients) or exists (select from public.client_activity) then
    raise exception 'Removed viewer still reads workspace A';
  end if;
end $$;
rollback;
