-- ISOLATED PROPOSAL. Apply after complete-draft-storage and settings-session-assurance.
-- Handling a deletion request, and the other parts of a download, are in 20261225110000_privacy_cases.sql.
begin;

create index invoice_drafts_owner_id on public.invoice_drafts(owner_id, id);
create index workspace_clients_personal_export on public.workspace_clients(owner_id, id)
  where workspace_id is null;
create index recurring_draft_rules_owner_id on public.recurring_draft_rules(owner_id, id);
create index recurring_draft_runs_owner_id on public.recurring_draft_runs(owner_id, draft_id);
create index privacy_requests_requester_id on public.privacy_requests(requester_id, id);

-- The HTTP adapter verifies the JWT and supplies its subject, session and assurance.
-- Return up to five records plus a lookahead row. No section may include shared data.
create function vayad_private.export_personal_page(
  p_actor uuid, p_session uuid, p_aal text, p_section text, p_after uuid
) returns table(record_id uuid, payload jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  case p_section
  when 'drafts' then
    return query select d.id, jsonb_build_object('section', p_section, 'id', d.id,
      'created_at', d.created_at, 'currency', d.currency, 'items', d.items, 'snapshot', s.snapshot)
    from public.invoice_drafts d left join public.invoice_draft_snapshots s
      on s.draft_id = d.id and s.owner_id = d.owner_id
    where d.owner_id = p_actor and (p_after is null or d.id > p_after)
    order by d.id limit 6;
  when 'clients' then
    return query select c.id, jsonb_build_object('section', p_section, 'id', c.id,
      'name', c.name, 'email', c.email)
    from public.workspace_clients c where c.owner_id = p_actor and c.workspace_id is null
      and (p_after is null or c.id > p_after)
    order by c.id limit 6;
  when 'recurring_drafts' then
    return query select r.id, jsonb_build_object('section', p_section, 'id', r.id,
      'source_draft_id', r.source_draft_id, 'cadence', r.cadence, 'timezone', r.timezone,
      'start_date', r.start_date, 'next_run_at', r.next_run_at, 'enabled', r.enabled,
      'last_generated_at', r.last_generated_at)
    from public.recurring_draft_rules r where r.owner_id = p_actor
      and (p_after is null or r.id > p_after)
    order by r.id limit 6;
  when 'recurring_runs' then
    return query select r.draft_id, jsonb_build_object('section', p_section, 'draft_id', r.draft_id,
      'timezone', r.timezone, 'scheduled_at', r.scheduled_at, 'generated_at', r.generated_at)
    from public.recurring_draft_runs r where r.owner_id = p_actor
      and (p_after is null or r.draft_id > p_after)
    order by r.draft_id limit 6;
  when 'privacy_requests' then
    return query select r.id, jsonb_build_object('section', p_section, 'id', r.id,
      'kind', r.kind, 'status', r.status, 'created_at', r.created_at, 'updated_at', r.updated_at)
    from public.privacy_requests r where r.requester_id = p_actor and (p_after is null or r.id > p_after)
    order by r.id limit 6;
  when 'business_profile' then
    return query select p.owner_id, jsonb_build_object('section', p_section,
      'profile', p.profile, 'updated_at', p.updated_at)
    from public.business_profiles p where p.owner_id = p_actor
      and (p_after is null or p.owner_id > p_after);
  else  -- the same source as the direct download, which also refuses an unknown section
    return query select e.id, jsonb_build_object('section', p_section, 'record', e.record)
    from vayad_private.personal_extras(p_actor, p_section) e where p_after is null or e.id > p_after
    order by e.id limit 6;
  end case;
end $$;
revoke all on function vayad_private.export_personal_page(uuid, uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function vayad_private.export_personal_page(uuid, uuid, text, text, uuid)
  to vayad_draft_api;

commit;
