-- PROPOSAL ONLY: apply in disposable PostgreSQL after 010-016; not a live migration.
-- Convert to a tracked CLI-generated forward migration only after hosted restore acceptance.
begin;
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

-- The two existing permissive SELECT policies are OR-combined by PostgreSQL.
-- Preserve their exact union and the separate restrictive account assurance policy.
alter policy read_clients on public.workspace_clients
  using (((owner_id = (select auth.uid())) and workspace_id is null)
    or (workspace_id is not null and vayad_private.is_member(workspace_id)));
drop policy read_workspace_clients on public.workspace_clients;

-- Signed-in clients create only personal contacts. Workspace writers have a
-- separate policy and role. This also enforces scope if column grants change.
alter policy create_clients on public.workspace_clients
  with check (owner_id = (select auth.uid()) and workspace_id is null);

-- Cover the actual foreign-key columns in constraint order. Keep the
-- existing workload indexes until representative query statistics are available.
create index automation_rule_versions_approved_by_idx on public.automation_rule_versions(approved_by);
create index payment_allocations_payment_invoice_idx on public.payment_allocations(workspace_id, payment_id, invoice_id);
create index workspaces_created_by_idx on public.workspaces(created_by);
commit;
