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
