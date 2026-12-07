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
commit;
