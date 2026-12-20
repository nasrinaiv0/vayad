-- Return the evidence needed for a read-only forecast using the caller's
-- workspace session. Keep the original RPC shape for installed clients.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create function public.preview_collection_matches(
  p_workspace uuid, p_as_of date, p_all_folders boolean, p_folders uuid[],
  p_all_clients boolean, p_clients uuid[], p_groups uuid[],
  p_after uuid default null, p_limit integer default 25
) returns table(invoice_id uuid, client_id uuid, invoice_number text, due_date date,
                currency text, outstanding_minor bigint, issue_date date, partly_paid boolean, reply_observed boolean)
language plpgsql stable security invoker set search_path = '' as $$
declare
  authorized_role text := public.verify_workspace_identity(p_workspace::text);
  due date;
begin
  if authorized_role is null or authorized_role not in ('owner','admin')
     or not vayad_private.subscribed() then
    raise exception 'Workspace manager required' using errcode = '42501';
  end if;
  if p_all_folders is null or p_all_clients is null or p_folders is null
      or p_clients is null or p_groups is null or cardinality(p_folders) > 100
      or cardinality(p_clients) > 100 or cardinality(p_groups) > 100
      or p_all_folders <> (cardinality(p_folders) = 0)
      or p_all_clients <> (cardinality(p_clients) + cardinality(p_groups) = 0)
      or (p_as_of is not null and p_as_of not between date '1900-01-01' and date '9999-12-28') then
    raise exception 'Invalid collection scope' using errcode = '22023';
  end if;
  select coalesce(p_as_of, (statement_timestamp() at time zone w.timezone)::date) + 3
    into due from public.workspaces w where w.id = p_workspace and not w.automation_paused;

  -- The invoice balance RPC includes authorized credits and allocations in the
  -- same database snapshot. Corrected invoices require manual reconciliation.
  return query select i.id, i.client_id, i.number, i.due_date, i.currency,
      b.outstanding_minor::bigint, i.issue_date, b.applied_minor::bigint > 0,
      exists (select from public.client_activity a
        where (a.workspace_id,a.invoice_id,a.client_id) = (i.workspace_id,i.id,i.client_id)
          and a.kind = 'reply.observed' and a.at <= statement_timestamp())
    from public.invoices i
    join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
    cross join lateral public.read_workspace_invoice_balance(i.workspace_id,i.id) b
    where i.workspace_id = p_workspace and i.due_date = due
      and (p_after is null or i.id > p_after)
      and i.lifecycle = 'issued' and not i.disputed and b.credits_minor = '0' and b.outstanding_minor::bigint > 0
      and not c.opted_out and octet_length(c.email) <= 254
      and c.email ~ '^[^[:space:]@]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
      and (p_all_folders or exists (
        select from public.invoice_folder_memberships f
          where (f.workspace_id,f.invoice_id) = (i.workspace_id,i.id) and f.folder_id = any(p_folders)
      ))
      and (p_all_clients or i.client_id = any(p_clients) or exists (
        select from public.collection_client_group_memberships g
          where (g.workspace_id,g.client_id) = (i.workspace_id,i.client_id) and g.group_id = any(p_groups)
      ))
      and not exists (select from public.automation_assignments a
        where (a.workspace_id,a.invoice_id) = (i.workspace_id,i.id))
      and not exists (select from public.payments p
        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending')
      and not exists (select from public.payment_proofs p
        where (p.workspace_id,p.invoice_id) = (i.workspace_id,i.id) and p.status = 'pending_review')
    order by i.id limit least(greatest(coalesce(p_limit,25),1),51);
end $$;

revoke all on function public.preview_collection_matches(uuid,date,boolean,uuid[],boolean,uuid[],uuid[],uuid,integer)
  from public, anon, authenticated;
grant execute on function public.preview_collection_matches(uuid,date,boolean,uuid[],boolean,uuid[],uuid[],uuid,integer)
  to authenticated;

create or replace function public.preview_collection_scope(
  p_workspace uuid, p_as_of date, p_all_folders boolean, p_folders uuid[],
  p_all_clients boolean, p_clients uuid[], p_groups uuid[],
  p_after uuid default null, p_limit integer default 25
) returns table(invoice_id uuid, client_id uuid, invoice_number text, due_date date,
                currency text, outstanding_minor bigint)
language sql stable security invoker set search_path = '' as $$
  select m.invoice_id,m.client_id,m.invoice_number,m.due_date,m.currency,m.outstanding_minor
  from public.preview_collection_matches(p_workspace,p_as_of,p_all_folders,p_folders,
    p_all_clients,p_clients,p_groups,p_after,p_limit) m
  order by m.invoice_id
$$;

commit;
