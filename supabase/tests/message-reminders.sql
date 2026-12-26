-- Synthetic accounts only. A plan belongs to one unpaid estimate, and only its owner can see or change it.
begin;
insert into auth.users(id,email,created_at) values
('ea000000-0000-4000-8000-000000000001','five@example.test',now()),
('ea000000-0000-4000-8000-000000000002','six@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('eb000000-0000-4000-8000-000000000001','ea000000-0000-4000-8000-000000000001','aal1'),
('eb000000-0000-4000-8000-000000000002','ea000000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(id,owner_id,name,email,phone,channel) values
('ec000000-0000-4000-8000-000000000001','ea000000-0000-4000-8000-000000000001','North  Studio','Pay@North.test','+639000000001','whatsapp'),
('ec000000-0000-4000-8000-000000000002','ea000000-0000-4000-8000-000000000002','North Studio','','+639000000002','');

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.did(n int) returns uuid language sql as $$ select ('ed000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.save(n int, total text, previous int default null) returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft('ea000000-0000-4000-8000-000000000001','eb000000-0000-4000-8000-000000000001','aal1', pg_temp.did(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_build_object('client_name', 'north studio',
      'draft_number', 'EST-' || n, 'payment_terms_days', 30, 'customer', jsonb_build_object('email', ''),
      'invoice', jsonb_build_object('currency', 'PHP', 'issue_date', '2026-12-01', 'due_date', '2026-12-31',
        'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', total))))
      || case when previous is null then '{}'::jsonb else jsonb_build_object('previous_draft_id', pg_temp.did(previous)) end));
end $$;
create function pg_temp.steps(variadic days int[]) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('send_on', (clock_timestamp() at time zone 'Asia/Manila')::date + d, 'channel', 'whatsapp', 'words', 'Reminder ' || d)) from unnest(days) d
$$;

do $$
declare
  one constant uuid := 'ea000000-0000-4000-8000-000000000001';
  two constant uuid := 'ea000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'eb000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'eb000000-0000-4000-8000-000000000002';
  plan constant uuid := 'ee000000-0000-4000-8000-000000000001';
  zone constant text := 'Asia/Manila';
  fn regprocedure;
  person text;
  bad text;
  view jsonb;
  other uuid;
