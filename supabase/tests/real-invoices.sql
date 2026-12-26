-- Synthetic accounts only. Numbers continue by themselves, are used once per account, and the list shows what is open.
begin;
insert into auth.users(id,email,created_at) values
('fa000000-0000-4000-8000-000000000001','seven@example.test',now()),
('fa000000-0000-4000-8000-000000000002','eight@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('fb000000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001','aal1'),
('fb000000-0000-4000-8000-000000000002','fa000000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(id,owner_id,name) values
('fc000000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001','Dirk');

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.did(n int) returns uuid language sql as $$ select ('fd000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.save(who int, n int, number text, due text default '2026-12-31', previous int default null, client text default 'Dirk', total text default '100.00', currency text default 'PHP') returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft(('fa000000-0000-4000-8000-00000000000' || who)::uuid, ('fb000000-0000-4000-8000-00000000000' || who)::uuid, 'aal1', pg_temp.did(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_strip_nulls(jsonb_build_object('client_name', client,
      'draft_number', number, 'payment_terms_days', 30, 'previous_draft_id', case when previous is null then null else pg_temp.did(previous) end,
      'invoice', jsonb_build_object('currency', currency, 'issue_date', '2026-12-01', 'due_date', due,
        'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', total)))))));
  -- The order of saves decides which number is the newest. Inside one transaction the clock has to be moved by hand.
  update vayad_private.client_estimates set saved_at = timestamptz '2026-12-01' + n * interval '1 minute' where draft_id = pg_temp.did(n);
end $$;
create function pg_temp.refused(who int, n int, number text, previous int default null) returns boolean language plpgsql as $$
declare
  named text;
begin
  perform pg_temp.save(who, n, number, '2026-12-31', previous);
  return false;
exception when unique_violation then
  get stacked diagnostics named = constraint_name;
  return named = 'invoice_number_used';
end $$;

do $$
declare
  one constant uuid := 'fa000000-0000-4000-8000-000000000001';
  two constant uuid := 'fa000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'fb000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'fb000000-0000-4000-8000-000000000002';
  fn regprocedure;
  person text;
  page jsonb;
  bad text;
  pair text[];
