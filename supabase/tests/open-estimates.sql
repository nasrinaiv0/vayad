-- Synthetic accounts only. What clients still owe comes from one person's newest, unpaid, unarchived estimates.
begin;
insert into auth.users(id,email,created_at) values
('da000000-0000-4000-8000-000000000001','three@example.test',now()),
('da000000-0000-4000-8000-000000000002','four@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('db000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000001','aal1'),
('db000000-0000-4000-8000-000000000002','da000000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(id,owner_id,name,email) values
('dc000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000001','North  Studio','Pay@North.test'),
('dc000000-0000-4000-8000-000000000002','da000000-0000-4000-8000-000000000002','North Studio','');

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.did(n int) returns uuid language sql as $$ select ('dd000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.save(n int, client text, total text, previous int default null, email text default '', currency text default 'PHP') returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft('da000000-0000-4000-8000-000000000001','db000000-0000-4000-8000-000000000001','aal1', pg_temp.did(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_build_object('client_name', client,
      'draft_number', 'EST-' || n, 'payment_terms_days', 30, 'customer', jsonb_build_object('email', email),
      'invoice', jsonb_build_object('currency', currency, 'issue_date', '2026-12-01', 'due_date', '2026-12-31',
        'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', total))))
      || case when previous is null then '{}'::jsonb else jsonb_build_object('previous_draft_id', pg_temp.did(previous)) end));
end $$;

do $$
declare
  one constant uuid := 'da000000-0000-4000-8000-000000000001';
  two constant uuid := 'da000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'db000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'db000000-0000-4000-8000-000000000002';
  fn constant regprocedure := 'vayad_private.read_open_estimates(uuid,uuid,text)';
  person text;
  view jsonb;
begin
  perform pg_temp.must(has_function_privilege('vayad_draft_api', fn, 'execute'), 'The service cannot read open estimates');
  foreach person in array array['anon','authenticated'] loop
    perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can read open estimates');
  end loop;

  perform pg_temp.must(vayad_private.read_open_estimates(one, s1, 'aal1') = '[]'::jsonb, 'An empty account must be an empty list');
  perform pg_temp.save(1, 'north studio ', '1000.00');
  perform pg_temp.save(2, 'North Studio', '1200.00', 1);          -- replaces 1
  perform pg_temp.save(3, 'Renamed since', '50.00', null, 'PAY@north.test');
  perform pg_temp.save(4, 'Someone else', '70.00', null, '', 'USD');
  perform pg_temp.save(5, 'North Studio', '300.00');              -- paid in full below
  perform pg_temp.save(6, 'North Studio', '400.00');              -- archived below
  perform pg_temp.save(7, 'North Studio', '0.00');                -- nothing to pay
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(2), 700, '2026-12-20') = 'saved', 'Part payment refused');
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(5), 300, '2026-12-20') = 'saved', 'Full payment refused');
  insert into public.invoice_draft_archive(draft_id, owner_id) values (pg_temp.did(6), one);

  view := vayad_private.read_open_estimates(one, s1, 'aal1');
  perform pg_temp.must(jsonb_array_length(view) = 3, 'Only open estimates belong here: ' || view::text);
  perform pg_temp.must((select e->>'id' = pg_temp.did(1)::text and e->>'number' = 'EST-2'
    from jsonb_array_elements(view) e where (e->>'balance')::numeric = 500), 'A revised estimate must keep one id and show its newest number');
  perform pg_temp.must((select e->>'balance' = '500.0000' and e->>'currency' = 'PHP' and e->>'due_date' = '2026-12-31' and e->>'client_name' = 'North  Studio'
    from jsonb_array_elements(view) e where (e->>'balance')::numeric = 500), 'The balance must leave out what was paid');
  perform pg_temp.must((select e->>'client_id' = 'dc000000-0000-4000-8000-000000000001'
    from jsonb_array_elements(view) e where (e->>'balance')::numeric = 50), 'A matching email must find the client');
  perform pg_temp.must((select e->'client_id' = 'null'::jsonb and e->'client_name' = 'null'::jsonb and e->>'currency' = 'USD'
    from jsonb_array_elements(view) e where (e->>'balance')::numeric = 70), 'A name outside the directory must stay unnamed');
  perform pg_temp.must(vayad_private.read_open_estimates(two, s2, 'aal1') = '[]'::jsonb, 'Another person''s estimates leaked');
  begin
    perform vayad_private.read_open_estimates(one, s2, 'aal1');
    raise exception 'Another session was accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
