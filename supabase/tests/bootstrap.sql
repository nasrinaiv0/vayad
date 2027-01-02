-- Test fixture for a disposable plain PostgreSQL instance in CI.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
end $$;
create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  deleted_at timestamptz,
  is_anonymous boolean not null default false
);
create table auth.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  aal text,
  not_after timestamptz,
  created_at timestamptz default clock_timestamp()
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  unique (provider_id, provider)
);
create table auth.mfa_factors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  status text not null check (status in ('verified', 'unverified'))
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant usage on schema auth to authenticated;

-- Model the hosted ensure_rls trigger and the function's pre-remediation grants.
create function public.rls_auto_enable() returns event_trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  cmd record;
begin
  for cmd in
    select c.relname
    from pg_event_trigger_ddl_commands() ddl join pg_class c on c.oid = ddl.objid
    where ddl.schema_name = 'public' and ddl.object_type in ('table', 'partitioned table')
  loop
    execute format('alter table public.%I enable row level security', cmd.relname);
  end loop;
end $$;
grant execute on function public.rls_auto_enable() to anon, authenticated;
create event trigger ensure_rls on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();
