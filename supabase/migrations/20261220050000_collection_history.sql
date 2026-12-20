-- Read existing collection events and current job states in one snapshot.
-- No new history table, and no browser access to audit or worker records.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create function vayad_private.read_group_collection_history(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,
  p_before bigint,p_limit integer,p_review_only boolean
) returns setof jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_collection_manager(p_workspace,p_actor,p_session,p_aal);
  if not vayad_private.collection_plan_active(p_actor) then
    raise exception 'Collection history unavailable' using errcode = '42501';
  end if;
  if p_limit is null or p_limit not between 1 and 26 or p_review_only is null or p_before <= 0 then
    raise exception 'Invalid collection history window' using errcode = '22023';
  end if;
  return query
    select jsonb_build_object(
      'id',e.id::text,'recorded_at',e.at,'workflow_name',v.definition->>'name',
      'revision',v.revision,'timezone',v.definition->>'timezone','invoice_number',i.number,
      'status',coalesce(a.status,'held'),'hold',ref.hold,
      'steps',coalesce(jobs.steps,'[]'::jsonb))
    from public.audit_events e
    join public.invoices i on i.workspace_id=p_workspace and i.id=case
      when (e.detail->>'invoice_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (e.detail->>'invoice_id')::uuid end
    -- Require an actual enrollment or exception. A generic workflow event
    -- or an invoice number alone cannot identify a group collection.
    join lateral (
      select n.workflow_id,n.revision,n.assignment_id,null::text as hold
        from vayad_private.group_collection_enrollments n
        where e.action='workflow.assign' and (n.workspace_id,n.invoice_id)=(p_workspace,i.id)
          and n.assignment_id::text=e.detail->>'assignment_id'
      union all
      select x.workflow_id,x.revision,null::uuid,case e.detail->>'reason'
          when 'missed_date' then 'missed_date' when 'invalid_schedule' then 'invalid_schedule'
          else 'schedule_review' end
        from vayad_private.group_collection_discovery_exceptions x
        where e.action='group_collection.schedule_review'
          and (x.workspace_id,x.invoice_id)=(p_workspace,i.id)
          and x.workflow_id::text=e.detail->>'workflow_id' and x.revision::text=e.detail->>'revision'
    ) ref on true
    join vayad_private.group_collection_versions v
      on (v.workspace_id,v.workflow_id,v.revision)=(p_workspace,ref.workflow_id,ref.revision)
    left join public.automation_assignments a
      on (a.workspace_id,a.invoice_id,a.id)=(p_workspace,i.id,ref.assignment_id)
    left join lateral (
      select jsonb_agg(jsonb_build_object(
          'step_index',j.step_index,'name',v.definition->'steps'->j.step_index->>'name',
          'run_at',j.run_at,'retry_at',case when j.state='retry_scheduled' then j.next_attempt_at end,
          'state',case when j.state='completed' and j.action='request_review' then 'review' else j.state end
        ) order by j.run_at,j.step_index) as steps,
        bool_or(j.state in ('failed','unknown','bounced','dead_letter')
          or (j.state='completed' and j.action='request_review')) as needs_review
      from public.automation_jobs j
      where (j.workspace_id,j.invoice_id,j.assignment_id,j.rule_version_id)
        = (p_workspace,i.id,a.id,a.rule_version_id) and j.step_index between 0 and 3
    ) jobs on a.id is not null
    where e.workspace_id=p_workspace and e.action in ('workflow.assign','group_collection.schedule_review')
      and (p_before is null or e.id<p_before) and (a.id is not null or ref.hold is not null)
      and (not p_review_only or ref.hold is not null or jobs.needs_review)
    order by e.id desc limit p_limit;
end $$;
revoke all on function vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)
  from public,anon,authenticated,vayad_worker,vayad_collection_runner;
grant execute on function vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)
  to vayad_group_collection_api;
commit;
