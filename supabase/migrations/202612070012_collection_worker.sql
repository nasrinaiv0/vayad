begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_collection_runner') then
    create role vayad_collection_runner nologin;
  end if;
end $$;

-- Legacy collection components only work with workspace invoices and their clients.
alter policy worker_all on public.workspace_clients to vayad_worker
  using (workspace_id is not null) with check (workspace_id is not null);

create function vayad_private.claim_collection_job(p_worker uuid)
returns table (job_id uuid, gate text, details jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  j public.automation_jobs;
  scope record;
  at_time timestamptz := statement_timestamp();
begin
  -- Internal steps may stop an assignment. Serialize execution in the existing
  -- queue order when two batches overlap.
  if p_worker is null or not pg_try_advisory_xact_lock(hashtextextended('vayad.collection', 0)) then
    return;
  end if;

  -- The transaction ID fences settlement to this transaction, which holds the
  -- workflow locks and contains the Python decision.
  select * into j from vayad_private.claim_jobs(
    p_worker::text || ':' || pg_current_xact_id()::text, at_time, interval '5 minutes', 1
  );
  if not found then return; end if;

  job_id := j.id;
  if j.state = 'dispatch_pending' then
    gate := 'dispatch_pending';
    return next;
    return;
  end if;

  select a.status as workflow_status, a.stop_reason, a.sends, i.lifecycle, i.client_id,
         i.issue_date, i.due_date, i.total_minor, i.disputed, r.status as rule_status,
         r.approved_by, r.approved_at, r.definition, r.digest, w.automation_paused,
         c.opted_out or c.email = '' as recipient_blocked, e.status = 'connected' as healthy
    into scope
    from public.automation_assignments a
    join public.workspaces w on w.id = a.workspace_id
    join public.invoices i on (i.workspace_id, i.id) = (a.workspace_id, a.invoice_id)
    join public.workspace_clients c on (c.workspace_id, c.id) = (i.workspace_id, i.client_id)
    join public.automation_rule_versions r on (r.workspace_id, r.id) = (a.workspace_id, a.rule_version_id)
    join public.email_connections e on (e.workspace_id, e.id) = (a.workspace_id, a.connection_id)
    where (a.workspace_id, a.id, a.invoice_id, a.rule_version_id)
        = (j.workspace_id, j.assignment_id, j.invoice_id, j.rule_version_id)
    for update of a for share of w, i, c, r, e;
  if not found then
    gate := 'invalid_link';
  elsif scope.workflow_status = 'paused' then
    gate := 'workflow_paused';
  elsif scope.automation_paused then
    gate := 'workspace_paused';
  elsif scope.lifecycle <> 'issued' then
    gate := 'invoice_void';
  elsif scope.rule_status <> 'active' or scope.approved_at > at_time then
    gate := 'invalid_approval';
  elsif j.step_index = -1 and j.action = 'send_acknowledgment'
      and (scope.workflow_status, scope.stop_reason) = ('completed', 'paid') then
    gate := 'send_acknowledgment';
  elsif scope.workflow_status <> 'active' then
    gate := 'workflow_inactive';
  elsif j.step_index < 0 or octet_length(j.local_intent) > 40 then
    gate := 'invalid_approval';
  else
    perform 1 from public.workspace_members m
      where (m.workspace_id, m.user_id) = (j.workspace_id, scope.approved_by)
        and m.role in ('owner', 'admin') for share;
    if not found then
      gate := 'invalid_approval';
    else
      gate := 'ready';
      details := jsonb_build_object(
        'rule', scope.definition, 'digest', scope.digest, 'step_index', j.step_index,
        'run_at', j.run_at, 'local_intent', j.local_intent, 'approved_at', scope.approved_at,
        'at', at_time, 'issue_date', scope.issue_date, 'due_date', scope.due_date,
        'total_minor', scope.total_minor, 'disputed', scope.disputed, 'sends_so_far', scope.sends,
        'paid_minor', coalesce((select sum(a.amount_minor) from public.payment_allocations a
          where (a.workspace_id, a.invoice_id) = (j.workspace_id, j.invoice_id)), 0),
        'payment_pending', exists (select from public.payments p
          where (p.workspace_id, p.invoice_id) = (j.workspace_id, j.invoice_id) and p.status = 'pending'),
        'proof_pending', exists (select from public.payment_proofs p
          where (p.workspace_id, p.invoice_id) = (j.workspace_id, j.invoice_id) and p.status = 'pending_review'),
        'reply_observed', exists (select from public.client_activity a
          where (a.workspace_id, a.invoice_id) = (j.workspace_id, j.invoice_id) and a.kind = 'reply.observed'),
        'recipient_valid', case when scope.recipient_blocked then false end,
        'connection_healthy', scope.healthy
      );
    end if;
  end if;
  update public.automation_jobs a set lease_owner = a.lease_owner || ':' || gate where a.id = j.id;
  return next;
end $$;

create function vayad_private.settle_collection_job(
  p_worker uuid, p_job uuid, p_outcome text, p_branch text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  j public.automation_jobs;
  client uuid;
  lease_key text := p_worker::text || ':' || pg_current_xact_id()::text;
  gate text;
  next_state text;
  result_reason text;
  picked_action text;
  event_kind text;
  summary text;
begin
  select * into j from public.automation_jobs a
    where a.id = p_job
      and (a.lease_owner like lease_key || ':%'
        or (a.lease_owner = lease_key and a.state = 'dispatch_pending'))
      and a.state in ('leased', 'dispatch_pending') and a.lease_until > clock_timestamp()
    for update;
  if not found then return 'lease_lost'; end if;

  -- Database gates take precedence over the application decision.
  gate := split_part(j.lease_owner, ':', 3);
  if gate <> 'ready' then
    p_outcome := gate;
  elsif p_outcome in ('workflow_paused', 'workspace_paused', 'invoice_void', 'workflow_inactive') then
    raise exception 'Unsupported collection job outcome' using errcode = '22023';
  end if;

  select i.client_id into client from public.automation_assignments a
    join public.invoices i on (i.workspace_id, i.id) = (a.workspace_id, a.invoice_id)
    where (a.workspace_id, a.id, a.invoice_id, a.rule_version_id)
        = (j.workspace_id, j.assignment_id, j.invoice_id, j.rule_version_id);

  if j.state = 'dispatch_pending' then
    next_state := 'unknown';
    result_reason := 'dispatch outcome requires owner review';
    event_kind := 'email.unknown';
    summary := 'An earlier dispatch has an unknown outcome. Review required.';
    update public.delivery_outbox o set state = 'unknown'
      where (o.workspace_id, o.idempotency_key) = (j.workspace_id, j.idempotency_key)
        and o.state = 'dispatch_pending';
  elsif client is null then
    next_state := 'failed';
    result_reason := 'job does not match its workflow';
  elsif p_outcome = 'workflow_paused' then
    next_state := case when j.next_attempt_at is null then 'scheduled' else 'retry_scheduled' end;
    result_reason := 'workflow paused';
  elsif p_outcome in ('workspace_paused', 'workflow_inactive', 'invoice_void', 'stale_schedule', 'missed_run') then
    next_state := 'skipped';
    result_reason := replace(p_outcome, '_', ' ');
    event_kind := 'automation.skipped';
    summary := case p_outcome
      when 'workspace_paused' then 'Collection step skipped because workspace automation was paused.'
      when 'workflow_inactive' then 'Collection step skipped because its workflow was inactive.'
      when 'invoice_void' then 'Collection step skipped because the invoice was void.'
      when 'missed_run' then 'Collection step skipped because its run window ended.'
      else 'Collection step skipped because the invoice schedule changed.' end;
  elsif p_outcome in ('invalid_approval', 'missing_facts') then
    next_state := 'failed';
    result_reason := replace(p_outcome, '_', ' ');
    event_kind := 'automation.review';
    summary := case p_outcome
      when 'invalid_approval' then 'The approved collection rule needs owner review.'
      else 'Review required because the workflow branch depends on unavailable facts.' end;
  elsif (p_outcome = 'send_acknowledgment' and j.step_index = -1)
      or (j.step_index >= 0 and p_branch ~ '^(if|else|else-if-[1-5])$'
          and p_outcome in ('send_invoice', 'send_reminder', 'send_due_notice', 'send_final_notice')) then
    next_state := 'skipped';
    result_reason := 'outbound collection delivery disabled';
    picked_action := p_outcome;
    event_kind := 'automation.skipped';
    summary := 'Collection message skipped because outbound delivery is disabled.';
  elsif p_outcome in ('record_activity', 'notify_owner', 'request_review', 'stop')
      and p_branch ~ '^(if|else|else-if-[1-5])$' and j.step_index >= 0 then
    next_state := 'completed';
    result_reason := p_branch || ' -> ' || p_outcome;
    picked_action := p_outcome;
    event_kind := 'automation.' || p_outcome;
    summary := case p_outcome
      when 'record_activity' then 'Collection step recorded an invoice status check.'
      when 'notify_owner' then 'Owner attention requested in the client timeline.'
      when 'request_review' then 'Collection step requested owner review.'
      else 'Workflow stopped by its approved branch.' end;
    if p_outcome = 'stop' then
      update public.automation_assignments a set status = 'stopped', stop_reason = 'workflow stop branch'
        where (a.workspace_id, a.id) = (j.workspace_id, j.assignment_id) and a.status = 'active';
    end if;
  else
    raise exception 'Unsupported collection job outcome' using errcode = '22023';
  end if;

  update public.automation_jobs set state = next_state, reason = result_reason,
    lease_owner = null, lease_until = null, action = coalesce(picked_action, j.action),
    next_attempt_at = case when next_state = 'retry_scheduled' then j.next_attempt_at end
    where id = j.id;

  if event_kind is not null and client is not null then
    insert into public.client_activity(workspace_id, client_id, invoice_id, kind, summary, source, certainty, data)
      values (j.workspace_id, client, j.invoice_id, event_kind, summary, 'system', 'observed',
              jsonb_build_object('job', j.id, 'step', j.step_index));
  end if;
  return next_state;
end $$;

revoke all on function vayad_private.claim_collection_job(uuid) from public, anon, authenticated;
revoke all on function vayad_private.settle_collection_job(uuid, uuid, text, text) from public, anon, authenticated;
grant usage on schema vayad_private to vayad_collection_runner;
grant execute on function vayad_private.claim_collection_job(uuid) to vayad_collection_runner;
grant execute on function vayad_private.settle_collection_job(uuid, uuid, text, text) to vayad_collection_runner;

commit;
