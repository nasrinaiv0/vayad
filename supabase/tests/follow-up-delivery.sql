-- Disposable PostgreSQL only. Exercise the same seven functions available to the runner.
begin;
insert into auth.users(id,email,created_at) values
  ('aa100000-0000-4000-8000-000000000001','owner@example.test',now()),
  ('aa100000-0000-4000-8000-000000000002','other@example.test',now());
insert into auth.sessions(id,user_id,aal) select id,id,'aal1' from auth.users
  where id in ('aa100000-0000-4000-8000-000000000001','aa100000-0000-4000-8000-000000000002');
insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until)
  values ('aa100000-0000-4000-8000-000000000001', 'monthly', now() - interval '1 day', now() + interval '1 day');

create function pg_temp.check_delivery(ok boolean, why text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception '%', why; end if;
end $$;
create function pg_temp.reconnect(person uuid) returns uuid language plpgsql as $$
declare box uuid := gen_random_uuid();
begin
  perform vayad_private.save_mailbox(person, person, 'aal1', box, 'yahoo', 'studio@example.test', decode(repeat('ab',64),'hex'));
  perform vayad_private.accept_mailbox_reading(person, person, 'aal1', box, 'v1');
  return box;
end $$;
create function pg_temp.plan(person uuid, address text) returns uuid language plpgsql as $$
declare
  item uuid := gen_random_uuid();
  digest bytea := sha256(uuid_send(item));
  zone text := (select name from pg_timezone_names where extract(hour from clock_timestamp() at time zone name) = 12
    and name like '%/%' and name not like 'posix/%' and name not like 'right/%' order by name limit 1);
  today date := (clock_timestamp() at time zone zone)::date;
begin
  insert into vayad_private.personal_mailbox_sends(owner_id, send_digest, accepted) values (person,digest,true);
  perform vayad_private.start_follow_up(person, person, 'aal1', item, digest, sha256(digest), 'v1',
    jsonb_build_object('mailbox_address','studio@example.test','client_address',address,'business','Studio',
      'label','INV-007','amount','PHP 100.00','subject','Invoice','message_id','<a@example.test>',
      'due_date',today,'time_zone',zone,'wording','{"due":"Hello","after":"Hello again"}'::jsonb),
    jsonb_build_array(jsonb_build_object('send_on',today,'kind','due'),jsonb_build_object('send_on',today+7,'kind','after')));
  return item;
end $$;
create function pg_temp.ready_again(item uuid) returns void language plpgsql as $$
begin
  update vayad_private.follow_ups set retry_at = now() where id = item;
end $$;

do $$
declare
  person constant uuid := 'aa100000-0000-4000-8000-000000000001';
  other constant uuid := 'aa100000-0000-4000-8000-000000000002';
  item uuid;
  sibling uuid;
  unrelated uuid;
  job record;
  result text;
  answer jsonb;
begin
  perform pg_temp.reconnect(person);
  perform pg_temp.reconnect(other);

  -- Older versions ended a plan after its last uncertain attempt. The public link must not restart it.
  item := pg_temp.plan(person,'legacy@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  update vayad_private.follow_up_steps set status = 'unknown', settled_at = clock_timestamp() where follow_up_id = item;
  update vayad_private.follow_ups set lease = null, taken_at = null, status = 'ended', reason = 'finished',
    ended_at = clock_timestamp(), problem = 'unknown' where id = item;
  perform pg_temp.check_delivery(vayad_private.choose_follow_up_date(sha256(sha256(uuid_send(item))),job.send_on + 5) = 'closed',
    'A public link restarted a plan with an unknown result');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');

  -- One retry budget survives alternating transport and pre-send failures.
  item := pg_temp.plan(person,'retry@example.test');
  for n in 1..3 loop
    select * into job from vayad_private.take_follow_up('v1','{yahoo}');
    perform pg_temp.check_delivery(job.id = item, 'No retry available');
    if n = 2 then
      perform pg_temp.check_delivery(vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Retry blocked early');
      perform vayad_private.finish_follow_up(item,job.lease,'later');
    else
      perform vayad_private.decide_follow_up(item,job.lease,job.send_on,'check_failed','v1','{yahoo}');
    end if;
    perform pg_temp.check_delivery(not exists (select from vayad_private.take_follow_up('v1','{yahoo}')), 'Retried immediately');
    perform pg_temp.ready_again(item);
  end loop;
  perform pg_temp.check_delivery(not exists (select from vayad_private.take_follow_up('v1','{yahoo}')), 'Unbounded retries');
  perform pg_temp.check_delivery((select f.status = 'paused' and f.problem = 'check_failed' from vayad_private.follow_ups f where f.id = item),
    'The owner cannot see the failed check');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'continue');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  perform pg_temp.check_delivery(job.id = item, 'The owner could not resume after review');
  perform vayad_private.decide_follow_up(item,job.lease,job.send_on,'check_failed','v1','{yahoo}');
  perform pg_temp.check_delivery((select status = 'active' from vayad_private.follow_ups where id = item), 'Review did not reset the budget');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');

  -- A lost answer, a crash and a repeated finish all leave the original occurrence untouched.
  foreach result in array array['unknown','crash'] loop
    item := pg_temp.plan(person,result || '@example.test');
    select * into job from vayad_private.take_follow_up('v1','{yahoo}');
    perform pg_temp.check_delivery(vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Not claimed');
    if result = 'crash' then
      update vayad_private.follow_ups set taken_at = taken_at - interval '4 minutes' where id = item;
      perform vayad_private.take_follow_up('v1','{yahoo}');
    else
      perform vayad_private.finish_follow_up(item,job.lease,result);
    end if;
    perform vayad_private.finish_follow_up(item,job.lease,'sent');
    select vayad_private.follow_up_view(f) into answer from vayad_private.follow_ups f where f.id = item;
    perform pg_temp.check_delivery(answer->>'status' = 'paused' and answer->>'problem' = 'unknown'
      and answer->>'last_sent_on' is null, 'Uncertain result advanced the plan');
    update vayad_private.follow_up_steps set send_on = send_on - 7, settled_at = settled_at - interval '7 days' where follow_up_id = item and status = 'unknown';
    update vayad_private.follow_up_steps set send_on = send_on - 7 where follow_up_id = item and status = 'waiting';
    perform pg_temp.check_delivery(not exists (select from vayad_private.take_follow_up('v1','{yahoo}')), 'A later reminder went out before review');
    perform vayad_private.change_follow_up(person,person,'aal1',item,'continue');
    select * into job from vayad_private.take_follow_up('v1','{yahoo}');
    perform pg_temp.check_delivery(job.id = item and job.kind = 'after', 'An unknown reminder was retried');
    perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');
  end loop;

  item := pg_temp.plan(person,'stale@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  update vayad_private.follow_ups set taken_at = taken_at - interval '4 minutes' where id = item;
  perform pg_temp.check_delivery(not vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'An expired lease was accepted');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');

  -- A fresh grant for the same address cannot reauthorize a worker holding the old mailbox.
  item := pg_temp.plan(person,'replacement@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  perform pg_temp.reconnect(person);
  perform pg_temp.check_delivery(not vayad_private.renew_follow_up_mailbox(item,job.lease,job.credential,decode(repeat('ef',64),'hex')),
    'A new connection inherited a renewal');
  perform pg_temp.check_delivery(not vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Claimed after replacement');
  perform pg_temp.ready_again(item);
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  perform pg_temp.check_delivery(job.id = item and vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'),
    'A new check could not use the new connection');
  perform pg_temp.reconnect(person);
  perform vayad_private.finish_follow_up(item,job.lease,'reconnect');
  perform pg_temp.check_delivery(vayad_private.list_mailboxes(person,person,'aal1') #>> '{0,ready}' = 'true', 'Old result disabled the new mailbox');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');

  -- Only a specific invalid-recipient result should hold other invoices. A stale response cannot undo it.
  item := pg_temp.plan(person,'missing@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  sibling := pg_temp.plan(person,'MISSING@example.test');
  unrelated := pg_temp.plan(other,'missing@example.test');
  perform pg_temp.check_delivery(vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Recipient not claimed');
  perform vayad_private.finish_follow_up(item,job.lease,'bad_recipient');
  perform vayad_private.finish_follow_up(item,job.lease,'sent');
  perform pg_temp.check_delivery((select count(*) = 2 from vayad_private.follow_ups where id in (item,sibling)
    and status = 'paused' and reason = 'refused'), 'Invalid address used by another plan');
  perform pg_temp.check_delivery((select status = 'refused' from vayad_private.follow_up_steps where follow_up_id = item and send_on = job.send_on),
    'Repeat outcome replaced the refusal');
  perform pg_temp.check_delivery((select status = 'active' from vayad_private.follow_ups where id = unrelated), 'Refusal crossed accounts');

  -- A new payment date wins while a mailbox search or delivery attempt is in flight.
  foreach result in array array['more_time','later','reconnect'] loop
    item := pg_temp.plan(person,result || '@example.test');
    select * into job from vayad_private.take_follow_up('v1','{yahoo}');
    if result <> 'more_time' then
      perform pg_temp.check_delivery(vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Not claimed before choice');
    end if;
    perform pg_temp.check_delivery(vayad_private.choose_follow_up_date(sha256(sha256(uuid_send(item))),job.send_on + 4) = 'saved', 'New date refused');
    if result = 'more_time' then
      perform vayad_private.decide_follow_up(item,job.lease,job.send_on,result,'v1','{yahoo}');
    else
      perform vayad_private.finish_follow_up(item,job.lease,result);
    end if;
    perform pg_temp.check_delivery((select array_agg(send_on - job.send_on order by send_on) = array[4,11]
      from vayad_private.follow_up_steps where follow_up_id = item and status = 'waiting'),
      'Old ' || result || ' result displaced the newly chosen date');
    perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');
    if result = 'reconnect' then perform pg_temp.reconnect(person); end if;
  end loop;

  -- An earlier check cannot send after the owner paused and resumed, or disable a renewed grant.
  item := pg_temp.plan(person,'review@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'pause');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'continue');
  perform pg_temp.check_delivery(not vayad_private.decide_follow_up(item,job.lease,job.send_on,'send','v1','{yahoo}'), 'Claimed before a new check');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  perform pg_temp.check_delivery(job.id = item, 'No new check after Continue');
  perform vayad_private.accept_mailbox_reading(person,person,'aal1',job.mailbox_id,'v1');
  perform vayad_private.decide_follow_up(item,job.lease,job.send_on,'refused','v1','{yahoo}');
  perform pg_temp.check_delivery(vayad_private.list_mailboxes(person,person,'aal1') #>> '{0,ready}' = 'true', 'Old check disabled the renewed grant');
  perform vayad_private.change_follow_up(person,person,'aal1',item,'remove');

  -- A clear stop protects every open plan at that address, in this account only.
  item := pg_temp.plan(person,'client@example.test');
  select * into job from vayad_private.take_follow_up('v1','{yahoo}');
  sibling := pg_temp.plan(person,'CLIENT@example.test');
  perform vayad_private.change_follow_up(person,person,'aal1',sibling,'pause');
  unrelated := pg_temp.plan(other,'client@example.test');
  perform vayad_private.decide_follow_up(item,job.lease,job.send_on,'stop','v1','{yahoo}');
  perform pg_temp.check_delivery((select count(*) = 2 from vayad_private.follow_ups where id in (item,sibling)
    and status = 'paused' and reason = 'stop'), 'A second plan ignored STOP');
  perform pg_temp.check_delivery((select status = 'active' from vayad_private.follow_ups where id = unrelated), 'STOP crossed accounts');
end $$;
rollback;
