-- Synthetic accounts only. A reminder goes out by itself only when the client agreed, the person approved this exact
-- text, the invoice is still open, and the hour and the limits allow it. Everything is checked again when it is claimed.
begin;
create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.person(n int) returns uuid language sql immutable as $$ select ('ea000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.thing(n int) returns uuid language sql immutable as $$ select ('ed000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.code(what text) returns bytea language sql immutable as $$ select sha256(convert_to(what, 'UTF8')) $$;
-- A place where it is now a certain hour, so that the test never depends on when it runs.
create function pg_temp.zone(hour int) returns text language sql as $$
  select z.name from pg_catalog.pg_timezone_names z where z.name ~ '^Etc/GMT[+-][0-9]+$' and extract(hour from now() at time zone z.name) = hour order by z.name limit 1 $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone pg_temp.zone(12))::date $$;
create function pg_temp.save(owner int, n int, total text, client text default 'North Studio', previous int default null) returns void language plpgsql as $$
begin
  perform vayad_private.persist_complete_draft(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(n),
    jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', total), 'content', jsonb_build_object('client_name', client,
      'draft_number', 'INV-' || n, 'payment_terms_days', 30, 'customer', jsonb_build_object('email', ''),
      'invoice', jsonb_build_object('currency', 'PHP', 'issue_date', '2026-12-01', 'due_date', '2026-12-31',
        'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', total))))
      || case when previous is null then '{}'::jsonb else jsonb_build_object('previous_draft_id', pg_temp.thing(previous)) end));
end $$;
create function pg_temp.plan(owner int, n int, estimate int, channel text, variadic days int[]) returns void language plpgsql as $$
begin
  perform pg_temp.must(vayad_private.start_message_plan(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(n), pg_temp.thing(estimate), pg_temp.zone(12),
    (select jsonb_agg(jsonb_build_object('send_on', pg_temp.today() + d, 'channel', channel, 'words', 'Reminder ' || d)) from unnest(days) d)) = 'saved', 'A plan did not start');
end $$;
create function pg_temp.approve(owner int, n int, variadic positions int[]) returns text language plpgsql as $$
declare
  page jsonb := vayad_private.read_message_sending(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(n), 'v1');
begin
  return vayad_private.approve_message_sending(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(n), decode(page->>'seen', 'hex'), positions, 'v1');
end $$;
create function pg_temp.connect(owner int, id int, channel text, provider text, address text, waiting boolean default false) returns jsonb language sql as $$
  select vayad_private.save_message_account(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(id), channel, provider, 'Luna reminders', address,
    '{}', decode(repeat('ab', 40), 'hex'), waiting) $$;
create function pg_temp.ask(owner int, client int, channel text, id int) returns text language sql as $$
  select a.answer || coalesce(' ' || right(a.id::text, 2), '') from vayad_private.ask_message_client(pg_temp.person(owner), pg_temp.person(owner), 'aal1', pg_temp.thing(client),
    channel, pg_temp.thing(id), pg_temp.code('page ' || id)) a $$;
-- One turn of the job: takes, decides and says which plan's message may go out, or null.
create function pg_temp.turn(providers text[] default '{telegram,semaphore}') returns jsonb language plpgsql as $$
declare
  t record;
begin
  select * into t from vayad_private.take_message(providers, 'v1');
  if not found then return null; end if;
  return vayad_private.decide_message(t.plan_id, t.lease, t.position, providers, 'v1') || jsonb_build_object('plan', t.plan_id, 'position', t.position);
end $$;
-- One plan's first reminder as the person sees it.
create function pg_temp.seen(plan int, turn int default 1) returns jsonb language sql as $$
  select (select s - 'words' from jsonb_array_elements(p->'steps') s where (s->>'position')::int = turn) || jsonb_build_object('plan', p->>'status',
      'result', w->>'result', 'provider', w->>'provider')
    from jsonb_array_elements(vayad_private.list_message_plans(pg_temp.person(1), pg_temp.person(1), 'aal1')) p
    left join jsonb_array_elements(vayad_private.list_message_sending(pg_temp.person(1), pg_temp.person(1), 'aal1')) w
      on w->>'plan_id' = p->>'id' and (w->>'position')::int = turn
    where p->>'id' = pg_temp.thing(plan)::text $$;
-- Undoes what an earlier part sent, so that one part's reminders never count for the next.
create function pg_temp.quiet() returns void language sql as $$
  delete from vayad_private.message_plans; delete from vayad_private.message_sends; delete from vayad_private.message_approvals $$;

insert into auth.users(id, email, created_at) select pg_temp.person(n), 'person-' || n || '@example.test', now() from generate_series(1, 2) n;
insert into auth.sessions(id, user_id, aal) select pg_temp.person(n), pg_temp.person(n), 'aal1' from generate_series(1, 2) n;
insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until)
  select pg_temp.person(n), 'annual', now() - interval '1 day', now() + interval '1 year' from generate_series(1, 2) n;
insert into public.business_profiles(owner_id, profile) values (pg_temp.person(1), '{"schemaVersion":1,"use":"business","name":"Luna Studio","bankName":"Example Bank"}');
insert into public.workspace_clients(id, owner_id, name, phone) values (pg_temp.thing(1), pg_temp.person(1), 'North Studio', '+639000000001'),
  (pg_temp.thing(2), pg_temp.person(2), 'North Studio', '+639000000002'), (pg_temp.thing(3), pg_temp.person(1), 'South Studio', '+919000000003'),
  (pg_temp.thing(4), pg_temp.person(1), 'West Studio', '');

-- Who may use what.
do $$
declare
  fn text;
  own constant text[] := array['list_message_accounts', 'begin_message_check', 'save_message_account', 'forget_message_account', 'read_message_client',
    'ask_message_client', 'read_message_sending', 'approve_message_sending', 'stop_message_sending', 'list_message_plans', 'list_message_sending'];
  job constant text[] := array['take_message', 'decide_message', 'release_message', 'finish_message', 'read_message_agreement', 'agree_messages', 'stop_messages',
    'read_message_account', 'hear_message'];
  inner_ones constant text[] := array['message_facts', 'message_fingerprint', 'message_way', 'message_next', 'stop_message_client', 'settle_message_send', 'messages_since',
    'message_client_ways', 'clean_expired_records', 'clean_older_records', 'message_balance', 'message_plan_client', 'message_approved', 'close_message_plan', 'client_said_no',
    'message_same_person', 'message_client_said_no', 'message_history', 'start_message_agreement', 'message_yes', 'drop_message_account',
    'deletion_message_accounts'];
  one regprocedure;
  item text;
  who text;
