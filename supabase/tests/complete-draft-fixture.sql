-- Synthetic fixtures at the hosted 009 boundary, before dump and restore.
insert into auth.users(id) values
 ('91000000-0000-4000-8000-000000000001'), ('91000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
 ('92000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','aal1'),
 ('92000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','aal1'),
 ('92000000-0000-4000-8000-000000000003','91000000-0000-4000-8000-000000000001','aal2');
insert into public.invoice_drafts(id, owner_id, currency, items) values (
  '93000000-0000-4000-8000-000000000002', '91000000-0000-4000-8000-000000000002',
  'PHP', '[{"quantity":"1","unit_price":"1000.00"}]'
);
insert into public.business_profiles(owner_id, profile) values (
  '91000000-0000-4000-8000-000000000002', '{"name":"Historical studio"}'
);
insert into public.recurring_draft_rules(id, owner_id, source_draft_id, cadence, timezone, start_date)
values ('94000000-0000-4000-8000-000000000001', '91000000-0000-4000-8000-000000000002',
        '93000000-0000-4000-8000-000000000002', 'weekly', 'UTC',
        (statement_timestamp() at time zone 'UTC')::date);
insert into public.invoice_drafts(id, owner_id, currency, items) values (
  '93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000002',
  'PHP', '[{"quantity":"1","unit_price":"1000.00"}]'
);
insert into public.recurring_draft_runs(draft_id, owner_id, timezone, scheduled_at)
values ('93000000-0000-4000-8000-000000000003', '91000000-0000-4000-8000-000000000002',
        'UTC', statement_timestamp() - interval '1 day');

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
