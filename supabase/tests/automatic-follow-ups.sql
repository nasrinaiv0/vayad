-- Synthetic accounts only. A reminder needs a current acceptance, is claimed once, and stops when the person says so.
begin;
insert into auth.users(id,email,created_at) values
('fa000000-0000-4000-8000-000000000001','one@example.test',now()),
('fa000000-0000-4000-8000-000000000002','two@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('fb000000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001','aal1'),
('fb000000-0000-4000-8000-000000000002','fa000000-0000-4000-8000-000000000002','aal1');

create function pg_temp.noon() returns text language sql as $$
  select name from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from clock_timestamp() at time zone name) = 12 limit 1 $$;
create function pg_temp.night() returns text language sql as $$
  select name from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from clock_timestamp() at time zone name) in (2, 3) limit 1 $$;
create function pg_temp.today() returns date language sql as $$ select (clock_timestamp() at time zone pg_temp.noon())::date $$;
create function pg_temp.digest(n int) returns bytea language sql as $$ select decode(lpad(to_hex(n), 64, '0'), 'hex') $$;
create function pg_temp.fid(n int) returns uuid language sql as $$ select ('fc000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.start(n int, client text default 'client@example.test', zone text default pg_temp.noon(), first date default pg_temp.today()) returns jsonb language plpgsql as $$
begin
  insert into vayad_private.personal_mailbox_sends(owner_id, send_digest, accepted) values ('fa000000-0000-4000-8000-000000000001', pg_temp.digest(n), true);
  return vayad_private.start_follow_up('fa000000-0000-4000-8000-000000000001', 'fb000000-0000-4000-8000-000000000001', 'aal1', pg_temp.fid(n),
    pg_temp.digest(n), pg_temp.digest(1000 + n), 'v1', jsonb_build_object('mailbox_address', 'Studio@example.test', 'client_address', client,
      'business', 'Studio', 'label', 'EST-1', 'amount', 'PHP 100.00', 'subject', 'Estimate', 'message_id', '<a@example.test>', 'due_date', first,
      'time_zone', zone, 'wording', '{"due":"Hello"}'::jsonb),
    jsonb_build_array(jsonb_build_object('send_on', first, 'kind', 'due'), jsonb_build_object('send_on', first + 7, 'kind', 'after')));
end $$;
create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$ begin if ok is not true then raise exception '%', what; end if; end $$;

do $$
declare
  item regclass;
  person text;
  fn regprocedure;
begin
  foreach item in array array['vayad_private.follow_ups','vayad_private.follow_up_steps','vayad_private.follow_up_settings']::regclass[] loop
    perform pg_temp.must((select relrowsecurity from pg_class where oid = item), 'No row security on ' || item);
    foreach person in array array['anon','authenticated','vayad_mailbox_api','vayad_follow_up_runner'] loop
      perform pg_temp.must(not has_table_privilege(person, item, 'select,insert,update,delete'), person || ' can reach ' || item);
    end loop;
  end loop;
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'vayad_private'::regnamespace
      and (p.proname like '%follow_up%' or p.proname like '%mailbox%') loop
    foreach person in array array['anon','authenticated'] loop
      perform pg_temp.must(not has_function_privilege(person, fn, 'execute'), person || ' can run ' || fn);
    end loop;
  end loop;
  -- The job's login can reach these seven functions and nothing else that is private.
  perform pg_temp.must((select array_agg(p.proname::text order by p.proname) from pg_proc p where p.pronamespace = 'vayad_private'::regnamespace
      and has_function_privilege('vayad_follow_up_runner', p.oid, 'execute')
      and p.proname ~ 'follow_up|mailbox')
    = array['choose_follow_up_date','decide_follow_up','finish_follow_up','read_follow_up_choice','read_follow_up_invoice','renew_follow_up_mailbox','take_follow_up'],
    'The job can run something else');
  perform pg_temp.must(not has_table_privilege('vayad_follow_up_runner', 'vayad_private.personal_mailboxes', 'select'), 'The job can read all mailboxes');
end $$;

do $$
declare
  one constant uuid := 'fa000000-0000-4000-8000-000000000001';
  two constant uuid := 'fa000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'fb000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'fb000000-0000-4000-8000-000000000002';
  box constant uuid := 'fd000000-0000-4000-8000-000000000001';
  sealed constant bytea := decode(repeat('ab', 64), 'hex');
  renewed constant bytea := decode(repeat('cd', 64), 'hex');
  t record;
  view jsonb;
  attempt text;
begin
  -- The version asked for travels with the sign-in, for its own session only.
  perform vayad_private.begin_mailbox_oauth(one, s1, 'aal1', 'gmail', pg_temp.digest(900));
  perform vayad_private.ask_mailbox_reading(one, s1, 'aal1', pg_temp.digest(900), 'v1');
  perform pg_temp.must(vayad_private.asked_mailbox_reading(one, s1, 'aal1', pg_temp.digest(900)) = 'v1'
    and vayad_private.asked_mailbox_reading(two, s2, 'aal1', pg_temp.digest(900)) is null, 'Wrong sign-in version');

  -- Nothing starts without an acceptance of this version, and an accepted email.
  perform vayad_private.save_mailbox(one, s1, 'aal1', box, 'yahoo', 'studio@example.test', sealed);
  begin
    perform pg_temp.start(1);
    raise exception 'Started without acceptance' using errcode = 'P0001';
  exception when object_not_in_prerequisite_state then null;
  end;
  perform pg_temp.must(vayad_private.accept_mailbox_reading(two, s2, 'aal1', box, 'v1') is null, 'Another account accepted');
  perform pg_temp.must(vayad_private.accept_mailbox_reading(one, s1, 'aal1', box, 'v1') #>> '{reads_version}' = 'v1', 'Not accepted');
  begin
    perform vayad_private.start_follow_up(one, s1, 'aal1', pg_temp.fid(1), pg_temp.digest(1), pg_temp.digest(1001), 'v1', '{}', '[]');
    raise exception 'Started without an email' using errcode = 'P0001';
  exception when no_data_found then null;
  end;
  begin
    perform pg_temp.start(1, zone => 'Nowhere/Else');
    raise exception 'Took an unknown time zone' using errcode = 'P0001';
  exception when invalid_parameter_value then null;
  end;

  perform pg_temp.start(1);
  view := vayad_private.list_follow_ups(one, s1, 'aal1');
  perform pg_temp.must(view #>> '{items,0,status}' = 'active' and view #>> '{items,0,next_on}' = pg_temp.today()::text and view #> '{paused}' = 'false', 'Wrong list');
  perform pg_temp.must(vayad_private.list_follow_ups(two, s2, 'aal1') #> '{items}' = '[]', 'Another account sees it');
  perform vayad_private.change_follow_up(two, s2, 'aal1', pg_temp.fid(1), 'remove');
  perform pg_temp.must(exists (select from vayad_private.follow_ups), 'Another account removed it');
  foreach attempt in array array[
    format('select vayad_private.list_follow_ups(%L,%L,%L)', one, s2, 'aal1'),
    format('select vayad_private.change_follow_up(%L,%L,%L,%L,%L)', one, s2, 'aal1', pg_temp.fid(1), 'pause'),
    format('select vayad_private.pause_follow_ups(%L,%L,%L,true)', one, s1, 'aal2')] loop
    begin
      execute attempt;
      raise exception 'Allowed: %', attempt using errcode = 'P0001';
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Each reason to hold back is enough on its own.
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Sent without Premium');
  insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until) values (one, 'monthly', now() - interval '1 day', now() + interval '1 day');
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v2', '{yahoo}')), 'Sent on an old acceptance');
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{gmail}')), 'Sent from a provider that is switched off');
  perform vayad_private.pause_follow_ups(one, s1, 'aal1', true);
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Sent while everything is paused');
  perform vayad_private.pause_follow_ups(one, s1, 'aal1', false);
  update vayad_private.follow_ups set time_zone = pg_temp.night();
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Sent at night');
  update vayad_private.follow_ups set time_zone = pg_temp.noon();
  update auth.users set banned_until = now() + interval '1 day' where id = one;
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Sent for a banned account');
  update auth.users set banned_until = null where id = one;

  -- Taken by one run, claimed once, and the day's only reminder to that client.
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform pg_temp.must(t.id = pg_temp.fid(1) and t.credential = sealed and t.kind = 'due' and t.send_on = pg_temp.today(), 'Wrong work');
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Taken twice');
  perform pg_temp.must(not vayad_private.renew_follow_up_mailbox(t.id, gen_random_uuid(), sealed, renewed)
    and vayad_private.renew_follow_up_mailbox(t.id, t.lease, sealed, renewed)
    and not vayad_private.renew_follow_up_mailbox(t.id, t.lease, sealed, renewed), 'Wrong renewal');
  perform pg_temp.must(not vayad_private.decide_follow_up(t.id, gen_random_uuid(), t.send_on, 'send', 'v1', '{yahoo}')
    and vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}')
    and not vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}'), 'Claimed twice');
  perform vayad_private.finish_follow_up(t.id, t.lease, 'sent');
  view := vayad_private.list_follow_ups(one, s1, 'aal1') #> '{items,0}';
  perform pg_temp.must(view->>'last_sent_on' = pg_temp.today()::text and view->>'next_on' = (pg_temp.today() + 7)::text and view->>'checked_at' is not null, 'Sent wrongly recorded');
  perform pg_temp.start(2, 'CLIENT@example.test');
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Two reminders to one client in a day');
  perform pg_temp.start(3, 'other@example.test');

  -- Paused while the job was reading: nothing goes out.
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.change_follow_up(one, s1, 'aal1', t.id, 'pause');
  perform pg_temp.must(t.id = pg_temp.fid(3) and not vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}'), 'Sent after Pause');
  perform vayad_private.change_follow_up(one, s1, 'aal1', t.id, 'continue');

  -- A failed check waits an hour. More time means every 7 days, four times at most.
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'check_failed', 'v1', '{yahoo}');
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'Tried again at once');
  update vayad_private.follow_ups set retry_at = now();
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'more_time', 'v1', '{yahoo}');
  perform pg_temp.must((select array_agg((s.send_on - pg_temp.today(), s.kind)::text) from vayad_private.follow_up_steps s
    where s.follow_up_id = t.id and s.status = 'waiting') = array['(7,weekly)'], 'More time is not weekly');
  for n in 1..4 loop
    update vayad_private.follow_up_steps set send_on = send_on - 7, settled_at = settled_at - interval '7 days' where follow_up_id = t.id;
    select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
    perform pg_temp.must(t.kind = 'weekly' and vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}'), 'Weekly reminder ' || n);
    perform vayad_private.finish_follow_up(t.id, t.lease, 'sent');
  end loop;
  perform pg_temp.must((select f.status || f.reason from vayad_private.follow_ups f where f.id = t.id) = 'endedfinished', 'A fifth weekly reminder');

  -- The client's own date replaces the plan, three times at most. Even the last reminder's button works.
  perform pg_temp.must(vayad_private.read_follow_up_choice(pg_temp.digest(1003)) - array['earliest','latest','due_date']
    = '{"business":"Studio","label":"EST-1","amount":"PHP 100.00","pay_on":null,"choices_left":3}', 'Wrong or private details on the client page');
  perform pg_temp.must(vayad_private.read_follow_up_choice(pg_temp.digest(77)) is null and vayad_private.choose_follow_up_date(pg_temp.digest(77), pg_temp.today() + 3) = 'closed', 'A guessed link');
  perform pg_temp.must(vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today()) = 'date'
    and vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 61) = 'date'
    and vayad_private.choose_follow_up_date(pg_temp.digest(1003), null) = 'date', 'A wrong date was taken');
  perform pg_temp.must(vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 14) = 'saved'
    and vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 14) = 'saved', 'Not saved');
  perform pg_temp.must((select f.choices_left = 2 and f.status = 'active' from vayad_private.follow_ups f where f.id = pg_temp.fid(3))
    and (select array_agg((s.send_on - pg_temp.today(), s.kind)::text order by s.send_on) from vayad_private.follow_up_steps s
      where s.follow_up_id = pg_temp.fid(3) and s.status = 'waiting') = array['(14,chosen)','(21,after)'], 'Wrong new plan');
  perform vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 10);
  perform vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 11);
  perform pg_temp.must(vayad_private.choose_follow_up_date(pg_temp.digest(1003), pg_temp.today() + 12) = 'limit', 'A fourth choice');

  -- A run that stopped after claiming: never sent again, and shown as unknown.
  perform pg_temp.start(4, 'fourth@example.test');
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}');
  update vayad_private.follow_ups set taken_at = taken_at - interval '4 minutes' where id = t.id;
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'A stopped run was repeated');
  perform pg_temp.must((select f.problem = 'unknown' and f.lease is null from vayad_private.follow_ups f where f.id = t.id), 'A stopped run is not shown');
  perform vayad_private.finish_follow_up(t.id, t.lease, 'sent');
  perform pg_temp.must((select s.status from vayad_private.follow_up_steps s where s.follow_up_id = t.id and s.send_on = t.send_on) = 'unknown', 'A late result was taken');

  -- What the client wrote pauses it. Continuing keeps going every 7 days once the plan has run out.
  perform pg_temp.start(5, 'fifth@example.test');
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'paid', 'v1', '{yahoo}');
  perform pg_temp.must((select f.status || f.reason from vayad_private.follow_ups f where f.id = t.id) = 'pausedpaid', 'Paid did not pause');
  delete from vayad_private.follow_up_steps where follow_up_id = t.id;
  perform vayad_private.change_follow_up(one, s1, 'aal1', t.id, 'continue');
  perform pg_temp.must((select s.kind from vayad_private.follow_up_steps s where s.follow_up_id = t.id and s.send_on = pg_temp.today() + 7) = 'weekly', 'Continue planned nothing');

  -- After missed days only the latest goes out. A refused address pauses; a refused sign-in asks to connect again.
  perform pg_temp.start(6, 'sixth@example.test');
  insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (pg_temp.fid(6), pg_temp.today() - 3, 'before');
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform pg_temp.must(t.kind = 'due' and (select s.status from vayad_private.follow_up_steps s where s.follow_up_id = t.id and s.kind = 'before') = 'skipped', 'A missed day was sent');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'send', 'v1', '{yahoo}');
  perform vayad_private.finish_follow_up(t.id, t.lease, 'refused');
  perform pg_temp.must((select f.status || f.reason from vayad_private.follow_ups f where f.id = t.id) = 'pausedrefused', 'A refused address kept going');
  perform pg_temp.start(7, 'seventh@example.test');
  select * into t from vayad_private.take_follow_up('v1', '{yahoo}');
  perform vayad_private.decide_follow_up(t.id, t.lease, t.send_on, 'refused', 'v1', '{yahoo}');
  perform pg_temp.must(vayad_private.list_mailboxes(one, s1, 'aal1') #> '{0,ready}' = 'false'
    and not exists (select from vayad_private.take_follow_up('v1', '{yahoo}')), 'A refused sign-in was used again');

  -- Connecting again without accepting stops it, and closes the client's page.
  perform vayad_private.save_mailbox(one, s1, 'aal1', gen_random_uuid(), 'yahoo', 'studio@example.test', sealed);
  perform pg_temp.must(not exists (select from vayad_private.take_follow_up('v1', '{yahoo}'))
    and vayad_private.read_follow_up_choice(pg_temp.digest(1003)) is null, 'The old acceptance was kept');
end $$;

update vayad_private.follow_ups set status = 'ended', reason = 'finished', ended_at = now() - interval '91 days' where id = pg_temp.fid(1);
select count(*) from vayad_private.take_follow_up('v1', '{yahoo}');
do $$ begin perform pg_temp.must(not exists (select from vayad_private.follow_ups where id = pg_temp.fid(1)), 'Old follow-ups were kept'); end $$;
delete from auth.users where id = 'fa000000-0000-4000-8000-000000000001';
do $$ begin
  perform pg_temp.must(not exists (select from vayad_private.follow_ups) and not exists (select from vayad_private.follow_up_steps)
    and not exists (select from vayad_private.follow_up_settings), 'Deleting the account kept follow-ups');
end $$;
rollback;
