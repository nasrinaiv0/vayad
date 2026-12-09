begin;

-- Branch evaluation and the checkpoint must use the same invoice/client reply evidence.
create or replace function vayad_private.claim_collection_job(p_worker uuid)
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
          where (a.workspace_id, a.invoice_id, a.client_id) = (j.workspace_id, j.invoice_id, scope.client_id)
            and a.kind = 'reply.observed' and a.at <= at_time),
        'recipient_valid', case when scope.recipient_blocked then false end,
        'connection_healthy', scope.healthy
      );
    end if;
  end if;
  update public.automation_jobs a set lease_owner = a.lease_owner || ':' || gate where a.id = j.id;
  return next;
end $$;


-- A retry, recovered lease or replay may not duplicate an existing milestone.
create unique index client_activity_collection_checkpoint
  on public.client_activity (workspace_id, (data->>'job'))
  where kind = 'collection.no_response';

create function vayad_private.record_collection_checkpoint(p_worker uuid, p_job uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  j public.automation_jobs;
  scope record;
  checkpoint integer;
  outstanding numeric;
  delivered boolean;
  at_time timestamptz := statement_timestamp();
begin
  select * into j from public.automation_jobs a
    where a.id = p_job and a.state = 'leased' and a.step_index >= 0
      and a.lease_owner = p_worker::text || ':' || pg_current_xact_id()::text || ':ready'
      and a.lease_until > clock_timestamp()
    for update;
  if not found then
    raise exception 'Collection checkpoint requires an active ready lease' using errcode = '42501';
  end if;

  select i.client_id, i.number, i.issue_date, i.due_date, i.currency, i.total_minor,
         r.definition->>'timezone' as timezone,
         r.definition->'steps'->j.step_index as step
    into scope
    from public.automation_assignments a
    join public.workspaces w on w.id = a.workspace_id
    join public.invoices i on (i.workspace_id, i.id) = (a.workspace_id, a.invoice_id)
    join public.automation_rule_versions r on (r.workspace_id, r.id) = (a.workspace_id, a.rule_version_id)
    where (a.workspace_id, a.id, a.invoice_id, a.rule_version_id) =
          (j.workspace_id, j.assignment_id, j.invoice_id, j.rule_version_id)
      and a.status = 'active' and i.lifecycle = 'issued' and not w.automation_paused
    for share of i;
  if not found or coalesce(scope.step->>'profile_checkpoint', '') not in ('7', '30') then
    return;
  end if;
  checkpoint := (scope.step->>'profile_checkpoint')::integer;
  if (scope.step->'schedule'->>'anchor', scope.step->'schedule'->>'offset_days')
      is distinct from ('due_date'::text, checkpoint::text)
      or (at_time at time zone scope.timezone)::date < scope.due_date + checkpoint then
    return;
  end if;

  select scope.total_minor - coalesce(sum(p.amount_minor), 0) into outstanding
    from public.payment_allocations p
    where (p.workspace_id, p.invoice_id) = (j.workspace_id, j.invoice_id);
  if outstanding <= 0 or exists (
    select from public.client_activity e
      where (e.workspace_id, e.invoice_id, e.client_id) = (j.workspace_id, j.invoice_id, scope.client_id)
        and e.kind = 'reply.observed' and e.at <= at_time
  ) then
    return;
  end if;

  select exists (
    select from public.automation_jobs prior
      where (prior.workspace_id, prior.assignment_id, prior.invoice_id, prior.rule_version_id)
          = (j.workspace_id, j.assignment_id, j.invoice_id, j.rule_version_id)
        and prior.run_at < j.run_at and prior.state = 'delivered'
        and prior.action in ('send_invoice', 'send_due_notice', 'send_reminder', 'send_final_notice')
  ) into delivered;

  insert into public.client_activity(workspace_id, client_id, invoice_id, at, kind, summary, source, certainty, data)
    values (j.workspace_id, scope.client_id, j.invoice_id, at_time, 'collection.no_response',
            format('Day %s overdue: balance outstanding and no client reply recorded.%s',
                   checkpoint, case when delivered then '' else ' No prior delivery confirmed.' end),
            'system', 'observed',
            jsonb_build_object('job', j.id, 'assignment', j.assignment_id,
              'days_overdue_checkpoint', checkpoint, 'invoice_number', scope.number,
              'issue_date', scope.issue_date, 'due_date', scope.due_date, 'currency', scope.currency,
              'original_minor', scope.total_minor, 'outstanding_minor', outstanding,
              'prior_delivery_confirmed', delivered, 'scheduled_local', j.local_intent))
    on conflict (workspace_id, (data->>'job')) where kind = 'collection.no_response' do nothing;
end $$;

revoke all on function vayad_private.record_collection_checkpoint(uuid, uuid) from public, anon, authenticated;
grant execute on function vayad_private.record_collection_checkpoint(uuid, uuid) to vayad_collection_runner;

create index client_activity_collection_profile_page
  on public.client_activity (workspace_id, client_id, id desc)
  where kind = 'collection.no_response';

create function public.read_collection_profile(
  p_workspace uuid, p_client uuid, p_before bigint default null, p_limit integer default 25
) returns table(id text, invoice_id uuid, observed_at timestamptz, summary text, data jsonb)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if public.verify_workspace_identity(p_workspace::text) is null then
    raise exception 'Active workspace session required' using errcode = '42501';
  end if;
  return query select a.id::text, a.invoice_id, a.at, a.summary, a.data
    from public.client_activity a
    where (a.workspace_id, a.client_id) = (p_workspace, p_client)
      and (p_before is null or a.id < p_before) and a.kind = 'collection.no_response'
    order by a.id desc limit least(greatest(coalesce(p_limit, 25), 1), 51);
end $$;

revoke all on function public.read_collection_profile(uuid, uuid, bigint, integer) from public, anon, authenticated;
grant execute on function public.read_collection_profile(uuid, uuid, bigint, integer) to authenticated;

commit;
