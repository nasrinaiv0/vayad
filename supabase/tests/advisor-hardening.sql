-- Preserve automatic RLS even after removing direct browser execute grants.
begin;
create table public.advisor_rls_probe (id int primary key);
do $$ begin
  if has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')
    or has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') then
    raise exception 'A browser role retains direct execute privileges';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.advisor_rls_probe'::regclass) then
    raise exception 'The automatic RLS event trigger stopped protecting new tables';
  end if;
  if exists (select from pg_policy where polrelid = 'public.workspace_clients'::regclass
    and polname = 'read_workspace_clients') then
    raise exception 'Overlapping workspace client read policies were not consolidated';
  end if;
end $$;
rollback;
