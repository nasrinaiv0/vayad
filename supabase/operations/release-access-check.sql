-- Metadata only, PostgreSQL 16+. No grants, application rows, passwords or connection strings.
-- "scoped" checks role flags and memberships, not secrets, object grants or provider readiness.
with expected(service, login_name, runtime_role) as (values
  ('recurring', 'vayad_recurring_login', 'vayad_recurring_runner'),
  ('mailbox', 'vayad_mailbox_login', 'vayad_mailbox_api'),
  ('follow-ups', 'vayad_follow_up_login', 'vayad_follow_up_runner'),
  ('deletion', 'vayad_deletion_login', 'vayad_deletion_runner'),
  ('store', 'vayad_store_login', 'vayad_store_runner')
)
select service, login_name, runtime_role,
  case
    when r.oid is null then 'missing role'
    when r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
      or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid)
      then 'check role'
    when u.oid is null then 'missing login'
    when not u.rolcanlogin or u.rolinherit or u.rolsuper or u.rolcreatedb or u.rolcreaterole
      or u.rolreplication or u.rolbypassrls then 'check login'
    when not exists (select from pg_catalog.pg_auth_members m
                     where m.member = u.oid and m.roleid = r.oid and m.set_option)
      or exists (select from pg_catalog.pg_auth_members m
                 where m.member = u.oid and (m.roleid <> r.oid or m.admin_option or m.inherit_option))
      then 'check membership'
    else 'scoped'
  end as status
from expected
left join pg_catalog.pg_roles u on u.rolname = login_name
left join pg_catalog.pg_roles r on r.rolname = runtime_role
order by service;
