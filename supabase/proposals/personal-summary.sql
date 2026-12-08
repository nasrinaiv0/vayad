-- ISOLATED PROPOSAL. Rehearse after complete-draft storage and personal records.
begin;

create function vayad_private.read_personal_summary(
  p_actor uuid, p_session uuid, p_aal text, p_days integer
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  as_of timestamptz := statement_timestamp();
  starts_at timestamptz;
  draft_count integer;
  client_count integer;
  currencies jsonb;
  amounts_valid boolean;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'Invalid summary period' using errcode = '22023';
  end if;
  starts_at := as_of - make_interval(hours => p_days * 24);

  -- Bound the private window scan before reading snapshot JSON. Never
  -- substitute a partial aggregation when the window exceeds this bound.
  with candidates as materialized (
    select d.id, d.currency from public.invoice_drafts d
    where d.owner_id = p_actor and d.created_at >= starts_at and d.created_at <= as_of
    order by d.created_at desc limit 2001
  ), size as (select count(*)::integer as count from candidates),
  current_drafts as (
    select c.currency, s.draft_id is not null as complete,
           (s.snapshot #>> '{totals,total}')::numeric as amount
    from candidates c
    left join public.invoice_draft_snapshots s on s.draft_id = c.id and s.owner_id = p_actor
    where (select size.count from size) <= 2000 and not exists (
      select from public.invoice_draft_snapshots successor
      where successor.previous_draft_id = c.id and successor.owner_id = p_actor
    )
  ), groups as (
    select currency, count(*) filter (where complete) as complete_count,
           count(*) filter (where not complete) as legacy_count,
           sum(amount)::text as provisional_total,
           count(amount) = count(*) filter (where complete) as valid
    from current_drafts group by currency
  )
  select size.count, (select bool_and(g.valid) from groups g),
    (select jsonb_agg(jsonb_build_object(
      'currency', g.currency, 'complete_count', g.complete_count, 'legacy_count', g.legacy_count,
      'provisional_total', g.provisional_total
    ) order by g.currency) from groups g)
  into draft_count, amounts_valid, currencies from size;
  if draft_count > 2000 then
    raise exception 'Draft window exceeds summary limit' using errcode = '54000';
  end if;

  if amounts_valid is false then
    raise exception 'Stored provisional amount is missing' using errcode = '22000';
  end if;

  select count(*)::integer into client_count from (
    select c.id from public.workspace_clients c where c.owner_id = p_actor and c.workspace_id is null
    limit 10001
  ) as contacts;
  if client_count > 10000 then
    raise exception 'Personal clients exceed summary limit' using errcode = '54000';
  end if;

  return jsonb_build_object('as_of', as_of, 'starts_at', starts_at, 'personal_client_count', client_count,
                            'currencies', coalesce(currencies, '[]'::jsonb));
end $$;
revoke all on function vayad_private.read_personal_summary(uuid, uuid, text, integer)
  from public, anon, authenticated;
grant execute on function vayad_private.read_personal_summary(uuid, uuid, text, integer)
  to vayad_draft_api;

commit;