begin
  foreach fn in array own || job || inner_ones loop
    select p.oid into one from pg_catalog.pg_proc p where p.pronamespace = 'vayad_private'::regnamespace and p.proname = fn;
    perform pg_temp.must(one is not null, fn || ' is missing');
    perform pg_temp.must(has_function_privilege('vayad_draft_api', one, 'execute') = (fn = any(own)), 'The app''s access to ' || fn);
    perform pg_temp.must(has_function_privilege('vayad_message_runner', one, 'execute') = (fn = any(job)), 'The job''s access to ' || fn);
    perform pg_temp.must(has_function_privilege('vayad_privacy_reviewer', one, 'execute') = (fn = 'deletion_message_accounts'), 'The reviewer''s access to ' || fn);
    foreach who in array array['anon', 'authenticated'] loop
      perform pg_temp.must(not has_function_privilege(who, one, 'execute'), who || ' can use ' || fn);
    end loop;
  end loop;
  foreach item in array array['message_accounts', 'message_agreements', 'message_approvals', 'message_sends', 'message_events'] loop
    foreach who in array array['anon', 'authenticated', 'vayad_draft_api', 'vayad_message_runner'] loop
      perform pg_temp.must(not has_table_privilege(who, 'vayad_private.' || item, 'select, insert, update, delete'), who || ' can use ' || item);
    end loop;
  end loop;
  begin
    perform vayad_private.list_message_accounts(pg_temp.person(1), pg_temp.person(2), 'aal1');
    raise exception 'Another person''s session was accepted';
  exception when insufficient_privilege then null; end;
end $$;

-- Connecting: one account for each way, sealed, and never someone else's.
do $$
declare
  view jsonb;
begin
  perform pg_temp.must(pg_temp.ask(1, 1, 'telegram', 40) = 'account', 'Asked without an account');
  view := pg_temp.connect(1, 10, 'telegram', 'telegram', '@luna_bot');
  perform pg_temp.must(not view ? 'credential' and strpos(view::text, 'abab') = 0, 'The app can read the stored access');
  begin
    perform pg_temp.connect(2, 10, 'telegram', 'telegram', '@other_bot');
    raise exception 'Another person took over an account';
  exception when insufficient_privilege then null; end;
  begin
    perform pg_temp.connect(1, 11, 'telegram', 'twilio', '@luna_bot');
    raise exception 'A wrong service was accepted';
  exception when check_violation then null; end;
  perform pg_temp.connect(1, 12, 'telegram', 'telegram', '@luna_new_bot');
  perform pg_temp.must((select count(*) from vayad_private.message_accounts) = 1, 'Two accounts for one way');
  perform pg_temp.connect(1, 10, 'telegram', 'telegram', '@luna_bot');
  perform pg_temp.connect(1, 13, 'sms', 'semaphore', 'LUNA');
  perform pg_temp.connect(1, 14, 'line', 'line', '@luna', true);
  perform pg_temp.must(jsonb_array_length(vayad_private.list_message_accounts(pg_temp.person(1), pg_temp.person(1), 'aal1')) = 3
    and vayad_private.list_message_accounts(pg_temp.person(2), pg_temp.person(2), 'aal1') = '[]', 'The wrong accounts are listed');
  for n in 1..10 loop
    perform pg_temp.must(vayad_private.begin_message_check(pg_temp.person(1), pg_temp.person(1), 'aal1'), 'A try was refused too early');
  end loop;
  perform pg_temp.must(not vayad_private.begin_message_check(pg_temp.person(1), pg_temp.person(1), 'aal1'), 'An eleventh try was allowed');
end $$;

-- Asking and agreeing. The client says yes on their own page, and in Telegram only once they opened the chat.
do $$
declare
  view jsonb;
  noon constant text := pg_temp.zone(12);
begin
  perform pg_temp.must(pg_temp.ask(1, 2, 'telegram', 40) = 'missing', 'Asked someone else''s client');
  perform pg_temp.must(pg_temp.ask(1, 1, 'line', 40) = 'account', 'Asked before the service could reach Vayad');
  perform pg_temp.must(pg_temp.ask(1, 3, 'telegram', 40) = 'country' and pg_temp.ask(1, 4, 'sms', 40) = 'phone', 'Asked where it is not possible');
  perform pg_temp.must(pg_temp.ask(1, 1, 'telegram', 40) = 'saved 40' and pg_temp.ask(1, 1, 'telegram', 41) = 'saved 40', 'Asking twice made a second page');
  perform pg_temp.must(pg_temp.ask(1, 1, 'sms', 42) = 'saved 42', 'Could not ask for SMS');

  view := vayad_private.read_message_agreement(pg_temp.code('page 42'), '{semaphore}');
  perform pg_temp.must(view->>'business' = 'Luna Studio' and view->>'number' = '+63 ••• 001' and (view->>'open')::boolean and strpos(view::text, '900000') = 0, 'The page shows the wrong things');
  perform pg_temp.must(not (vayad_private.read_message_agreement(pg_temp.code('page 42'), '{telegram}')->>'open')::boolean, 'The page is open while SMS is switched off');
  perform pg_temp.must(vayad_private.read_message_agreement(pg_temp.code('page 99'), '{telegram}') is null, 'A made-up link opened a page');
  perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 42'), noon, 'v1', null, '{telegram}') = 'closed'
    and vayad_private.agree_messages(pg_temp.code('page 42'), 'Nowhere', 'v1', null, '{semaphore}') = 'zone'
    and vayad_private.agree_messages(pg_temp.code('page 42'), 'Asia/Kolkata', 'v1', null, '{semaphore}') = 'country'
    and vayad_private.agree_messages(pg_temp.code('page 99'), noon, 'v1', null, '{semaphore}') = 'missing', 'A yes counted that must not');

  perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 40'), noon, 'v1', pg_temp.code('start 1'), '{telegram}') = 'waiting', 'Telegram skipped its own step');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('e1'), 'start', '777', pg_temp.code('start 2'), null)->>'answer' = 'unknown', 'A wrong code opened the chat');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(13), pg_temp.code('e1'), 'start', '777', pg_temp.code('start 1'), null)->>'answer' = 'unknown', 'Another account used the code');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('e2'), 'start', '777', pg_temp.code('start 1'), null) = '{"answer":"agreed","business":"Luna Studio"}', 'The chat did not open');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('e2'), 'stop', '777', null, null)->>'answer' = 'repeated', 'A repeated notice was handled again');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('e3'), 'start', '888', pg_temp.code('start 1'), null)->>'answer' = 'unknown', 'A code worked twice');
  perform pg_temp.must((select state = 'agreed' and reaches = '777' and history->0->>'wording' = 'v1' and history->0->>'business' = 'Luna Studio' and start_digest is null
    from vayad_private.message_agreements where id = pg_temp.thing(40)), 'The yes was not recorded');
