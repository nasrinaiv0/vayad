-- Synthetic accounts only. A request gets a due date, can be held, pauses automatic work, and cannot be called done
-- while the account still exists.
begin;
insert into auth.users(id,email,created_at) values
('da000000-0000-4000-8000-000000000001','owner@example.test',now()),
('da000000-0000-4000-8000-000000000002','leaver@example.test',now()),
('da000000-0000-4000-8000-000000000003','other@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('db000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000001','aal2'),
('db000000-0000-4000-8000-000000000002','da000000-0000-4000-8000-000000000002','aal1'),
('db000000-0000-4000-8000-000000000003','da000000-0000-4000-8000-000000000003','aal1');
insert into vayad_private.console_owners(user_id) values ('da000000-0000-4000-8000-000000000001');
update vayad_private.privacy_intake set enabled = true;

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.refused(command text, code text) returns boolean language plpgsql as $$
declare got text;
begin
  execute command;
  return false;
exception when others then
  get stacked diagnostics got = returned_sqlstate;
  if got <> code then raise exception 'Expected % and got % for: %', code, got, command; end if;
  return true;
end $$;
create function pg_temp.sign_in(person int, level text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'da000000-0000-4000-8000-00000000000' || person, true),
    set_config('request.jwt.claims', format('{"session_id":"db000000-0000-4000-8000-00000000000%s","role":"authenticated","is_anonymous":false,"aal":"%s"}', person, level), true) $$;

-- Nobody reaches the new tables directly, and each routine belongs to one role.
do $$
declare
  item text;
  person text;
  reviewer constant text[] := array['deletion_report(uuid)','deletion_mailboxes(uuid)','erase_account(uuid,boolean)'];
  browser constant text[] := array['read_privacy_requests()','console_requests()','console_hold_request(uuid,text,date)','console_person_told(uuid)','accept_terms(text,text)'];
begin
  foreach item in array array['privacy_cases','terms_acceptances'] loop
    perform pg_temp.must((select relrowsecurity from pg_class where oid = ('vayad_private.' || item)::regclass), 'No row security on ' || item);
    foreach person in array array['anon','authenticated','vayad_draft_api','vayad_mailbox_api','vayad_privacy_reviewer','vayad_worker','vayad_recurring_runner'] loop
      perform pg_temp.must(not has_table_privilege(person, 'vayad_private.' || item, 'select,insert,update,delete'), person || ' can reach ' || item);
    end loop;
  end loop;
  foreach item in array reviewer || browser || array['leaving(uuid)','release_shared_clients(uuid)','clean_expired_records()','open_privacy_case()','follow_up_due(vayad_private.follow_ups,text,text[])'] loop
    foreach person in array array['anon','authenticated','vayad_draft_api','vayad_design_api','vayad_mailbox_api','vayad_follow_up_runner','vayad_recurring_runner','vayad_privacy_reviewer'] loop
      perform pg_temp.must(has_function_privilege(person, 'vayad_private.' || item, 'execute')
        = ((item = any(reviewer) and person = 'vayad_privacy_reviewer') or (item = any(browser) and person = 'authenticated')),
        person || ' has the wrong right to ' || item);
    end loop;
  end loop;
  foreach item in array browser loop
    perform pg_temp.must(has_function_privilege('authenticated', 'public.' || item, 'execute')
      and not has_function_privilege('anon', 'public.' || item, 'execute'), 'Wrong right to public.' || item);
  end loop;
  perform pg_temp.must(has_function_privilege('vayad_mailbox_api', 'vayad_private.mailbox_held_elsewhere(uuid,uuid,text,text)', 'execute')
    and not has_function_privilege('authenticated', 'vayad_private.mailbox_held_elsewhere(uuid,uuid,text,text)', 'execute'), 'Wrong right to the mailbox check');
end $$;

-- Asking opens a case: 30 calendar days, and the address to write to once the account is gone.
savepoint nothing_asked;
set local role authenticated;
select pg_temp.sign_in(2);
insert into public.privacy_requests(kind) values ('account_deletion');
do $$ begin perform pg_temp.must((select count(*) from public.read_privacy_requests()) = 1, 'A person''s own request has no date'); end $$;
rollback to nothing_asked;
insert into public.privacy_requests(id,requester_id,kind) values
('dc000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000002','account_deletion'),
('dc000000-0000-4000-8000-000000000002','da000000-0000-4000-8000-000000000002','access');
set local role authenticated;
select pg_temp.sign_in(2);
do $$ declare mine record; begin
  select * into strict mine from public.read_privacy_requests() where kind = 'account_deletion';
  perform pg_temp.must(mine.due_on = (statement_timestamp() at time zone 'UTC')::date + 30 and mine.status = 'received' and not mine.on_hold, 'Wrong due date');
  perform pg_temp.must((select count(*) from public.read_privacy_requests()) = 2, 'Missing own requests');
  perform pg_temp.must(pg_temp.refused('select public.console_requests()', '42501'), 'A customer read the console list');
end $$;
select pg_temp.sign_in(3);
do $$ begin perform pg_temp.must(not exists (select from public.read_privacy_requests()), 'Read another account''s requests'); end $$;
reset role;
do $$ begin
  perform pg_temp.must((select notify_address from vayad_private.privacy_cases where request_id = 'dc000000-0000-4000-8000-000000000001') = 'leaver@example.test', 'No address to write to');
  perform pg_temp.must((select notify_address from vayad_private.privacy_cases where request_id = 'dc000000-0000-4000-8000-000000000002') is null, 'Kept an address it does not need');
end $$;

-- Reminders and repeating drafts wait while someone is leaving, and go on if they stay.
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until) values
('da000000-0000-4000-8000-000000000002','monthly',now() - interval '1 day',now() + interval '20 days');
insert into vayad_private.personal_mailboxes(id,owner_id,provider,address,credential,reads_version,reads_accepted_at) values
('dd000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000002','gmail','studio@example.test',decode(repeat('ab',40),'hex'),'v1',now());
insert into vayad_private.follow_ups(id,owner_id,send_digest,choice_digest,mailbox_address,client_address,business,label,amount,subject,message_id,due_date,time_zone,wording)
  select 'de000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000002',decode(repeat('01',32),'hex'),decode(repeat('02',32),'hex'),
    'studio@example.test','client@example.test','Studio','EST-1','PHP 100.00','Estimate','<a@example.test>',(clock_timestamp() at time zone name)::date,name,'{"due":"Hello"}'
  from pg_timezone_names where name ~ '^Etc/GMT[+-]' and extract(hour from clock_timestamp() at time zone name) = 12 limit 1;
