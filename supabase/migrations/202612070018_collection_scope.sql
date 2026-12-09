begin;

create table public.invoice_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80 and name !~ '[[:cntrl:]]'),
  unique (workspace_id, id),
  unique (workspace_id, name)
);

create table public.invoice_folder_memberships (
  workspace_id uuid not null,
  folder_id uuid not null,
  invoice_id uuid not null,
  primary key (workspace_id, folder_id, invoice_id),
  foreign key (workspace_id, folder_id) references public.invoice_folders(workspace_id, id) on delete cascade,
  foreign key (workspace_id, invoice_id) references public.invoices(workspace_id, id)
);
create index invoice_folder_memberships_invoice
  on public.invoice_folder_memberships(workspace_id, invoice_id, folder_id);

create table public.collection_client_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80 and name !~ '[[:cntrl:]]'),
  unique (workspace_id, id),
  unique (workspace_id, name)
);

create table public.collection_client_group_memberships (
  workspace_id uuid not null,
  group_id uuid not null,
  client_id uuid not null,
  primary key (workspace_id, group_id, client_id),
  foreign key (workspace_id, group_id) references public.collection_client_groups(workspace_id, id) on delete cascade,
  foreign key (workspace_id, client_id) references public.workspace_clients(workspace_id, id) on delete cascade
);
create index collection_client_group_memberships_client
  on public.collection_client_group_memberships(workspace_id, client_id, group_id);

do $$
declare
  rel text;
  owner_check text := '(select vayad_private.active_workspace_session()) is true
    and vayad_private.is_member(workspace_id, array[''owner'',''admin''])';
begin
  foreach rel in array array['invoice_folders','invoice_folder_memberships',
                              'collection_client_groups','collection_client_group_memberships'] loop
    execute format('alter table public.%I enable row level security', rel);
    execute format('revoke all on public.%I from public, anon, authenticated', rel);
    execute format('grant select on public.%I to authenticated', rel);
    execute format('create policy collection_scope_read on public.%I for select to authenticated
      using ((select vayad_private.active_workspace_session()) is true and vayad_private.is_member(workspace_id))', rel);
    execute format('create policy collection_scope_create on public.%I for insert to authenticated
      with check (%s)', rel, owner_check);
  end loop;
  foreach rel in array array['invoice_folders','collection_client_groups'] loop
    execute format('grant insert (workspace_id, name) on public.%I to authenticated', rel);
    execute format('grant update (name) on public.%I to authenticated', rel);
    execute format('create policy collection_scope_rename on public.%I for update to authenticated
      using (%s) with check (%s)', rel, owner_check, owner_check);
  end loop;
  foreach rel in array array['invoice_folder_memberships','collection_client_group_memberships'] loop
    execute format('grant insert, delete on public.%I to authenticated', rel);
    execute format('create policy collection_scope_remove on public.%I for delete to authenticated
      using (%s)', rel, owner_check);
  end loop;
end $$;

create index invoices_collection_due on public.invoices(workspace_id, due_date, id)
  where lifecycle = 'issued' and not disputed;

create function public.preview_collection_scope(
  p_workspace uuid, p_as_of date, p_all_folders boolean, p_folders uuid[],
  p_all_clients boolean, p_clients uuid[], p_groups uuid[],
  p_after uuid default null, p_limit integer default 25
) returns table(invoice_id uuid, client_id uuid, invoice_number text, due_date date,
                currency text, outstanding_minor bigint)
language plpgsql stable security invoker set search_path = '' as $$
declare
  authorized_role text := public.verify_workspace_identity(p_workspace::text);
  due date;
begin
  if authorized_role is null or authorized_role not in ('owner','admin') then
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

  return query select i.id, i.client_id, i.number, i.due_date, i.currency,
                      (i.total_minor - totals.paid)::bigint
    from public.invoices i
    join public.workspace_clients c on (c.workspace_id,c.id) = (i.workspace_id,i.client_id)
    cross join lateral (
      select coalesce(sum(a.amount_minor), 0) as paid from public.payment_allocations a
       where (a.workspace_id,a.invoice_id) = (i.workspace_id,i.id)
    ) totals
    where i.workspace_id = p_workspace and i.due_date = due
      and (p_after is null or i.id > p_after)
      and i.lifecycle = 'issued' and not i.disputed and i.total_minor > totals.paid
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

revoke all on function public.preview_collection_scope(uuid,date,boolean,uuid[],boolean,uuid[],uuid[],uuid,integer)
  from public, anon, authenticated;
grant execute on function public.preview_collection_scope(uuid,date,boolean,uuid[],boolean,uuid[],uuid[],uuid,integer)
  to authenticated;

commit;
