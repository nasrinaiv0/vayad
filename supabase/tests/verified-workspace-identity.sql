begin;

do $$ begin
  if has_function_privilege('anon', 'public.verify_workspace_identity(text)', 'execute')
    or has_function_privilege('anon', 'vayad_private.active_workspace_session()', 'execute')
    or has_table_privilege('authenticated', 'auth.sessions', 'select')
    or has_table_privilege('authenticated', 'auth.users', 'select')
    or (select prosecdef from pg_proc where oid = 'public.verify_workspace_identity(text)'::regprocedure)
  then raise exception 'Workspace identity privileges exceed their intended scope'; end if;
end $$;

insert into auth.users (id, banned_until, deleted_at, is_anonymous) values
  ('a2000000-0000-4000-8000-000000000001', null, null, false),
  ('a2000000-0000-4000-8000-000000000002', null, null, false),
  ('a2000000-0000-4000-8000-000000000003', now() + interval '1 day', null, false),
  ('a2000000-0000-4000-8000-000000000004', null, null, true),
  ('a2000000-0000-4000-8000-000000000005', null, now(), false);
insert into auth.sessions (id, user_id, aal, not_after) values
  ('a2100000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'aal1', null),
  ('a2100000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000002', 'aal2', null),
  ('a2100000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000003', 'aal1', null),
  ('a2100000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-000000000004', 'aal1', null),
  ('a2100000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000005', 'aal1', null),
  ('a2100000-0000-4000-8000-000000000006', 'a2000000-0000-4000-8000-000000000001',
   'aal1', now() - interval '1 second');
insert into auth.mfa_factors (user_id, status) values
  ('a2000000-0000-4000-8000-000000000001', 'unverified'),
  ('a2000000-0000-4000-8000-000000000002', 'verified');
insert into public.workspaces (id, name, created_by) values
  ('a2200000-0000-4000-8000-000000000001', 'First studio', 'a2000000-0000-4000-8000-000000000002'),
  ('a2200000-0000-4000-8000-000000000002', 'Second studio', 'a2000000-0000-4000-8000-000000000002');
insert into public.workspace_members values
  ('a2200000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001', 'viewer'),
  ('a2200000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002', 'admin'),
  ('a2200000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000002', 'owner');

create function pg_temp.identity_claims(account text, session text, aal text default 'aal1',
    anonymous boolean default false) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', account, true);
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated',
    'sub', account, 'session_id', session, 'aal', aal, 'is_anonymous', anonymous,
    'user_metadata', jsonb_build_object('role', 'owner', 'premium', true))::text, true);
end $$;

create function pg_temp.expect_role(workspace text, expected text) returns void language plpgsql as $$
declare resolved text := public.verify_workspace_identity(workspace);
begin
  if resolved is distinct from expected then
    raise exception 'Unexpected identity for scope %: got %, expected %', workspace, resolved, expected;
  end if;
end $$;

set local role authenticated;
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', 'a2100000-0000-4000-8000-000000000001');
select pg_temp.expect_role('personal', 'owner');
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000001', 'viewer');
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000002', null);
select pg_temp.expect_role('personal:a2000000-0000-4000-8000-000000000002', null);
select pg_temp.expect_role('workspace,personal', null);
select pg_temp.expect_role(null, null);

-- Session identifier and assurance must both belong to the same current subject.
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', null);
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', 'malformed');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', 'a2100000-0000-4000-8000-000000000002', 'aal2');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', 'a2100000-0000-4000-8000-000000000006');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000002', 'a2100000-0000-4000-8000-000000000002');
select pg_temp.expect_role('personal', null);
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000001', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000002', 'a2100000-0000-4000-8000-000000000002', 'aal2');
select pg_temp.expect_role('personal', 'owner');
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000001', 'admin');
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000002', 'owner');

-- A stale or incomplete token cannot revive an inactive account.
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000003', 'a2100000-0000-4000-8000-000000000003');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000004', 'a2100000-0000-4000-8000-000000000004');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000005', 'a2100000-0000-4000-8000-000000000005');
select pg_temp.expect_role('personal', null);

reset role;
update auth.sessions set aal = 'aal1' where id = 'a2100000-0000-4000-8000-000000000002';
update public.workspace_members set role = 'member'
  where user_id = 'a2000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000002', 'a2100000-0000-4000-8000-000000000002', 'aal2');
select pg_temp.expect_role('personal', null);
select pg_temp.identity_claims('a2000000-0000-4000-8000-000000000001', 'a2100000-0000-4000-8000-000000000001');
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000001', 'member');

reset role;
delete from public.workspace_members where user_id = 'a2000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.expect_role('a2200000-0000-4000-8000-000000000001', null);
select pg_temp.expect_role('personal', 'owner');

reset role;
delete from auth.sessions where id = 'a2100000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.expect_role('personal', null);
rollback;