end $$;

-- The person's yes, and one message from start to end.
do $$
declare
  page jsonb;
  going jsonb;
  view jsonb;
begin
  perform pg_temp.save(1, 20, '100.00');
  perform pg_temp.plan(1, 50, 20, 'telegram', 0, 7);
  page := vayad_private.read_message_sending(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(50), 'v1');
  perform pg_temp.must(page#>>'{facts,business}' = 'Luna Studio' and page#>>'{facts,number}' = 'INV-20' and page->>'balance' = '100.00' and page#>>'{reachable,telegram}' = 'telegram'
    and page->'on' = 'null' and page->'open' = '[1, 2]', 'The review is incomplete: ' || page::text);
  perform pg_temp.must(vayad_private.read_message_sending(pg_temp.person(2), pg_temp.person(2), 'aal1', pg_temp.thing(50), 'v1') is null
    and vayad_private.approve_message_sending(pg_temp.person(2), pg_temp.person(2), 'aal1', pg_temp.thing(50), decode(page->>'seen', 'hex'), '{1}', 'v1') = 'missing', 'Another person can use a plan');
  perform pg_temp.must(pg_temp.turn() is null, 'Something went out without the person''s yes');
  perform pg_temp.must(vayad_private.approve_message_sending(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(50), pg_temp.code('other'), '{1,2}', 'v1') = 'changed', 'A page the person did not see was approved');
  perform pg_temp.must(pg_temp.approve(1, 50, 1, 2) = 'on', 'The yes was refused');
  view := pg_temp.seen(50);
  perform pg_temp.must(view->>'provider' = 'telegram' and view->'result' = 'null', 'The plan does not say who sends it');

  perform pg_temp.must(pg_temp.turn('{semaphore}') is null and pg_temp.turn('{}') is null, 'A way that is switched off was used');
  perform pg_temp.must(not exists (select from vayad_private.take_message('{telegram}', 'v2')), 'Another wording was sent');
  going := pg_temp.turn();
  perform pg_temp.must(going->>'to' = '777' and going->>'words' = 'Reminder 0' and going->>'balance' = '100.00' and going#>>'{facts,business}' = 'Luna Studio', 'The wrong message was handed over: ' || going::text);
  perform pg_temp.must(pg_temp.turn() is null, 'A claimed message was handed over again');
  perform vayad_private.finish_message((going->>'send_id')::uuid, 'accepted', '4711', null);
  perform vayad_private.finish_message((going->>'send_id')::uuid, 'refused', null, 'other');
  view := pg_temp.seen(50);
  perform pg_temp.must(view->>'status' = 'sent' and view->>'result' = 'accepted' and pg_temp.seen(50, 2)->>'provider' = 'telegram' and view->>'plan' = 'active', 'The result is wrong');

  -- One a day to one client, whatever it is about.
  perform pg_temp.save(1, 21, '50.00');
  perform pg_temp.plan(1, 51, 21, 'telegram', 0);
  perform pg_temp.must(pg_temp.approve(1, 51, 1) = 'on' and pg_temp.turn() is null, 'Two reminders on one day');
end $$;

-- What happens between taking a message and sending it counts.
do $$
declare
  t record;
  every_way constant text[] := '{telegram,semaphore}';
  what text;
begin
  foreach what in array array['paid', 'stopped', 'archived', 'paused', 'changed', 'settled', 'off', 'account', 'phone', 'plan', 'leaving', 'renamed'] loop
    begin
      perform pg_temp.quiet();
      perform pg_temp.save(1, 22, '80.00');
      perform pg_temp.plan(1, 52, 22, 'telegram', 0, 5);
      perform pg_temp.must(pg_temp.approve(1, 52, 1, 2) = 'on', 'Not approved for ' || what);
      select * into t from vayad_private.take_message(every_way, 'v1');
      perform pg_temp.must(t.plan_id = pg_temp.thing(52) and t.position = 1 and t.provider = 'telegram' and t.account_id = pg_temp.thing(10), 'Not taken for ' || what);
      perform pg_temp.must(not exists (select from vayad_private.take_message(every_way, 'v1')), 'Two runs took one message');
      case what
        when 'paid' then perform vayad_private.record_payment(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(60), pg_temp.thing(22), 80.00, '2026-12-05');
        when 'stopped' then perform pg_temp.must(vayad_private.stop_messages(pg_temp.code('page 42')), 'The page could not stop');
        when 'archived' then insert into public.invoice_draft_archive(draft_id, owner_id) values (pg_temp.thing(22), pg_temp.person(1));
        when 'paused' then perform vayad_private.change_message_plan(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(52), 'pause');
        when 'changed' then perform pg_temp.save(1, 23, '90.00', 'North Studio', 22);
        when 'settled' then perform vayad_private.settle_message(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(52), 1, 'telegram', true);
        when 'off' then perform vayad_private.stop_message_sending(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(52));
        when 'account' then perform vayad_private.forget_message_account(pg_temp.person(1), pg_temp.person(1), 'aal1', 'telegram');
        when 'phone' then update public.workspace_clients set phone = '+639000000009' where id = pg_temp.thing(1);
        when 'plan' then update vayad_private.subscription_entitlements set valid_until = now() - interval '1 minute' where owner_id = pg_temp.person(1);
        when 'leaving' then insert into public.privacy_requests(id, requester_id, kind) values (pg_temp.thing(61), pg_temp.person(1), 'account_deletion');
        when 'renamed' then update public.business_profiles set profile = profile || '{"name":"Moon Studio"}' where owner_id = pg_temp.person(1);
      end case;
      perform pg_temp.must(vayad_private.decide_message(t.plan_id, t.lease, t.position, every_way, 'v1') is null, 'Sent although ' || what);
      perform pg_temp.must(not exists (select from vayad_private.message_sends) and pg_temp.turn() is null, 'Offered again although ' || what);
      raise exception using errcode = 'P0999';  -- takes everything of this case back
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- Wrong answers, lost runs and what the person sees then.
do $$
declare
  going jsonb;
  view jsonb;
  t record;
  what text;
begin
  foreach what in array array['unknown', 'refused', 'later', 'reconnect', 'blocked', 'stopped', 'lost', 'failed'] loop
    begin
      perform pg_temp.quiet();
      perform pg_temp.save(1, 24, '80.00');
      perform pg_temp.plan(1, 53, 24, 'telegram', 0);
      perform pg_temp.must(pg_temp.approve(1, 53, 1) = 'on', 'Not approved for ' || what);
      going := pg_temp.turn();
      if what = 'lost' then
        update vayad_private.message_sends set claimed_at = clock_timestamp() - interval '4 minutes';
        perform pg_temp.turn();
      elsif what = 'failed' then
        perform vayad_private.finish_message((going->>'send_id')::uuid, 'accepted', 'wamid-1', null);
        perform vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('f1'), 'failed', '', null, 'wamid-1');
      else
        perform vayad_private.finish_message((going->>'send_id')::uuid, what, null, null);
      end if;
      view := pg_temp.seen(53);
      if what in ('unknown', 'lost') then
        perform pg_temp.must(view->>'status' = 'skipped' and view->>'result' = 'unknown' and view->>'plan' = 'finished', 'A message that may be out was offered again: ' || view::text);
      elsif what in ('refused', 'failed', 'blocked', 'stopped') then
        perform pg_temp.must(view->>'status' = 'planned' and view->>'result' = 'refused' and view->>'plan' = 'active' and view->'provider' = 'null', what || ' is not with the person: ' || view::text);
      else
        perform pg_temp.must(view->>'status' = 'planned' and view->'result' = 'null'
          and (select retry_at > clock_timestamp() + interval '50 minutes' from vayad_private.message_approvals), what || ' was not put off: ' || view::text);
      end if;
      perform pg_temp.must((select refused from vayad_private.message_accounts where id = pg_temp.thing(10)) = (what = 'reconnect'), 'The account''s state after ' || what);
      perform pg_temp.must((select opted_out from public.workspace_clients where id = pg_temp.thing(1)) = (what = 'stopped'), 'The client''s no after ' || what);
      perform pg_temp.must((select state from vayad_private.message_agreements where id = pg_temp.thing(40)) = case when what in ('blocked', 'stopped') then 'stopped' else 'agreed' end, 'The yes after ' || what);
      perform pg_temp.must(pg_temp.turn() is null, 'Sent again after ' || what);
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;

  -- Access that can't be read any more.
  begin
    perform pg_temp.quiet();
    perform pg_temp.save(1, 24, '80.00');
    perform pg_temp.plan(1, 53, 24, 'telegram', 0);
    perform pg_temp.approve(1, 53, 1);
    select * into t from vayad_private.take_message('{telegram}', 'v1');
    perform vayad_private.release_message(t.plan_id, gen_random_uuid(), t.account_id);
    perform pg_temp.must(not (select refused from vayad_private.message_accounts where id = t.account_id), 'An old run changed an account');
    perform vayad_private.release_message(t.plan_id, t.lease, t.account_id);
    perform pg_temp.must((select refused from vayad_private.message_accounts where id = t.account_id), 'Access that can''t be read was kept');
    raise exception using errcode = 'P0999';
  exception when sqlstate 'P0999' then null; end;
