-- Synthetic accounts only. The job reads an invoice only for a follow-up it holds, and only when it is clearly the same invoice.
begin;
insert into auth.users(id,email,created_at) values
('a7000000-0000-4000-8000-000000000001','seven@example.test',now()),
('a7000000-0000-4000-8000-000000000002','eight@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('b7000000-0000-4000-8000-000000000001','a7000000-0000-4000-8000-000000000001','aal1'),
('b7000000-0000-4000-8000-000000000002','a7000000-0000-4000-8000-000000000002','aal1');

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.noon() returns text language sql as $$
  select name from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from clock_timestamp() at time zone name) = 12 limit 1 $$;
create function pg_temp.today() returns date language sql as $$ select (clock_timestamp() at time zone pg_temp.noon())::date $$;
create function pg_temp.digest(n int) returns bytea language sql as $$ select decode(lpad(to_hex(n), 64, '0'), 'hex') $$;
create function pg_temp.did(n int) returns uuid language sql as $$ select ('d7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.save(n int, number text, total text, previous int default null, person int default 1, email text default 'Dirk@Example.test')
returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft(('a7000000-0000-4000-8000-00000000000' || person)::uuid, ('b7000000-0000-4000-8000-00000000000' || person)::uuid,
    'aal1', pg_temp.did(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_build_object('client_name', 'Dirk',
      'draft_number', number, 'payment_terms_days', 0, 'customer', jsonb_build_object('email', email),
      'presentation', jsonb_build_object('sender_label', 'Studio', 'logo_png', 'data:image/png;base64,AAAA', 'background', 'data:image/webp;base64,AAAA'),
      'invoice', jsonb_build_object('currency', 'PHP', 'issue_date', pg_temp.today(), 'due_date', pg_temp.today(),
        'items', jsonb_build_array(jsonb_build_object('description', 'Work', 'quantity', '1', 'unit_price', total))))
      || case when previous is null then '{}'::jsonb else jsonb_build_object('previous_draft_id', pg_temp.did(previous)) end));
end $$;
create function pg_temp.read() returns jsonb language sql as $$
  select vayad_private.read_follow_up_invoice(f.id, f.lease) from vayad_private.follow_ups f where f.id = 'c7000000-0000-4000-8000-000000000001' $$;

do $$
declare
  fn constant regprocedure := 'vayad_private.read_follow_up_invoice(uuid,uuid)';
  person text;
begin
  perform pg_temp.must(has_function_privilege('vayad_follow_up_runner', fn, 'execute'), 'The job cannot read the invoice');
  -- Every other login and role, also those made later.
  for person in select rolname from pg_roles where not rolsuper and rolname !~ '^pg_' and rolname <> 'vayad_follow_up_runner' loop
    perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can read the invoice of a follow-up');
  end loop;
  foreach person in array array['vayad_private.client_estimates','vayad_private.recorded_payments','public.invoice_draft_snapshots','public.invoice_draft_archive'] loop
    perform pg_temp.must(not has_table_privilege('vayad_follow_up_runner', person, 'select'), 'The job can read all of ' || person);
  end loop;
  perform pg_temp.must((select p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = fn), 'Wrong kind of function');
end $$;

do $$
declare
  one constant uuid := 'a7000000-0000-4000-8000-000000000001';
  s1 constant uuid := 'b7000000-0000-4000-8000-000000000001';
  item constant uuid := 'c7000000-0000-4000-8000-000000000001';
  t record;
  found jsonb;
begin
  perform pg_temp.save(1, 'INV-0103', '100.00');
  perform pg_temp.save(9, 'INV-0900', '900.00', person => 2);
  perform vayad_private.save_mailbox(one, s1, 'aal1', 'e7000000-0000-4000-8000-000000000001', 'yahoo', 'studio@example.test', decode(repeat('ab', 64), 'hex'));
  perform vayad_private.accept_mailbox_reading(one, s1, 'aal1', 'e7000000-0000-4000-8000-000000000001', 'v1');
  insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (one, 'monthly', now() - interval '1 day', now() + interval '1 day');
  insert into vayad_private.personal_mailbox_sends(owner_id, send_digest, accepted) values (one, pg_temp.digest(1), true);
  perform vayad_private.start_follow_up(one, s1, 'aal1', item, pg_temp.digest(1), pg_temp.digest(1001), 'v1',
    jsonb_build_object('mailbox_address', 'studio@example.test', 'client_address', 'dirk@example.test', 'business', 'Studio', 'label', 'inv-0103',
      'amount', 'PHP 100.00', 'subject', 'Invoice', 'message_id', '<a@example.test>', 'due_date', pg_temp.today(), 'time_zone', pg_temp.noon(),
      'wording', '{"due":"Hello"}'::jsonb), jsonb_build_array(jsonb_build_object('send_on', pg_temp.today(), 'kind', 'due')));

  -- Only the run that holds the follow-up gets its invoice.
  perform pg_temp.must(pg_temp.read() is null and vayad_private.read_follow_up_invoice(item, null) is null, 'Read without holding the follow-up');
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform pg_temp.must(t.id = item and vayad_private.read_follow_up_invoice(item, gen_random_uuid()) is null, 'Read with another run''s hold');

  -- The stored invoice, what was paid and what is left. The logo comes along, the page background stays behind.
  found := vayad_private.read_follow_up_invoice(t.id, t.lease);
  perform pg_temp.must(found #>> '{snapshot,content,draft_number}' = 'INV-0103' and found #>> '{snapshot,totals,total}' = '100.00'
    and found #>> '{snapshot,content,invoice,items,0,description}' = 'Work' and found #>> '{snapshot,content,presentation,sender_label}' = 'Studio'
    and found->>'paid' = '0' and (found->>'balance')::numeric = 100, 'Wrong invoice: ' || found::text);
  perform pg_temp.must(found #>> '{snapshot,content,presentation,logo_png}' = 'data:image/png;base64,AAAA', 'The logo is missing');
  perform pg_temp.must(not (found #> '{snapshot,content,presentation}') ? 'background', 'The page background came along');
  perform vayad_private.record_payment(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(1), 40, pg_temp.today());
  found := pg_temp.read();
  perform pg_temp.must((found->>'paid')::numeric = 40 and (found->>'balance')::numeric = 60, 'Wrong balance: ' || found::text);

  -- A later save of the same invoice is the one shown, and its payments stay.
  perform pg_temp.save(2, 'INV-0103', '150.00', previous => 1);
  found := pg_temp.read();
  perform pg_temp.must(found #>> '{snapshot,totals,total}' = '150.00' and (found->>'paid')::numeric = 40 and (found->>'balance')::numeric = 110, 'Wrong revision: ' || found::text);

  -- Each doubt is enough to leave the summary out.
  update vayad_private.follow_ups set label = 'INV-0900' where id = item;
  perform pg_temp.must(pg_temp.read() is null, 'Another account''s invoice was read');
  update vayad_private.follow_ups set label = 'Invoice' where id = item;
  perform pg_temp.must(pg_temp.read() is null, 'An invoice without a number was guessed');
  update vayad_private.follow_ups set label = 'INV-0103', client_address = 'other@example.test' where id = item;
  perform pg_temp.must(pg_temp.read() is null, 'Another client got the invoice');
  update vayad_private.follow_ups set client_address = 'DIRK@example.test', due_date = due_date + 1 where id = item;
  perform pg_temp.must(pg_temp.read() is null, 'An invoice with another due date was read');
  update vayad_private.follow_ups set due_date = due_date - 1, amount = 'USD 100.00' where id = item;
  perform pg_temp.must(pg_temp.read() is null, 'An invoice in another currency was read');
  update vayad_private.follow_ups set amount = 'PHP 100.00' where id = item;
  perform pg_temp.must(pg_temp.read() is not null, 'The same invoice was not found again');
  update vayad_private.client_estimates set saved_at = clock_timestamp() + interval '1 minute' where owner_id = one;
  perform pg_temp.must(pg_temp.read() is null, 'An invoice saved after the follow-up began was read');
  update vayad_private.client_estimates set saved_at = now() - interval '1 minute' where owner_id = one;
  perform pg_temp.must(pg_temp.read() is not null, 'The same invoice was not found again');
  -- An invoice without the client's address is still theirs when everything else agrees.
  update vayad_private.client_estimates set client_email = '' where owner_id = one;
  perform pg_temp.must(pg_temp.read() is not null, 'An invoice without an address was not found');
  -- Two invoices with one number, from before numbers were kept apart.
  perform pg_temp.save(3, 'INV-0777', '100.00');
  update vayad_private.client_estimates set draft_number = 'inv-0103' where draft_id = pg_temp.did(3);
  perform pg_temp.must(pg_temp.read() is null, 'One of two invoices with the same number was picked');
  update vayad_private.client_estimates set draft_number = 'INV-0777' where draft_id = pg_temp.did(3);

  perform vayad_private.record_payment(one, s1, 'aal1', gen_random_uuid(), pg_temp.did(2), 110, pg_temp.today());
  -- Nothing is left to pay: the job is told so and nothing else, and it sends no reminder.
  perform pg_temp.must(pg_temp.read() = '{"settled": "paid"}', 'A paid invoice was not reported as paid: ' || coalesce(pg_temp.read()::text, 'nothing'));
  -- Paid is only said of the one certain invoice.
  update vayad_private.follow_ups set client_address = 'other@example.test' where id = item;
  update vayad_private.client_estimates set client_email = 'dirk@example.test' where owner_id = one;
  perform pg_temp.must(pg_temp.read() is null, 'Another client''s invoice was reported as paid');
  update vayad_private.follow_ups set client_address = 'dirk@example.test' where id = item;
  insert into public.invoice_draft_archive(draft_id, owner_id) values (pg_temp.did(2), one);
  perform pg_temp.must(pg_temp.read() = '{"settled": "paid"}', 'A paid invoice in the archive was not reported as paid');
  delete from vayad_private.recorded_payments where owner_id = one and amount = 110;
  perform pg_temp.must(pg_temp.read() is null, 'An archived invoice was shown');
  delete from public.invoice_draft_archive where owner_id = one;
  perform pg_temp.must(pg_temp.read() ? 'snapshot', 'The same invoice was not found again');
  -- An invoice of nothing was never paid.
  update vayad_private.client_estimates set total = 0 where owner_id = one and latest and draft_number = 'INV-0103';
  delete from vayad_private.recorded_payments where owner_id = one;
  perform pg_temp.must(pg_temp.read() is null, 'An invoice of nothing was shown or reported as paid');
end $$;
rollback;
