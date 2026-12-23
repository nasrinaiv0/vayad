-- People can delete a contact from their own private directory. Contacts shared with a business
-- keep workspace_id and are excluded: colleagues, invoices and activity rely on them. The existing
-- restrictive assurance and subscription policies already cover every command, including delete.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create policy delete_clients on public.workspace_clients for delete to authenticated
  using (owner_id = (select auth.uid()) and workspace_id is null);
grant delete on public.workspace_clients to authenticated;

commit;