end $$;

-- Hours, days and limits.
do $$
declare
  what text;
begin
  foreach what in array array['night', 'week', 'month', 'by hand', 'by email', 'not yet', 'too late', 'newer by hand', 'not approved', 'yesterday', 'fine'] loop
    begin
      perform pg_temp.quiet();
      perform pg_temp.save(1, 25, '80.00');
      perform pg_temp.plan(1, 54, 25, 'telegram', 1, 2);
      perform pg_temp.approve(1, 54, variadic case what when 'not approved' then '{2}'::int[] else '{1,2}' end);
      update vayad_private.message_steps set send_on = pg_temp.today() + case what when 'not yet' then 1 when 'too late' then -2 when 'yesterday' then -1 when 'newer by hand' then -1 else 0 end where position = 1;
      if what = 'newer by hand' then update vayad_private.message_steps set send_on = pg_temp.today(), channel = 'viber' where position = 2; end if;
      update vayad_private.message_approvals set digest = vayad_private.message_fingerprint(plan_id, 'v1');
      case what
        when 'night' then update vayad_private.message_agreements set time_zone = pg_temp.zone(3);
        when 'week' then insert into vayad_private.message_sends(owner_id, client_id, position, channel, status, claimed_at, settled_at)
          select pg_temp.person(1), pg_temp.thing(1), 1, 'sms', 'accepted', now() - n * interval '2 days', now() from generate_series(1, 3) n;
        when 'month' then insert into vayad_private.message_sends(owner_id, client_id, position, channel, status, claimed_at, settled_at)
          select pg_temp.person(1), pg_temp.thing(1), 1, 'sms', 'unknown', now() - interval '8 days' - n * interval '1 day', now() from generate_series(1, 10) n;
        when 'by hand' then
          perform pg_temp.save(1, 26, '10.00');
          perform pg_temp.plan(1, 55, 26, 'viber', 0);
          perform vayad_private.settle_message(pg_temp.person(1), pg_temp.person(1), 'aal1', pg_temp.thing(55), 1, 'viber', true);
        when 'by email' then
          update public.workspace_clients set email = 'Pay@north.example.test' where id = pg_temp.thing(1);
          insert into vayad_private.follow_ups(id, owner_id, send_digest, choice_digest, mailbox_address, client_address, business, label, amount, subject, message_id, due_date, time_zone, wording)
            values (pg_temp.thing(70), pg_temp.person(1), pg_temp.code('a'), pg_temp.code('b'), 'luna@example.test', 'pay@north.example.test', 'Luna Studio', 'INV-9', 'PHP 1.00', 'Invoice', '<1@example.test>', '2027-01-10', 'UTC', '{}');
          insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind, status, settled_at) values (pg_temp.thing(70), '2027-01-10', 'due', 'sent', now());
        else null;
      end case;
      perform pg_temp.must((pg_temp.turn() is not null) = (what in ('yesterday', 'fine')), 'The rule for "' || what || '" is wrong');
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- The job looks closely only at reminders whose hour has come, so finished plans and clients who are asleep never slow it down.
do $$
declare
  what text;
  looked bigint;