insert into vayad_private.follow_up_steps(follow_up_id,send_on,kind) select id,due_date,'due' from vayad_private.follow_ups where id = 'de000000-0000-4000-8000-000000000001';
insert into public.invoice_drafts(id,owner_id,currency,items) values
('df000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000002','PHP','[{"quantity":"1","unit_price":"10.00"}]');
insert into public.invoice_draft_snapshots(draft_id,owner_id,snapshot) values ('df000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000002',
  '{"version":1,"content":{"draft_number":"EST-1","reference":null,"previous_draft_id":null,"payment_terms_days":7,"bill_to":{"name":"Client","email":"client@example.test"},"invoice":{"currency":"PHP","issue_date":"2026-12-01","due_date":"2026-12-08","items":[{"quantity":"1","unit_price":"10.00"}]}},"totals":{"total":"10.00"}}');
insert into public.recurring_draft_rules(owner_id,source_draft_id,cadence,timezone,start_date)
  values ('da000000-0000-4000-8000-000000000002','df000000-0000-4000-8000-000000000001','weekly','UTC',(now() at time zone 'UTC')::date);
do $$ declare f vayad_private.follow_ups; begin
  select * into strict f from vayad_private.follow_ups where id = 'de000000-0000-4000-8000-000000000001';
  perform pg_temp.must(vayad_private.follow_up_due(f,'v1',array['gmail']), 'The sample reminder is not due');
  perform pg_temp.must(not vayad_private.follow_up_allowed(f,'v1',array['gmail']), 'A reminder went out for someone who is leaving');
  perform pg_temp.must(vayad_private.run_recurring_draft_rules(statement_timestamp()) = 0, 'A repeating draft was made for someone who is leaving');
