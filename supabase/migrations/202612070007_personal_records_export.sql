begin;

-- One read-only snapshot through existing RLS. Larger or broader requests go through privacy intake.
create function public.export_personal_records() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  drafts jsonb;
  clients jsonb;
  rules jsonb;
  runs jsonb;
  requests jsonb;
begin
  if not vayad_private.account_assurance_ok() then
    raise exception 'Verified account session required' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at, rows.id), '[]') into drafts from (
    select id, created_at, currency, items from public.invoice_drafts
    where owner_id = (select auth.uid()) order by created_at, id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.id), '[]') into clients from (
    select id, name, email from public.workspace_clients
    where owner_id = (select auth.uid()) and workspace_id is null order by id limit 1001
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.id), '[]') into rules from (
    select id, source_draft_id, cadence, timezone, start_date, next_run_at, enabled, last_generated_at
    from public.recurring_draft_rules where owner_id = (select auth.uid()) order by id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.generated_at, rows.draft_id), '[]') into runs from (
    select draft_id, timezone, scheduled_at, generated_at from public.recurring_draft_runs
    where owner_id = (select auth.uid()) order by generated_at, draft_id limit 251
  ) rows;
  select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at, rows.id), '[]') into requests from (
    select id, kind, status, created_at, updated_at from public.privacy_requests
    where requester_id = (select auth.uid()) order by created_at, id limit 251
  ) rows;

  if jsonb_array_length(drafts) > 250 or jsonb_array_length(clients) > 1000
     or jsonb_array_length(rules) > 250 or jsonb_array_length(runs) > 250 or jsonb_array_length(requests) > 250 then
    raise exception 'Personal records exceed the direct download limit' using errcode = '54000';
  end if;
  return jsonb_build_object('version', 1, 'exported_at', statement_timestamp(), 'drafts', drafts,
    'clients', clients, 'recurring_drafts', rules, 'recurring_runs', runs, 'privacy_requests', requests);
end $$;
revoke all on function public.export_personal_records() from public, anon, authenticated;
grant execute on function public.export_personal_records() to authenticated;

commit;