begin
  perform set_config('track_functions', 'all', true);
  foreach what in array array['asleep', 'finished', 'next week', 'not approved', 'ready'] loop
    begin
      perform pg_temp.quiet();
      perform pg_temp.save(1, 33, '80.00');
      perform pg_temp.plan(1, 34, 33, 'telegram', 0, 1);
      perform pg_temp.approve(1, 34, variadic case what when 'not approved' then '{2}'::int[] else '{1}' end);
      case what
        when 'asleep' then update vayad_private.message_agreements set time_zone = pg_temp.zone(3);
        when 'finished' then update vayad_private.message_steps set status = 'sent', settled_at = now(); perform vayad_private.close_message_plan(pg_temp.thing(34));
        when 'next week' then update vayad_private.message_steps set send_on = send_on + 7;
        else null;
      end case;
      select coalesce(sum(calls), 0) into looked from pg_catalog.pg_stat_xact_user_functions where funcname = 'message_next';
      perform vayad_private.take_message('{telegram}', 'v1');
      select coalesce(sum(calls), 0) - looked into looked from pg_catalog.pg_stat_xact_user_functions where funcname = 'message_next';
      perform pg_temp.must((looked > 0) = (what = 'ready'), 'The job looked closely ' || looked || ' times at a reminder that is ' || what);
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- A stop ends every way at once, and only the client's own yes starts again.
do $$
begin
  perform pg_temp.quiet();
  perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 42'), pg_temp.zone(12), 'v1', null, '{semaphore}') = 'agreed', 'SMS was not agreed');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('s1'), 'stop', '555', null, null)->>'answer' = 'unknown'
    and (select count(*) from vayad_private.message_agreements where state = 'agreed') = 2, 'A stranger stopped a client''s reminders');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(10), pg_temp.code('s2'), 'stop', '777', null, null)->>'answer' = 'stopped', 'STOP was not understood');
  perform pg_temp.must((select count(*) from vayad_private.message_agreements where state = 'stopped') = 2 and (select opted_out from public.workspace_clients where id = pg_temp.thing(1)), 'STOP left a way open');
  update public.workspace_clients set opted_out = false where id = pg_temp.thing(1);
  perform pg_temp.save(1, 27, '80.00');
  perform pg_temp.plan(1, 56, 27, 'telegram', 0);
  perform pg_temp.must(pg_temp.approve(1, 56, 1) = 'agreement', 'The person took back the client''s stop');
  perform pg_temp.must(pg_temp.ask(1, 1, 'telegram', 43) = 'stopped 40', 'A client who stopped was asked again');
  perform pg_temp.connect(1, 15, 'telegram', 'telegram', '@luna_third_bot');
  -- They wrote STOP, so the page isn't enough. START counts in the new bot too, and a stop on the page can be taken back there.
  perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 42'), pg_temp.zone(12), 'v2', null, '{semaphore}') = 'elsewhere', 'The link took back a STOP');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('s4'), 'again', '777', null, null)->>'answer' = 'agreed', 'START was not understood');
  perform pg_temp.must((select state = 'agreed' and sender = '@luna_third_bot' from vayad_private.message_agreements where id = pg_temp.thing(40)), 'START in the new bot did not count');
  perform pg_temp.must(vayad_private.stop_messages(pg_temp.code('page 40'))
    and vayad_private.agree_messages(pg_temp.code('page 42'), pg_temp.zone(12), 'v2', null, '{semaphore}') = 'agreed', 'The client could not start again');
  perform pg_temp.must((select jsonb_array_length(history) = 3 from vayad_private.message_agreements where id = pg_temp.thing(42))
    and (select state = 'stopped' from vayad_private.message_agreements where id = pg_temp.thing(40)), 'The client''s new yes is wrong');
  -- Another number is another person until they say yes.
  update public.workspace_clients set phone = '+639000000008' where id = pg_temp.thing(1);
  perform pg_temp.must(pg_temp.ask(1, 1, 'sms', 44) = 'saved 44', 'A new number was not asked');
  perform pg_temp.must(vayad_private.read_message_agreement(pg_temp.code('page 42'), '{semaphore}') is null
    and (select state = 'asked' and jsonb_array_length(history) = 3 from vayad_private.message_agreements where id = pg_temp.thing(44)), 'A new number kept the old yes');
end $$;

-- The business has its client's link, so after a stop from the client's own number or chat only that can start again.
do $$
declare
  one constant uuid := pg_temp.person(1);
  noon constant text := pg_temp.zone(12);
  services constant text[] := '{telegram,semaphore,twilio,whatsapp}';
  provider text;
  sms uuid;