end $$;
savepoint asked;
set local role authenticated;
select pg_temp.sign_in(2);
update public.privacy_requests set status = 'cancelled' where kind = 'account_deletion';
reset role;
do $$ declare f vayad_private.follow_ups; begin
  select * into strict f from vayad_private.follow_ups where id = 'de000000-0000-4000-8000-000000000001';
  perform pg_temp.must(vayad_private.follow_up_allowed(f,'v1',array['gmail']), 'Reminders did not go on after a cancellation');
  perform pg_temp.must(vayad_private.run_recurring_draft_rules(statement_timestamp()) = 1, 'Repeating drafts did not go on after a cancellation');
  perform pg_temp.must((select notify_address is null from vayad_private.privacy_cases where request_id = 'dc000000-0000-4000-8000-000000000001'), 'A cancelled request kept the address');
end $$;
rollback to asked;

-- The owner sees the date, can hold the request with a reason, and cannot finish it early.
set local role authenticated;
select pg_temp.sign_in(1,'aal2');
do $$
declare
  request constant uuid := 'dc000000-0000-4000-8000-000000000001';
  soon constant date := (statement_timestamp() at time zone 'UTC')::date + 14;
  shown jsonb;
begin
  shown := (select r from jsonb_array_elements(public.console_requests()) r where r->>'id' = request::text);
  perform pg_temp.must(shown->>'due_on' = ((statement_timestamp() at time zone 'UTC')::date + 30)::text and shown->>'email' = 'leaver@example.test'
    and shown->'hold_reason' = 'null' and shown->'notify' = 'null', 'Unexpected console row: ' || shown::text);
  perform pg_temp.must(pg_temp.refused(format('select public.console_hold_request(%L,%L,%L)', request, 'because', soon), '22023'), 'Accepted an unknown reason');
  perform pg_temp.must(pg_temp.refused(format('select public.console_hold_request(%L,%L,null)', request, 'dispute'), '22023'), 'Accepted a hold with no review date');
  perform pg_temp.must(pg_temp.refused(format('select public.console_hold_request(%L,%L,%L)', request, 'dispute', soon - 400), '22023'), 'Accepted a review date in the past');
  perform public.console_hold_request(request, 'dispute', soon);
  perform public.console_move_request(request, 'received', 'in_review');
  perform pg_temp.must(pg_temp.refused(format('select public.console_move_request(%L,%L,%L)', request, 'in_review', 'completed'), '23514'), 'Completed a held request');
  perform public.console_hold_request(request, null, null);
  perform pg_temp.must(pg_temp.refused(format('select public.console_hold_request(%L,null,null)', request), '40001'), 'Released a hold twice');
  perform pg_temp.must(pg_temp.refused(format('select public.console_move_request(%L,%L,%L)', request, 'in_review', 'completed'), '23514'), 'Completed a deletion while the account exists');
  perform pg_temp.must(pg_temp.refused(format('select public.console_person_told(%L)', request), '40001'), 'Marked as told before it was done');
  -- Other requests finish as before.
  perform public.console_move_request('dc000000-0000-4000-8000-000000000002', 'received', 'in_review');
  perform public.console_hold_request('dc000000-0000-4000-8000-000000000002', 'identity', soon);
  perform pg_temp.must(pg_temp.refused('select public.console_move_request(''dc000000-0000-4000-8000-000000000002'',''in_review'',''completed'')', '23514'), 'Completed a held copy request');
  perform public.console_hold_request('dc000000-0000-4000-8000-000000000002', null, null);
  perform public.console_move_request('dc000000-0000-4000-8000-000000000002', 'in_review', 'completed');
  perform pg_temp.must(pg_temp.refused(format('select public.console_hold_request(%L,%L,%L)', 'dc000000-0000-4000-8000-000000000002', 'dispute', soon), '40001'), 'Held a finished request');
  perform pg_temp.must((select array_agg(h->>'action' order by (h->>'id')::bigint) from jsonb_array_elements(public.console_read() -> 'history') h)
    = array['request_held','request_moved','hold_released','request_moved','request_held','hold_released','request_moved'], 'Holds are missing from the history');