begin
  foreach fn in array array['vayad_private.read_next_invoice_number(uuid,uuid,text)', 'vayad_private.read_invoices(uuid,uuid,text,text,date,text,uuid,integer)']::regprocedure[] loop
    perform pg_temp.must(has_function_privilege('vayad_draft_api', fn, 'execute'), 'The service cannot use ' || fn);
    foreach person in array array['anon','authenticated'] loop
      perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can use ' || fn);
    end loop;
  end loop;
  perform pg_temp.must(not has_function_privilege('vayad_draft_api', 'vayad_private.next_invoice_number(uuid)', 'execute'), 'The service can read any account''s number');

  -- The next number
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = 'INV-0001', 'The first number is wrong');
  perform pg_temp.save(1, 1, 'INV-0103');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = 'INV-0104', 'The number did not go up');
  perform pg_temp.save(1, 2, 'INV-0099');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = 'INV-0104', 'An older number was proposed again');
  perform pg_temp.save(1, 3, null);
  perform pg_temp.save(1, 4, 'No number');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = 'INV-0104', 'Text without a number stopped the count');
  perform pg_temp.save(1, 5, '2026/9 A');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = '2026/10 A', 'The way of writing was not kept');
  perform pg_temp.save(1, 6, '999999999999999');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = '1000000000000000', 'A long number broke the count');
  perform pg_temp.save(1, 7, '1000000000000000');
  perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = '1000000000000001', 'The count stopped after a long number');
  -- A year at the end isn't what is counted. Every other last group of digits is.
  foreach pair slice 1 in array array[['12/2026', '13/2026'], ['FV 004/2026', 'FV 005/2026'], ['1/12/2026', '2/12/2026'], ['7.3.2026', '8.3.2026'], ['SHOP2-0005-2026', 'SHOP2-0006-2026'],
      ['INV-2026-2027', 'INV-2026-2028'], ['2026-12-2030', '2026-12-2031'], ['INV-2026', 'INV-2027'], ['9/2019', '9/2020'], ['99/2026 B', '100/2026 B'], ['INV-0009', 'INV-0010']] loop
    perform pg_temp.must(vayad_private.number_after(vayad_private.number_parts(pair[1])) = pair[2], pair[1] || ' is followed by ' || coalesce(vayad_private.number_after(vayad_private.number_parts(pair[1])), 'nothing'));
  end loop;
  perform pg_temp.must(vayad_private.number_after(vayad_private.number_parts(repeat('9', 80))) is null, 'A number got longer than an invoice can hold');
  perform pg_temp.must(vayad_private.read_next_invoice_number(two, s2, 'aal1') = 'INV-0001', 'Another account moved this number');
  begin
    perform vayad_private.read_next_invoice_number(one, s2, 'aal1');
    raise exception 'Read a number with someone else''s session';
  exception when insufficient_privilege then null; end;

  -- One number, one invoice
  perform pg_temp.must(pg_temp.refused(1, 20, 'INV-0103') and pg_temp.refused(1, 20, ' inv-0103 '), 'A used number was accepted');
  perform pg_temp.must(not exists (select from public.invoice_drafts where id = pg_temp.did(20)), 'A refused invoice was kept');
  perform pg_temp.save(2, 21, 'INV-0103');
  perform pg_temp.save(1, 8, 'INV-0103', '2026-12-05', 1);  -- replaces 1 and keeps its number
  perform pg_temp.must(pg_temp.refused(1, 20, 'INV-0099', 8), 'A later save took another invoice''s number');
  perform pg_temp.save(1, 9, 'INV-0150', '2026-12-05', 8);
  perform pg_temp.save(1, 10, 'INV-0103');  -- free again
  -- Two invoices that had the same number before this rule can still be saved.
  update vayad_private.client_estimates set draft_number = 'INV-0099' where draft_id = pg_temp.did(10);
  perform pg_temp.save(1, 11, 'INV-0099', '2026-12-31', 10);

  -- The list
  insert into vayad_private.recorded_payments(id, owner_id, draft_id, amount, paid_on) values
    ('fe000000-0000-4000-8000-000000000001', one, pg_temp.did(1), 40, '2026-12-10'), ('fe000000-0000-4000-8000-000000000002', one, pg_temp.did(2), 100, '2026-12-10');
  insert into public.invoice_draft_archive(draft_id, owner_id) values (pg_temp.did(5), one);
  page := vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '', null, 101);
  perform pg_temp.must(jsonb_array_length(page) = 7 and page #>> '{0,number}' = 'INV-0099' and page #>> '{0,client_name}' = 'Dirk'
    and page #>> '{0,client_id}' = 'fc000000-0000-4000-8000-000000000001', 'The list is wrong: ' || page::text);
  page := vayad_private.read_invoices(one, s1, 'aal1', 'overdue', '2026-12-20', '', null, 101);
  perform pg_temp.must(jsonb_array_length(page) = 1 and page #>> '{0,number}' = 'INV-0150' and (page #>> '{0,paid}')::numeric = 40
    and page #>> '{0,root_id}' = pg_temp.did(1)::text, 'Overdue is wrong: ' || page::text);
  perform pg_temp.must(jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'overdue', '2026-12-05', '', null, 101)) = 0, 'Due today is not overdue');
  page := vayad_private.read_invoices(one, s1, 'aal1', 'paid', '2026-12-20', '', null, 101);
  perform pg_temp.must(jsonb_array_length(page) = 1 and page #>> '{0,id}' = pg_temp.did(2)::text, 'Paid is wrong: ' || page::text);
  perform pg_temp.must(jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'open', '2026-12-20', '', null, 101)) = 6, 'Open is wrong');
  page := vayad_private.read_invoices(one, s1, 'aal1', 'archived', '2026-12-20', '', null, 101);
  perform pg_temp.must(jsonb_array_length(page) = 1 and page #>> '{0,number}' = '2026/9 A', 'The archive is wrong: ' || page::text);
  -- Pages follow each other without a gap or a repeat.
  page := vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '', null, 3);
  page := page || vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '', (page #>> '{2,id}')::uuid, 101);
  perform pg_temp.must(jsonb_array_length(page) = 7 and (select count(distinct r ->> 'id') from jsonb_array_elements(page) r) = 7, 'A page is missing something');
  perform pg_temp.must(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '', pg_temp.did(21), 10) is null, 'Followed another account''s invoice');
  perform pg_temp.must(jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', ' DIR', null, 101)) = 7
    and jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '0150', null, 101)) = 1
    and jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '%', null, 101)) = 0
    and jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '_', null, 101)) = 0
    and jsonb_array_length(vayad_private.read_invoices(one, s1, 'aal1', 'all', '2026-12-20', '\', null, 101)) = 0, 'Search is wrong');
  perform pg_temp.must(jsonb_array_length(vayad_private.read_invoices(two, s2, 'aal1', 'all', '2026-12-20', '', null, 101)) = 1, 'Another account''s list is wrong');
  foreach bad in array array['draft', ''] loop
    begin
      perform vayad_private.read_invoices(one, s1, 'aal1', bad, '2026-12-20', '', null, 10);
      raise exception 'Accepted the state %', bad;
    exception when invalid_parameter_value then null; end;
  end loop;

  -- A repeated invoice gets the next number, also when two are made in one run.
  insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (two, 'monthly', now() - interval '1 day', now() + interval '30 days');
  perform pg_temp.save(2, 22, 'INV-0104');
  insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
    select two, pg_temp.did(n), 'monthly', 'UTC', (now() at time zone 'UTC')::date from unnest(array[21, 22]) n;
  perform pg_temp.must(vayad_private.run_recurring_draft_rules(statement_timestamp()) = 2, 'The repeated invoices were not made');
  perform pg_temp.must((select array_agg(e.draft_number order by e.draft_number) from vayad_private.client_estimates e where e.owner_id = two and e.latest)
    = array['INV-0103', 'INV-0104', 'INV-0105', 'INV-0106'], 'The repeated invoices have the wrong numbers');
  -- One account's number never stops the run, which makes everyone's invoices. Without room for the next one it is left out.
  foreach bad in array array['999999999999999', repeat('9', 80)] loop
    -- What the run before made counts as older than this save.
    update vayad_private.client_estimates set saved_at = timestamptz '2026-12-01' where owner_id = two and saved_at = now();
    perform pg_temp.save(2, 30 + length(bad), bad);
    update public.recurring_draft_rules set next_run_at = now() - interval '1 minute' where owner_id = two;
    perform pg_temp.must(vayad_private.run_recurring_draft_rules(statement_timestamp()) = 2, 'A long number stopped the run');
  end loop;
  perform pg_temp.must((select count(*) filter (where e.draft_number in ('1000000000000000', '1000000000000001')) = 2 and count(*) filter (where e.draft_number is null) = 2
    from vayad_private.client_estimates e where e.owner_id = two and e.latest), 'The numbers after a long one are wrong');
end $$;

-- One account can never stop the invoices of the others: not with a number that is taken, and not with a schedule that fails.
do $$
declare
  one constant uuid := 'fa000000-0000-4000-8000-000000000001';
  two constant uuid := 'fa000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'fb000000-0000-4000-8000-000000000001';
  taken text[];
  n int := 200;
  tomorrow constant timestamptz := now() + interval '1 day';
begin
  delete from public.recurring_draft_rules where owner_id in (one, two);
  insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (one, 'monthly', now() - interval '1 day', now() + interval '30 days');
  -- The newest number counts on to one that another invoice has: 2019 and 1234 aren't read as a year, 2020 and 2026 are.
  foreach taken slice 1 in array array[['5/2020', '5/2019', '5/2021'], ['1234-2020', '1234-2019', '1234-2021'], ['7.2020', '7.2019', '7.2021'], ['A5/1/2026', 'A5/0/2026', 'A5/2/2026'],
      ['a1b9/2020', 'a1b9/2019', 'a1b9/2021']] loop
    perform pg_temp.save(1, n, taken[1]);
    perform pg_temp.save(1, n + 1, taken[2]);
    perform pg_temp.must(vayad_private.read_next_invoice_number(one, s1, 'aal1') = taken[3], 'After ' || taken[2] || ' comes ' || coalesce(vayad_private.read_next_invoice_number(one, s1, 'aal1'), 'nothing'));
    n := n + 2;
  end loop;
  perform pg_temp.save(1, 300, '5/2023');
  perform pg_temp.save(1, 301, '5/2018');  -- 5/2019, 5/2020 and 5/2023 are taken
  perform pg_temp.save(2, 302, 'B-7');
  insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
    select who, pg_temp.did(source), 'monthly', 'UTC', (now() at time zone 'UTC')::date from (values (one, 301), (one, 300), (two, 302)) v(who, source);
  -- One that can't be made at all, because its time zone has another name by now. It comes first.
  update public.recurring_draft_rules set timezone = 'Mars/Base' where source_draft_id = pg_temp.did(300);
  update public.recurring_draft_rules set next_run_at = now() - case when source_draft_id = pg_temp.did(300) then interval '2 minutes' else interval '1 minute' end where owner_id in (one, two);
  perform pg_temp.must(vayad_private.run_recurring_draft_rules(statement_timestamp()) = 2, 'One account stopped the invoices of the others');
  perform pg_temp.must(exists (select from vayad_private.client_estimates e where e.owner_id = two and e.latest and e.draft_number = 'B-8'), 'The other account got no invoice');
  perform pg_temp.must((select count(*) from public.recurring_draft_runs r join vayad_private.client_estimates e using (draft_id) where r.owner_id = one and e.draft_number like '5/%') = 1, 'The invoice after a taken number is missing');
  perform pg_temp.must((select next_run_at > now() and next_run_at <= tomorrow and last_generated_at is null from public.recurring_draft_rules where source_draft_id = pg_temp.did(300)), 'A schedule that failed is not tried again the next day');
  -- Repaired, it comes with the next run and keeps its day in the month.
  update public.recurring_draft_rules set timezone = 'UTC' where source_draft_id = pg_temp.did(300);
  perform pg_temp.must(vayad_private.run_recurring_draft_rules(tomorrow) = 1, 'A repaired schedule stayed broken');
  perform pg_temp.must((select extract(day from next_run_at at time zone 'UTC') = extract(day from vayad_private.next_recurring_date(start_date, (tomorrow at time zone 'UTC')::date + 1, 'monthly')) from public.recurring_draft_rules
    where source_draft_id = pg_temp.did(300)), 'A repaired schedule lost its day in the month');
end $$;

-- What was recorded in one currency never counts in another.
do $$
declare
  two constant uuid := 'fa000000-0000-4000-8000-000000000002';
  s2 constant uuid := 'fb000000-0000-4000-8000-000000000002';
  named text;
begin
  perform pg_temp.save(2, 400, 'CUR-1');
  perform pg_temp.save(2, 401, 'CUR-1', previous => 400, currency => 'USD');  -- nothing is recorded yet
  perform pg_temp.must(vayad_private.record_payment(two, s2, 'aal1', 'fe000000-0000-4000-8000-000000000400', pg_temp.did(401), 100, '2026-12-10') = 'saved', 'The payment was refused');
  begin
    perform pg_temp.save(2, 402, 'CUR-1', previous => 401, currency => 'PHP');
    raise exception 'A payment of USD 100 counts as PHP 100';
  exception when check_violation then
    get stacked diagnostics named = constraint_name;
    perform pg_temp.must(named = 'invoice_currency_paid', 'The refusal has no name');
  end;
  perform pg_temp.must(vayad_private.read_invoices(two, s2, 'aal1', 'paid', '2026-12-20', 'CUR-', null, 10) #>> '{0,currency}' = 'USD', 'The refused save changed the invoice');
  perform pg_temp.save(2, 402, 'CUR-1', previous => 401, currency => 'USD', total => '150.00');  -- everything else can change
  -- The person's download names the currency the payment was recorded in, not the one the invoice started with.
  perform pg_temp.must((select record ->> 'currency' from vayad_private.personal_extras(two, 'recorded_payments') where id = 'fe000000-0000-4000-8000-000000000400') = 'USD', 'The download has the wrong currency');
  perform vayad_private.remove_payment(two, s2, 'aal1', 'fe000000-0000-4000-8000-000000000400');
  perform pg_temp.save(2, 403, 'CUR-1', previous => 402, currency => 'PHP');
end $$;

-- An archived invoice stays in the archive when it is saved again.
do $$
declare
  two constant uuid := 'fa000000-0000-4000-8000-000000000002';
  s2 constant uuid := 'fb000000-0000-4000-8000-000000000002';
  found jsonb;
begin
  perform pg_temp.save(2, 500, 'ARC-1');
  insert into public.invoice_draft_archive (owner_id, draft_id) values (two, pg_temp.did(500));
  perform pg_temp.save(2, 501, 'ARC-1', previous => 500, total => '110.00');
  found := vayad_private.read_invoices(two, s2, 'aal1', 'archived', '2026-12-20', 'ARC-', null, 10);
  perform pg_temp.must(jsonb_array_length(found) = 1 and found #>> '{0,id}' = pg_temp.did(501)::text and found #>> '{0,archived}' = 'true', 'A save took the invoice out of the archive');
  perform pg_temp.must(vayad_private.read_invoices(two, s2, 'aal1', 'open', '2026-12-20', 'ARC-', null, 10) = '[]'::jsonb, 'The archived invoice is due again');
  delete from public.invoice_draft_archive where owner_id = two and draft_id = pg_temp.did(501);
  perform pg_temp.save(2, 502, 'ARC-1', previous => 501);
  perform pg_temp.must(vayad_private.read_invoices(two, s2, 'aal1', 'open', '2026-12-20', 'ARC-', null, 10) #>> '{0,id}' = pg_temp.did(502)::text, 'A restored invoice went back to the archive');
end $$;
rollback;