begin
  foreach provider in array array['twilio', 'whatsapp', 'semaphore'] loop
    begin
      perform pg_temp.quiet();
      delete from vayad_private.message_agreements;
      update public.workspace_clients set phone = '+15005550001', email = 'pay@north.example.test', opted_out = false where id = pg_temp.thing(1);
      sms := pg_temp.thing(case provider when 'twilio' then 16 when 'whatsapp' then 17 else 13 end);
      perform pg_temp.connect(1, 16, 'sms', 'twilio', '+15005550006') where provider = 'twilio';
      perform pg_temp.connect(1, 17, 'whatsapp', 'whatsapp', '100200300400') where provider = 'whatsapp';
      perform pg_temp.connect(1, 15, 'telegram', 'telegram', '@luna_third_bot');
      perform pg_temp.ask(1, 1, case provider when 'whatsapp' then 'whatsapp' else 'sms' end, 45);
      perform pg_temp.ask(1, 1, 'telegram', 46);
      perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 45'), noon, 'v1', null, services) = 'agreed', 'No first yes for ' || provider);
      perform vayad_private.agree_messages(pg_temp.code('page 46'), noon, 'v1', pg_temp.code('start 46'), services);
      perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('g1'), 'start', '777', pg_temp.code('start 46'), null);
      perform pg_temp.save(1, 29, '80.00');
      perform pg_temp.plan(1, 57, 29, case provider when 'whatsapp' then 'whatsapp' else 'sms' end, 0);
      perform pg_temp.must(pg_temp.approve(1, 57, 1) = 'on', 'Not approved for ' || provider);

      if provider = 'semaphore' then
        perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('g2'), 'stop', '777', null, null);
      else
        perform vayad_private.hear_message(sms, pg_temp.code('g2'), 'stop', '+15005550001', null, null);
      end if;
      perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 45'), noon, 'v1', null, services) = case provider when 'semaphore' then 'elsewhere' else 'reply' end,
        'The link took back a stop from the client''s own number at ' || provider);
      -- The other way isn't a way around it: neither the old link in another chat, nor a new page.
      perform vayad_private.agree_messages(pg_temp.code('page 46'), noon, 'v1', pg_temp.code('start 47'), services);
      perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('g3'), 'start', '999', pg_temp.code('start 47'), null)->>'answer' = 'elsewhere', 'Another chat took back a stop');
      update public.workspace_clients set opted_out = false where id = pg_temp.thing(1);
      update public.workspace_clients set phone = '+15005550002' where id = pg_temp.thing(1);
      perform pg_temp.must(pg_temp.ask(1, 1, case provider when 'whatsapp' then 'whatsapp' else 'sms' end, 48) like 'stopped%', 'Another number took back a stop');
      update public.workspace_clients set phone = '+15005550001' where id = pg_temp.thing(1);
      perform pg_temp.must(vayad_private.client_said_no(one, 'pay@north.example.test') and pg_temp.turn(services) is null
        and vayad_private.read_message_client(one, one, 'aal1', pg_temp.thing(1)) #>> '{ways,0,state}' = 'stopped'
        and vayad_private.read_message_client(one, one, 'aal1', pg_temp.thing(1)) #>> '{ways,1,state}' = 'stopped', 'The stop was undone at ' || provider);
      update vayad_private.message_agreements set start_until = now() - interval '1 minute' where start_until is not null;
      perform vayad_private.clean_expired_records();
      perform pg_temp.must((select bool_and(state = 'stopped') from vayad_private.message_agreements), 'A stop became an open question at ' || provider);

      -- START from the same number or chat is the client's own yes. The person approves the texts again after it.
      if provider = 'semaphore' then
        perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('g4'), 'again', '999', null, null)->>'answer' = 'unknown', 'A stranger started reminders');
        perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('g5'), 'again', '777', null, null)->>'answer' = 'agreed', 'START was not understood');
        perform pg_temp.must((select state from vayad_private.message_agreements where id = pg_temp.thing(45)) = 'stopped', 'START in one app started another');
        perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page 45'), noon, 'v1', null, services) = 'agreed', 'SMS could not start again');
      else
        perform pg_temp.must(vayad_private.hear_message(sms, pg_temp.code('g4'), 'again', '+15005550009', null, null)->>'answer' = 'unknown', 'A stranger started reminders');
        perform pg_temp.must(vayad_private.hear_message(sms, pg_temp.code('g5'), 'again', '+15005550001', null, null)->>'answer' = 'agreed', 'START was not understood');
      end if;
      perform pg_temp.must((select state = 'agreed' and no_at is null and history #>> '{-1,what}' = 'agreed' from vayad_private.message_agreements where id = pg_temp.thing(45))
        and not (select opted_out from public.workspace_clients where id = pg_temp.thing(1)), 'The new yes was not recorded at ' || provider);
      perform pg_temp.must(pg_temp.turn(services) is null, 'An approval from before the stop still counted at ' || provider);
      perform pg_temp.must(pg_temp.approve(1, 57, 1) = 'on' and pg_temp.turn(services) is not null, 'Nothing goes out after a new yes and a new approval at ' || provider);
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- A client who is saved twice is one person: the limits and a stop count for the number, not for the record.
do $$
declare
  one constant uuid := pg_temp.person(1);
  noon constant text := pg_temp.zone(12);
begin
  perform pg_temp.quiet();
  delete from vayad_private.message_agreements;
  delete from vayad_private.message_accounts where channel = 'telegram';
  update public.workspace_clients set phone = '+639000000001', opted_out = false where id = pg_temp.thing(1);
  insert into public.workspace_clients(id, owner_id, name, phone) values (pg_temp.thing(5), one, 'North Studio Manila', '+639000000001'), (pg_temp.thing(6), one, 'East Studio', '+639000000006');
  for n in 0..2 loop
    perform pg_temp.ask(1, (array[1, 5, 6])[n + 1], 'sms', 33 + n);
    perform pg_temp.must(vayad_private.agree_messages(pg_temp.code('page ' || 33 + n), noon, 'v1', null, '{semaphore}') = 'agreed', 'No yes for one of three clients');
    perform pg_temp.save(1, 90 + n, '80.00', (array['North Studio', 'North Studio Manila', 'East Studio'])[n + 1]);
    perform pg_temp.plan(1, 95 + n, 90 + n, 'sms', 0);
    perform pg_temp.must(pg_temp.approve(1, 95 + n, 1) = 'on', 'Not approved for one of three clients');
  end loop;
  perform pg_temp.must(pg_temp.turn() is not null and pg_temp.turn() is not null and pg_temp.turn() is null, 'Not one reminder for each of two people');
  perform pg_temp.must((select count(*) = 2 and count(distinct g.reaches) = 2 from vayad_private.message_sends s join vayad_private.message_agreements g on g.client_id = s.client_id),
    'Two reminders to one number on one day');
  perform vayad_private.stop_messages(pg_temp.code('page 33'));
  perform pg_temp.must((select count(*) from vayad_private.message_agreements where state = 'stopped') = 2
    and (select count(*) from public.workspace_clients where opted_out) = 2 and (select state = 'agreed' from vayad_private.message_agreements where id = pg_temp.thing(35)), 'A stop on the page left another record open');
  -- A new record with the same number isn't a way around it.
  insert into public.workspace_clients(id, owner_id, name, phone) values (pg_temp.thing(7), one, 'North Studio again', '+639000000001');
  perform pg_temp.must(pg_temp.ask(1, 7, 'sms', 98) like 'stopped%', 'A new record of the same number was asked');
  raise exception using errcode = 'P0999';
exception when sqlstate 'P0999' then null;
end $$;

-- A message that may mean stop pauses that one way. It isn't the client's clear no to everything.
do $$
begin
  perform pg_temp.quiet();
  delete from vayad_private.message_agreements;
  update public.workspace_clients set opted_out = false where id = pg_temp.thing(1);
  perform pg_temp.ask(1, 1, 'telegram', 37);
  perform pg_temp.ask(1, 1, 'sms', 36);
  perform vayad_private.agree_messages(pg_temp.code('page 36'), pg_temp.zone(12), 'v1', null, '{semaphore}');
  perform vayad_private.agree_messages(pg_temp.code('page 37'), pg_temp.zone(12), 'v1', pg_temp.code('start 37'), '{telegram}');
  perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('u1'), 'start', '777', pg_temp.code('start 37'), null);
  perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('u2'), 'unsure', '777', null, null);
  perform pg_temp.must((select state = 'stopped' and no_at is null and history #>> '{-1,what}' = 'unsure' from vayad_private.message_agreements where id = pg_temp.thing(37))
    and (select state = 'agreed' from vayad_private.message_agreements where id = pg_temp.thing(36))
    and not (select opted_out from public.workspace_clients where id = pg_temp.thing(1)), 'An unclear message did not pause exactly one way');
  raise exception using errcode = 'P0999';
exception when sqlstate 'P0999' then null;
end $$;

-- WhatsApp writes some numbers another way than people save them, such as those in Mexico. It says so when it takes a message.
do $$
declare
  going jsonb;
begin
  perform pg_temp.quiet();
  delete from vayad_private.message_agreements;
  update public.workspace_clients set phone = '+525512345678', opted_out = false where id = pg_temp.thing(1);
  perform pg_temp.connect(1, 17, 'whatsapp', 'whatsapp', '100200300400');
  perform pg_temp.ask(1, 1, 'whatsapp', 38);
  perform vayad_private.agree_messages(pg_temp.code('page 38'), pg_temp.zone(12), 'v1', null, '{whatsapp}');
  perform pg_temp.save(1, 32, '80.00');
  perform pg_temp.plan(1, 59, 32, 'whatsapp', 0);
  perform pg_temp.approve(1, 59, 1);
  going := pg_temp.turn('{whatsapp}');
  perform vayad_private.finish_message((going->>'send_id')::uuid, 'accepted', 'wamid-2', null, '+5215512345678');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(17), pg_temp.code('w1'), 'stop', '+5215512345679', null, null)->>'answer' = 'unknown', 'A stranger stopped a client''s reminders');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(17), pg_temp.code('w2'), 'stop', '+5215512345678', null, null)->>'answer' = 'stopped', 'STOP from Mexico was not recognised');
  perform pg_temp.must((select state from vayad_private.message_agreements where id = pg_temp.thing(38)) = 'stopped', 'STOP from Mexico left the way open');
  perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(17), pg_temp.code('w3'), 'again', '+5215512345678', null, null)->>'answer' = 'agreed', 'START from Mexico was not recognised');
  perform pg_temp.must((select state = 'agreed' and reaches = '+525512345678' from vayad_private.message_agreements where id = pg_temp.thing(38)), 'START changed the number that reminders go to');
  raise exception using errcode = 'P0999';
