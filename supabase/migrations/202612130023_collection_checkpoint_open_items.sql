-- Day-7 and day-30 profile checkpoints skip invoices with an open dispute, pending payment or
-- proof under review (audit CX17). Same signature, owner and grants as migration 017.
begin;

create or replace function vayad_private.record_collection_checkpoint(p_worker uuid, p_job uuid)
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
  -- A dispute, a pending payment or a proof under review is the client responding, so the
  -- profile must not say "no client reply recorded" (audit CX17).
  if exists (select from public.invoices i
               where (i.workspace_id, i.id) = (j.workspace_id, j.invoice_id) and i.disputed)
     or exists (select from public.payments p
               where (p.workspace_id, p.invoice_id) = (j.workspace_id, j.invoice_id) and p.status = 'pending')
     or exists (select from public.payment_proofs p
               where (p.workspace_id, p.invoice_id) = (j.workspace_id, j.invoice_id) and p.status = 'pending_review') then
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

commit;
