begin;
create table public.workspace_clients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  email text not null default '' check (length(email) <= 254)
);
create index workspace_clients_owner_name on public.workspace_clients(owner_id,name,id);
alter table public.workspace_clients enable row level security;
revoke all on public.workspace_clients from public, anon, authenticated;
grant select, insert(id,name,email), update(name,email) on public.workspace_clients to authenticated;
create policy read_clients on public.workspace_clients for select to authenticated
  using (owner_id = (select auth.uid()));
create policy create_clients on public.workspace_clients for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy edit_clients on public.workspace_clients for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
commit;