exception when sqlstate 'P0999' then null;
end $$;

-- While an account is away nobody hears a STOP, so a yes from before is asked again when it comes back.
do $$
declare
  one constant uuid := pg_temp.person(1);
  noon constant text := pg_temp.zone(12);
  what text;
begin
  foreach what in array array['disconnected', 'replaced', 'connected again without a gap'] loop
    begin
      perform pg_temp.quiet();
      delete from vayad_private.message_agreements;
      update public.workspace_clients set opted_out = false where id = pg_temp.thing(1);
      perform pg_temp.ask(1, 1, 'telegram', 49);
      perform pg_temp.ask(1, 1, 'sms', 39);
      perform vayad_private.agree_messages(pg_temp.code('page 39'), noon, 'v1', null, '{semaphore}');
      perform vayad_private.agree_messages(pg_temp.code('page 49'), noon, 'v1', pg_temp.code('start 49'), '{telegram}');
      perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('h1'), 'start', '777', pg_temp.code('start 49'), null);
      perform pg_temp.save(1, 31, '80.00');
      perform pg_temp.plan(1, 58, 31, 'telegram', 0);
      perform pg_temp.must(pg_temp.approve(1, 58, 1) = 'on', 'Not approved before it was ' || what);
      case what
        when 'disconnected' then
          perform vayad_private.forget_message_account(one, one, 'aal1', 'telegram');
          perform pg_temp.must(vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('h2'), 'stop', '777', null, null)->>'answer' = 'missing', 'An account that is gone heard something');
        when 'replaced' then perform pg_temp.connect(1, 18, 'telegram', 'telegram', '@luna_fourth_bot');
        else null;
      end case;
      perform pg_temp.connect(1, case what when 'connected again without a gap' then 15 else 19 end, 'telegram', 'telegram', '@luna_third_bot');
      perform pg_temp.must((select state from vayad_private.message_agreements where id = pg_temp.thing(49)) = case what when 'connected again without a gap' then 'agreed' else 'asked' end
        and (pg_temp.turn() is null) = (what <> 'connected again without a gap'), 'A yes from before the gap counted after it was ' || what);
      perform pg_temp.must((select state = 'agreed' from vayad_private.message_agreements where id = pg_temp.thing(39)), 'Another way lost its yes');
      if what = 'disconnected' then
        -- Telegram keeps what was written meanwhile and passes it on now.
        perform vayad_private.hear_message(pg_temp.thing(19), pg_temp.code('h2'), 'stop', '777', null, null);
        perform pg_temp.must((select bool_and(state = 'stopped' and by_reply) from vayad_private.message_agreements), 'A STOP from the gap was lost');
      end if;
      perform vayad_private.forget_message_account(one, one, 'aal1', 'sms');
      perform pg_temp.connect(1, 13, 'sms', 'semaphore', 'LUNA');
      perform pg_temp.must(what = 'disconnected' or (select state = 'agreed' from vayad_private.message_agreements where id = pg_temp.thing(39)), 'A way that hears nothing lost its yes');
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- "You won't get automatic reminders, in any app or by email" is what the client's page says after a stop.
do $$
declare
  one constant uuid := pg_temp.person(1);
  what text;
  f vayad_private.follow_ups;