end $$;
-- The person sees that it is on hold, and nothing about why.
select public.console_hold_request('dc000000-0000-4000-8000-000000000001', 'security', ((statement_timestamp() at time zone 'UTC')::date + 3));
select pg_temp.sign_in(2);
do $$ begin perform pg_temp.must((select on_hold from public.read_privacy_requests() where kind = 'account_deletion'), 'The hold was not shown'); end $$;
reset role;

-- The rules live in one place: the reviewer's direct update meets them as well.
set local role vayad_privacy_reviewer;
do $$ begin
  perform pg_temp.must(pg_temp.refused($q$update public.privacy_requests set status = 'completed' where id = 'dc000000-0000-4000-8000-000000000001'$q$, '23514'), 'The reviewer completed a held request');
end $$;
reset role;

-- Agreeing to the terms: once for each version, under the signed-in account only.
set local role authenticated;
select pg_temp.sign_in(2);
do $$ begin
  perform public.accept_terms('2026-12-24.1','web');
  perform public.accept_terms('2026-12-24.1','ios');
  perform public.accept_terms('2027-01-05.1','ios');
  perform pg_temp.must(pg_temp.refused($q$select public.accept_terms('latest','web')$q$, '22023'), 'Accepted an unknown version');
  perform pg_temp.must(pg_temp.refused($q$select public.accept_terms('2026-12-24.1','fax')$q$, '22023'), 'Accepted an unknown platform');
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"db000000-0000-4000-8000-000000000003"}',true);
do $$ begin perform pg_temp.must(pg_temp.refused($q$select public.accept_terms('2026-12-24.1','web')$q$, '42501'), 'Accepted another account''s session'); end $$;
reset role;
do $$ begin
  perform pg_temp.must((select array_agg(version || ' ' || platform order by version) from vayad_private.terms_acceptances where owner_id = 'da000000-0000-4000-8000-000000000002')
    = array['2026-12-24.1 web','2027-01-05.1 ios'], 'The first acceptance of each version was not kept');
end $$;

-- Old technical rows go in the daily job, and what still counts stays.
insert into vayad_private.design_generation_attempts(subject_digest,reserved_at) values
(sha256('old'),now() - interval '25 hours'),(sha256('new'),now() - interval '1 hour');
insert into vayad_private.background_uses(attempt_id,subject_digest,used_at) values
(gen_random_uuid(),sha256('old'),date_trunc('month',clock_timestamp(),'UTC') - interval '1 day'),(gen_random_uuid(),sha256('new'),clock_timestamp());
insert into vayad_private.personal_mailbox_sends(owner_id,send_digest,claimed_at) values
('da000000-0000-4000-8000-000000000003',sha256('old'),now() - interval '2 days'),('da000000-0000-4000-8000-000000000003',sha256('new'),now());
insert into vayad_private.personal_mailbox_states(state_digest,owner_id,session_id,provider,expires_at) values
(sha256('old'),'da000000-0000-4000-8000-000000000003','db000000-0000-4000-8000-000000000003','gmail',now() - interval '1 minute'),
(sha256('new'),'da000000-0000-4000-8000-000000000003','db000000-0000-4000-8000-000000000003','gmail',now() + interval '9 minutes');
insert into vayad_private.personal_mailbox_attempts(owner_id,tried_at) values
('da000000-0000-4000-8000-000000000003',now() - interval '2 days'),('da000000-0000-4000-8000-000000000003',now());
set local role vayad_recurring_runner;
do $$ begin perform pg_temp.must(vayad_private.run_recurring_drafts_now() is not null, 'The daily job did not answer'); end $$;
reset role;
do $$ begin
  perform pg_temp.must((select count(*) from vayad_private.design_generation_attempts) = 1 and (select count(*) from vayad_private.background_uses) = 1
    and (select count(*) from vayad_private.personal_mailbox_sends) = 1 and (select count(*) from vayad_private.personal_mailbox_states) = 1
    and (select count(*) from vayad_private.personal_mailbox_attempts) = 1, 'Expired rows stayed, or current ones went');
end $$;
rollback;
