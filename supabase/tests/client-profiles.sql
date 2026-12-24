-- Synthetic accounts only. A client's page shows their own person's estimates, and money only that person recorded.
begin;
insert into auth.users(id,email,created_at) values
('ca000000-0000-4000-8000-000000000001','one@example.test',now()),
('ca000000-0000-4000-8000-000000000002','two@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('cb000000-0000-4000-8000-000000000001','ca000000-0000-4000-8000-000000000001','aal1'),
('cb000000-0000-4000-8000-000000000002','ca000000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(id,owner_id,name,email) values
('cc000000-0000-4000-8000-000000000001','ca000000-0000-4000-8000-000000000001','North  Studio','Pay@North.test'),
('cc000000-0000-4000-8000-000000000002','ca000000-0000-4000-8000-000000000002','North Studio','pay@north.test');

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.did(n int) returns uuid language sql as $$ select ('cd000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.pay(n int) returns uuid language sql as $$ select ('ce000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.save(n int, client text, total text, previous int default null, email text default '', currency text default 'PHP') returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft('ca000000-0000-4000-8000-000000000001','cb000000-0000-4000-8000-000000000001','aal1', pg_temp.did(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_build_object('client_name', client,
      'draft_number', 'EST-' || n, 'payment_terms_days', 30, 'customer', jsonb_build_object('email', email),
      'invoice', jsonb_build_object('currency', currency, 'issue_date', '2026-12-01', 'due_date', '2026-12-31',
        'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', total))))
      || case when previous is null then '{}'::jsonb else jsonb_build_object('previous_draft_id', pg_temp.did(previous)) end));
end $$;

do $$
declare
  item regclass;
  person text;
  fn regprocedure;
begin
  foreach item in array array['vayad_private.client_estimates','vayad_private.recorded_payments','vayad_private.client_designs']::regclass[] loop
    perform pg_temp.must((select relrowsecurity from pg_class where oid = item), 'No row security on ' || item);
    foreach person in array array['anon','authenticated','vayad_draft_api'] loop
      perform pg_temp.must(not has_table_privilege(person, item, 'select,insert,update,delete'), person || ' can reach ' || item);
    end loop;
  end loop;
  foreach fn in array array[
    'vayad_private.read_client_profile(uuid,uuid,text,uuid)', 'vayad_private.save_client_design(uuid,uuid,text,uuid,jsonb)',
    'vayad_private.save_named_client_design(uuid,uuid,text,uuid,text,text,jsonb)',
    'vayad_private.record_payment(uuid,uuid,text,uuid,uuid,numeric,date)',
    'vayad_private.remove_payment(uuid,uuid,text,uuid)']::regprocedure[] loop
    perform pg_temp.must(has_function_privilege('vayad_draft_api', fn, 'execute'), 'The service cannot run ' || fn);
    foreach person in array array['anon','authenticated'] loop
      perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can run ' || fn);
    end loop;
  end loop;
end $$;

do $$
declare
  one constant uuid := 'ca000000-0000-4000-8000-000000000001';
  two constant uuid := 'ca000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'cb000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'cb000000-0000-4000-8000-000000000002';
  c1 constant uuid := 'cc000000-0000-4000-8000-000000000001';
  c2 constant uuid := 'cc000000-0000-4000-8000-000000000002';
  made constant uuid := 'cc000000-0000-4000-8000-000000000003';
  view jsonb;
begin
  perform pg_temp.save(1, 'north studio ', '1000.00');
  perform pg_temp.save(2, 'North Studio', '1200.00', 1);
  perform pg_temp.save(3, 'Renamed since', '50.00', null, 'PAY@north.test');
  perform pg_temp.save(4, 'Someone else', '70.00');

  view := vayad_private.read_client_profile(one, s1, 'aal1', c1);
  perform pg_temp.must(view #>> '{client,name}' = 'North  Studio' and view->'design' = 'null'::jsonb, 'Client details missing');
  perform pg_temp.must(jsonb_array_length(view->'estimates') = 2, 'Estimates must match by name or email, latest revision only: ' || (view->'estimates')::text);
  perform pg_temp.must((select e->>'total' = '1200.00' and e->>'root_id' = pg_temp.did(1)::text and e->>'paid' = '0' and (e->>'revisions')::int = 2
    from jsonb_array_elements(view->'estimates') e where e->>'id' = pg_temp.did(2)::text), 'Wrong revision shown');
  perform pg_temp.must(vayad_private.read_client_profile(two, s2, 'aal1', c1) is null
    and jsonb_array_length(vayad_private.read_client_profile(two, s2, 'aal1', c2)->'estimates') = 0, 'Another person''s client or estimates leaked');

  -- Payments belong to the whole estimate, never exceed it, and replay safely.
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(1), pg_temp.did(2), 700, '2026-12-20') = 'saved', 'Payment refused');
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(1), pg_temp.did(2), 700, '2026-12-20') = 'saved', 'Replay refused');
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(1), pg_temp.did(2), 600, '2026-12-20') = 'conflict', 'Changed replay accepted');
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(2), pg_temp.did(2), 500.01, '2026-12-20') = 'too_much', 'Overpayment accepted');
  perform pg_temp.must(vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(2), pg_temp.did(1), 10, '2026-12-20') = 'stale', 'Payment on an old revision accepted');
  perform pg_temp.must(vayad_private.record_payment(two, s2, 'aal1', pg_temp.pay(3), pg_temp.did(2), 1, '2026-12-20') = 'missing', 'Another person paid');
  perform pg_temp.must(vayad_private.record_payment(two, s2, 'aal1', pg_temp.pay(1), pg_temp.did(2), 700, '2026-12-20') = 'missing', 'Another person replayed');
  perform pg_temp.save(5, 'North Studio', '1500.00', 2);
  view := vayad_private.read_client_profile(one, s1, 'aal1', c1);
  perform pg_temp.must((select e->>'paid' = '700.0000' and e->>'total' = '1500.00' from jsonb_array_elements(view->'estimates') e where e->>'id' = pg_temp.did(5)::text)
    and jsonb_array_length(view->'payments') = 1, 'A new revision lost its payment');
  perform pg_temp.must(not vayad_private.remove_payment(two, s2, 'aal1', pg_temp.pay(1)), 'Another person removed a payment');
  perform pg_temp.must(vayad_private.remove_payment(one, s1, 'aal1', pg_temp.pay(1)), 'Payment not removed');
  perform pg_temp.must(not exists (select from vayad_private.recorded_payments), 'Removed payment is still there');

  -- The design follows the client; saving for a new name adds that client once.
  perform pg_temp.must(vayad_private.save_client_design(one, s1, 'aal1', c1, '{"design":null}') and not vayad_private.save_client_design(two, s2, 'aal1', c1, '{"design":null}'), 'Wrong design owner');
  view := vayad_private.save_named_client_design(one, s1, 'aal1', made, ' NORTH studio', '', '{"design":{"name":"Navy"}}');
  perform pg_temp.must(view = jsonb_build_object('id', c1, 'name', 'North  Studio', 'created', false)
    and vayad_private.read_client_profile(one, s1, 'aal1', c1) #>> '{design,design,name}' = 'Navy', 'Design not saved for the known client');
  view := vayad_private.save_named_client_design(one, s1, 'aal1', made, 'New Client', 'new@example.test', '{"design":null}');
  perform pg_temp.must((view->>'created')::boolean and (select email = 'new@example.test' and owner_id = one from public.workspace_clients where id = made), 'New client not added');
  view := vayad_private.save_named_client_design(one, s1, 'aal1', gen_random_uuid(), 'new client', '', '{"design":null}');
  perform pg_temp.must(view->>'id' = made::text, 'The same client was added twice');
  begin
    perform vayad_private.save_named_client_design(one, s1, 'aal1', gen_random_uuid(), '  ', '', '{"design":null}');
    raise exception 'A client without a name was saved' using errcode = 'P0001';
  exception when invalid_parameter_value then null; end;
  begin
    perform vayad_private.read_client_profile(one, s2, 'aal1', c1);
    raise exception 'A foreign session was accepted' using errcode = 'P0001';
  exception when insufficient_privilege then null; end;

  -- Deleting the estimate deletes its payments; deleting the client deletes only the design.
  perform vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(4), pg_temp.did(5), 5, '2026-12-20');
  perform vayad_private.record_payment(one, s1, 'aal1', pg_temp.pay(5), pg_temp.did(3), 50, '2026-12-20');
  perform vayad_private.delete_complete_draft(one, s1, 'aal1', pg_temp.did(5));
  perform pg_temp.must((select array_agg(id) from vayad_private.recorded_payments) = array[pg_temp.pay(5)]
    and not exists (select from vayad_private.client_estimates where root_id = pg_temp.did(1)), 'Deleted estimate left records');
  delete from public.workspace_clients where id = c1;
  perform pg_temp.must(not exists (select from vayad_private.client_designs where client_id = c1)
    and exists (select from vayad_private.recorded_payments), 'Wrong records deleted with the client');
end $$;

-- A person's own download includes what they recorded.
set local role authenticated;
select set_config('request.jwt.claim.sub','ca000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"cb000000-0000-4000-8000-000000000001"}',true);
do $$ declare mine jsonb := public.export_personal_records(); begin
  if mine #>> '{recorded_payments,0,amount}' is distinct from '50.0000' or mine #>> '{client_designs,0,client_id}' is distinct from 'cc000000-0000-4000-8000-000000000003'
    or mine->'version' <> '1' then raise exception 'Download misses client records: %', mine; end if;
end $$;
reset role;
delete from auth.users where id = 'ca000000-0000-4000-8000-000000000001';
do $$ begin
  if exists (select from vayad_private.client_estimates where owner_id = 'ca000000-0000-4000-8000-000000000001')
    or exists (select from vayad_private.recorded_payments) or exists (select from vayad_private.client_designs) then
    raise exception 'Account deletion left client records'; end if;
end $$;
rollback;