begin
  foreach what in array array['their page', 'their reply', 'an address only on the invoice', 'another client', 'the switch on their card'] loop
    begin
      perform pg_temp.quiet();
      update public.workspace_clients set email = case what when 'an address only on the invoice' then '' else 'Pay@North.example.test' end, opted_out = false where id = pg_temp.thing(1);
      update vayad_private.message_agreements set state = 'agreed', reaches = '777', agreed_at = now(), no_at = null, by_reply = false, time_zone = 'UTC', wording = 'v1' where id = pg_temp.thing(40);
      perform pg_temp.save(1, 28, '80.00');
      update vayad_private.client_estimates set client_email = 'pay@north.example.test' where draft_id = pg_temp.thing(28) and what = 'an address only on the invoice';
      insert into vayad_private.personal_mailboxes(id, owner_id, provider, address, credential, reads_version, reads_accepted_at)
        values (pg_temp.thing(80), one, 'gmail', 'luna@example.test', decode(repeat('ab', 40), 'hex'), 'v1', now());
      insert into vayad_private.follow_ups(id, owner_id, send_digest, choice_digest, mailbox_address, client_address, business, label, amount, subject, message_id, due_date, time_zone, wording)
        values (pg_temp.thing(81), one, pg_temp.code('c'), pg_temp.code('d'), 'luna@example.test', case what when 'another client' then 'other@example.test' else 'pay@north.example.test' end,
          'Luna Studio', 'INV-28', 'PHP 80.00', 'Invoice', '<2@example.test>', '2027-01-10', pg_temp.zone(12), '{}');
      insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (pg_temp.thing(81), pg_temp.today(), 'due');
      select * into f from vayad_private.follow_ups where id = pg_temp.thing(81);
      perform pg_temp.must(vayad_private.follow_up_allowed(f, 'v1', '{gmail}'), 'The email reminder was not ready before ' || what);
      case what
        when 'their page' then perform vayad_private.stop_messages(pg_temp.code('page 40'));
        when 'the switch on their card' then update public.workspace_clients set opted_out = true where id = pg_temp.thing(1);
        else perform vayad_private.hear_message(pg_temp.thing(15), pg_temp.code('s3'), 'stop', '777', null, null);
      end case;
      perform pg_temp.must(exists (select from vayad_private.take_follow_up('v1', '{gmail}')) = (what = 'another client'), 'An email reminder went out after a stop on ' || what);
      perform pg_temp.must(vayad_private.list_follow_ups(one, one, 'aal1') #>> '{items,0,reason}' is not distinct from case what when 'another client' then null else 'stop' end, 'The person doesn''t see the stop on ' || what);
      -- What the business does can't take back the client's own stop.
      if what not in ('another client', 'the switch on their card') then
        update public.workspace_clients set opted_out = false where id = pg_temp.thing(1);
        perform vayad_private.change_follow_up(one, one, 'aal1', pg_temp.thing(81), 'continue');
        perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{gmail}'))
          and vayad_private.list_follow_ups(one, one, 'aal1') #>> '{items,0,status}' = 'paused', 'The business took back the stop on ' || what);
      end if;
      raise exception using errcode = 'P0999';
    exception when sqlstate 'P0999' then null; end;
  end loop;
end $$;

-- Old rows leave, and one account's removal takes everything with it.
do $$
begin
  insert into vayad_private.message_sends(owner_id, client_id, position, channel, status, claimed_at, settled_at)
    values (pg_temp.person(1), pg_temp.thing(1), 1, 'sms', 'accepted', now() - interval '181 days', now()), (pg_temp.person(1), pg_temp.thing(1), 1, 'sms', 'accepted', now() - interval '170 days', now());
  perform vayad_private.hear_message(pg_temp.thing(13), pg_temp.code('n1'), 'other', '', null, null);
  update vayad_private.message_events set seen_at = now() - interval '31 days' where digest = pg_temp.code('e1');
  perform vayad_private.clean_expired_records();
  perform pg_temp.must((select count(*) from vayad_private.message_sends) = 1 and not exists (select from vayad_private.message_events where digest = pg_temp.code('e1'))
    and exists (select from vayad_private.message_events where digest = pg_temp.code('n1')), 'The wrong rows were cleaned');
  delete from auth.users where id = pg_temp.person(1);
  perform pg_temp.must(not exists (select from vayad_private.message_accounts) and not exists (select from vayad_private.message_agreements)
    and not exists (select from vayad_private.message_approvals) and not exists (select from vayad_private.message_sends) and not exists (select from vayad_private.message_events), 'Something stayed after the account was deleted');
end $$;
rollback;
