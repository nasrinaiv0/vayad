-- Read-only operator check. Returns only readiness flags and a count.
-- The same namespace prefix blocks every scheduled and manual deletion.
-- A zero count says nothing about verified off-site restore points.
select
  (select count(*) from pg_catalog.pg_namespace n
    where pg_catalog.starts_with(n.nspname::text, 'vayad_backup')) as blocking_copies,
  exists (
    select from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'vayad_private' and p.proname = 'deletion_report'
      and p.pronargs = 1 and p.prokind = 'f'
  ) as report_installed,
  exists (
    select from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'vayad_private' and p.proname = 'claim_due_deletion'
      and p.pronargs = 0 and p.prokind = 'f'
  ) as scheduler_installed;
