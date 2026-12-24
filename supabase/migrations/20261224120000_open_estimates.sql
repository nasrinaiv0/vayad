-- What clients still owe one person: their newest estimates with a balance. Read only.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create function vayad_private.read_open_estimates(p_actor uuid, p_session uuid, p_aal text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (with owed as (
      select e.root_id, e.draft_number, e.client_key, e.client_email, e.due_date, e.currency, e.saved_at, e.draft_id,
        e.total - coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = e.root_id and p.owner_id = p_actor), 0) as balance
      from vayad_private.client_estimates e
      where e.owner_id = p_actor and e.latest
        and not exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = p_actor)
    )
    -- The first save's id stays the same however often the estimate is revised.
    select coalesce(jsonb_agg(jsonb_build_object('id', o.root_id, 'number', o.draft_number, 'client_id', c.id, 'client_name', c.name, 'due_date', o.due_date,
        'currency', o.currency, 'balance', o.balance::text) order by o.saved_at desc, o.draft_id), '[]'::jsonb)
    from owed o
    -- The client page also finds an estimate by name or email. Here each one counts once, and the name wins.
    left join lateral (
      select w.id, w.name from public.workspace_clients w
      where w.owner_id = p_actor and w.workspace_id is null and (vayad_private.client_key(w.name) = o.client_key
        or (o.client_email <> '' and lower(btrim(w.email)) = o.client_email))
      order by vayad_private.client_key(w.name) = o.client_key desc, w.id limit 1
    ) c on true
    where o.balance > 0);
end $$;

revoke all on function vayad_private.read_open_estimates(uuid, uuid, text) from public, anon, authenticated;
grant execute on function vayad_private.read_open_estimates(uuid, uuid, text) to vayad_draft_api;
commit;