begin
  foreach fn in array array['vayad_private.list_message_plans(uuid,uuid,text)', 'vayad_private.start_message_plan(uuid,uuid,text,uuid,uuid,text,jsonb)',
      'vayad_private.change_message_plan(uuid,uuid,text,uuid,text)', 'vayad_private.settle_message(uuid,uuid,text,uuid,int,text,boolean)']::regprocedure[] loop
    perform pg_temp.must(has_function_privilege('vayad_draft_api', fn, 'execute'), 'The service cannot use ' || fn);
    foreach person in array array['anon','authenticated'] loop
      perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can use ' || fn);
    end loop;
  end loop;
  foreach person in array array['anon','authenticated','vayad_draft_api'] loop
    perform pg_temp.must(not has_table_privilege(person, 'vayad_private.message_plans', 'select') and not has_table_privilege(person, 'vayad_private.message_steps', 'select'),
      person || ' can read the tables');
  end loop;
  perform pg_temp.must(has_column_privilege('authenticated', 'public.workspace_clients', 'phone', 'update')
    and not has_column_privilege('authenticated', 'public.workspace_clients', 'owner_id', 'update'), 'A person edits how to reach a client, never whose client it is');
  foreach bad in array array['09171234567', '+0171234567', '+63 917 123 4567', '+63917123456789012', 'javascript:1'] loop
    begin
      update public.workspace_clients set phone = bad where owner_id = one;
      raise exception 'Accepted the phone number %', bad;
    exception when check_violation then null; end;
  end loop;
  begin
    update public.workspace_clients set telegram = 'a/b?c=d' where owner_id = one;
    raise exception 'Accepted a link as a username';
  exception when check_violation then null; end;

  perform pg_temp.save(1, '1000.00');
  perform pg_temp.save(2, '1200.00', 1);  -- replaces 1
  perform pg_temp.save(3, '300.00');
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', plan, pg_temp.did(2), zone, pg_temp.steps(7, 0, 3)) = 'saved', 'A plan was refused');
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', plan, pg_temp.did(2), zone, pg_temp.steps(1)) = 'saved', 'Asking twice must not fail');
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(1), zone, pg_temp.steps(1)) = 'running', 'One estimate got two plans');
  perform pg_temp.must(vayad_private.start_message_plan(two, s2, 'aal1', gen_random_uuid(), pg_temp.did(2), zone, pg_temp.steps(1)) = 'missing', 'A stranger planned a message');
  foreach bad in array array['[]', '{}', '[{"send_on":null,"channel":"sms","words":"x"}]', '[{"send_on":"2020-01-01","channel":"sms","words":"x"}]'] loop
    begin
      perform vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(3), zone, bad::jsonb);
      raise exception 'Accepted the steps %', bad;
    exception when invalid_parameter_value then null; end;
  end loop;

  view := vayad_private.list_message_plans(one, s1, 'aal1');
  perform pg_temp.must(jsonb_array_length(view) = 1 and view->0->>'estimate_id' = pg_temp.did(1)::text and view->0->>'number' = 'EST-2'
    and view->0->>'balance' = '1200.00' and view#>>'{0,client,phone}' = '+639000000001', 'The plan shows the wrong estimate: ' || view::text);
  perform pg_temp.must((select array_agg(s->>'words' order by (s->>'position')::int) from jsonb_array_elements(view#>'{0,steps}') s)
    = array['Reminder 0', 'Reminder 3', 'Reminder 7'], 'The messages must be in the order of their days');
  perform pg_temp.must(vayad_private.list_message_plans(two, s2, 'aal1') = '[]'::jsonb, 'Another person''s plan leaked');

  perform pg_temp.must(not vayad_private.settle_message(two, s2, 'aal1', plan, 1, 'sms', true), 'A stranger settled a message');
  perform pg_temp.must(not vayad_private.change_message_plan(two, s2, 'aal1', plan, 'pause'), 'A stranger paused a plan');
  perform vayad_private.change_message_plan(two, s2, 'aal1', plan, 'remove');
  perform pg_temp.must(vayad_private.change_message_plan(one, s1, 'aal1', plan, 'pause'), 'A stranger removed a plan');
  perform pg_temp.must(vayad_private.list_message_plans(one, s1, 'aal1')#>>'{0,status}' = 'paused', 'The plan is not paused');
  perform pg_temp.must(vayad_private.change_message_plan(one, s1, 'aal1', plan, 'continue'), 'The plan does not continue');

  perform pg_temp.must(vayad_private.settle_message(one, s1, 'aal1', plan, 2, 'sms', true), 'A sent message was refused');
  perform pg_temp.must(vayad_private.settle_message(one, s1, 'aal1', plan, 2, 'viber', false), 'Saying it twice must not fail');
  view := vayad_private.list_message_plans(one, s1, 'aal1')#>'{0,steps}';
  perform pg_temp.must(view#>>'{0,status}' = 'skipped' and view#>>'{1,status}' = 'sent' and view#>>'{1,channel}' = 'sms' and view#>>'{2,status}' = 'planned',
    'An older message must close, a later one must stay: ' || view::text);
  perform pg_temp.must(not vayad_private.settle_message(one, s1, 'aal1', plan, 9, 'sms', true), 'A message that does not exist was settled');
  perform vayad_private.settle_message(one, s1, 'aal1', plan, 3, 'whatsapp', false);
  perform pg_temp.must(vayad_private.list_message_plans(one, s1, 'aal1')#>>'{0,status}' = 'finished', 'A plan without messages must finish');
  perform pg_temp.must(not vayad_private.change_message_plan(one, s1, 'aal1', plan, 'continue'), 'A finished plan came back');
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(2), zone, pg_temp.steps(1)) = 'saved', 'A new plan after the first was refused');

  perform vayad_private.record_payment(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(3), 300, '2026-12-20');
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(3), zone, pg_temp.steps(1)) = 'settled', 'A paid estimate got a reminder');
  begin
    perform vayad_private.list_message_plans(one, s2, 'aal1');
    raise exception 'Another session was accepted';
  exception when insufficient_privilege then null; end;

  -- While someone waits for their account to be deleted, no reminder is ready and none can start. Cancelling resumes it.
  insert into public.privacy_requests(requester_id, kind) values (one, 'account_deletion');
  perform pg_temp.must((select bool_and(x->>'status' <> 'active') and bool_or(x->>'status' = 'paused') from jsonb_array_elements(vayad_private.list_message_plans(one, s1, 'aal1')) x),
    'A reminder is ready while the account is being deleted');
  perform pg_temp.save(4, '400.00');
  begin
    perform vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(4), zone, pg_temp.steps(1));
    raise exception 'A plan started while the account is being deleted';
  exception when object_not_in_prerequisite_state then null; end;
  select (x->>'id')::uuid into other from jsonb_array_elements(vayad_private.list_message_plans(one, s1, 'aal1')) x where x->>'status' = 'paused' limit 1;
  begin
    perform vayad_private.change_message_plan(one, s1, 'aal1', other, 'continue');
    raise exception 'A plan continued while the account is being deleted';
  exception when object_not_in_prerequisite_state then null; end;
  perform pg_temp.must(vayad_private.change_message_plan(one, s1, 'aal1', other, 'pause') and vayad_private.change_message_plan(one, s1, 'aal1', other, 'remove'), 'Pausing and removing must still work');
  perform pg_temp.must(vayad_private.start_message_plan(two, s2, 'aal1', gen_random_uuid(), pg_temp.did(4), zone, pg_temp.steps(1)) = 'missing', 'Another account is not leaving');
  update public.privacy_requests set status = 'cancelled' where requester_id = one;
  perform pg_temp.must(vayad_private.start_message_plan(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(4), zone, pg_temp.steps(1)) = 'saved', 'Cancelling the request does not resume reminders');
  perform pg_temp.must(vayad_private.list_message_plans(one, s1, 'aal1') @> '[{"status":"active"}]', 'Reminders stay paused after the request is cancelled');
  delete from public.invoice_drafts where owner_id = one;
  perform pg_temp.must(not exists (select from vayad_private.message_plans m where m.owner_id = one), 'A deleted estimate kept its plan');
end $$;
rollback;
