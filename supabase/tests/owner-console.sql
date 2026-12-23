-- Synthetic accounts only. Who can open the console, what it returns, and what each change records.
begin;
insert into auth.users(id,email,created_at) values
('ca000000-0000-4000-8000-000000000001','owner@example.test',now()),
('ca000000-0000-4000-8000-000000000002','customer@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('cb000000-0000-4000-8000-000000000001','ca000000-0000-4000-8000-000000000001','aal2'),
('cb000000-0000-4000-8000-000000000002','ca000000-0000-4000-8000-000000000002','aal2');
insert into vayad_private.console_owners(user_id) values ('ca000000-0000-4000-8000-000000000001');
insert into public.privacy_requests(id,requester_id,kind) values
('cc000000-0000-4000-8000-000000000001','ca000000-0000-4000-8000-000000000002','access');
do $$ begin
  if has_function_privilege('anon','public.console_access()','execute') or has_function_privilege('anon','public.console_read(text)','execute')
    or has_function_privilege('authenticated','vayad_private.reserve_design_generation(uuid,text)','execute')
    or has_function_privilege('vayad_design_api','vayad_private.console_read(text)','execute')
    or has_table_privilege('authenticated','vayad_private.console_owners','select,insert,update,delete')
    or has_table_privilege('authenticated','vayad_private.console_history','select,insert,update,delete') then
    raise exception 'Unexpected console privilege'; end if;
end $$;

-- A customer, even with two-factor on and a forged claim, sees nothing and changes nothing.
set local role authenticated;
set local request.jwt.claim.sub='ca000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false,"aal":"aal2","app_metadata":{"owner":true}}';
do $$ declare attempt text; begin
  if public.console_access() <> 'none' then raise exception 'Customer can open the console'; end if;
  foreach attempt in array array['select public.console_read()',
    $q$select public.console_set_access('ca000000-0000-4000-8000-000000000002','year',null)$q$,
    $q$select public.console_set_ai('backgrounds',true)$q$, 'select public.console_set_ai_limit(1000)',
    $q$select public.console_move_request('cc000000-0000-4000-8000-000000000001','received','in_review')$q$] loop
    begin execute attempt; raise exception 'Customer ran: %', attempt; exception when insufficient_privilege then null; end;
  end loop;
end $$;

-- The owner without a two-factor session is asked to verify and is refused everything else.
set local request.jwt.claim.sub='ca000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  if public.console_access() <> 'verify' then raise exception 'Two-factor was not required'; end if;
  begin perform public.console_read(); raise exception 'Read without two-factor'; exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ declare
  customer constant uuid := 'ca000000-0000-4000-8000-000000000002';
  request constant uuid := 'cc000000-0000-4000-8000-000000000001';
  view jsonb; first_end timestamptz; second_end timestamptz;
begin
  if public.console_access() <> 'open' then raise exception 'Owner was refused'; end if;
  view := public.console_read('CUSTOMER@');
  if jsonb_array_length(view #> '{accounts,rows}') <> 1 or view #>> '{accounts,rows,0,email}' <> 'customer@example.test'
    or view #>> '{accounts,rows,0,until}' is not null or view #>> '{requests,0,email}' <> 'customer@example.test'
    or view #>> '{ai,backgrounds}' <> 'false' or view -> 'history' <> '[]'::jsonb then
    raise exception 'Unexpected console view: %', view; end if;
  -- Wildcards are ordinary characters in a search.
  if jsonb_array_length(public.console_read('%') #> '{accounts,rows}') <> 0 then raise exception 'Search used a pattern'; end if;

  first_end := public.console_set_access(customer,'month',null);
  if first_end is distinct from statement_timestamp() + interval '1 month' then raise exception 'Wrong first term: %', first_end; end if;
  begin perform public.console_set_access(customer,'month',null); raise exception 'A repeated request added time';
    exception when serialization_failure then null; end;
  second_end := public.console_set_access(customer,'year',first_end);
  if second_end is distinct from first_end + interval '1 year' then raise exception 'Time was not added to the end'; end if;
  second_end := public.console_set_access(customer,'year',second_end);
  begin perform public.console_set_access(customer,'year',second_end); raise exception 'Granted more than three years';
    exception when invalid_parameter_value then null; end;
  perform public.console_set_access(customer,'end',second_end);
  if public.console_read('customer') #>> '{accounts,rows,0,until}' is not null then raise exception 'Access did not end'; end if;
  begin perform public.console_set_access(customer,'end',null); raise exception 'Ended access twice';
    exception when invalid_parameter_value then null; end;
  perform public.console_set_access(customer,'month',null);
  begin perform public.console_set_access('ca000000-0000-4000-8000-0000000000ff','month',null); raise exception 'Unknown account';
    exception when no_data_found then null; end;

  begin perform public.console_move_request(request,'received','completed'); raise exception 'Skipped the review';
    exception when check_violation then null; end;
  perform public.console_move_request(request,'received','in_review');
  begin perform public.console_move_request(request,'received','in_review'); raise exception 'Moved a stale request';
    exception when serialization_failure then null; end;
  perform public.console_move_request(request,'in_review','completed');

  perform public.console_set_ai('designs',false);
  perform public.console_set_ai_limit(25);
  begin perform public.console_set_ai_limit(1001); raise exception 'Limit too high'; exception when invalid_parameter_value then null; end;
  begin perform public.console_set_ai('payments',true); raise exception 'Unknown switch'; exception when invalid_parameter_value then null; end;
  view := public.console_read();
  if view #>> '{ai,designs}' <> 'false' or view #>> '{ai,daily_limit}' <> '25' or jsonb_array_length(view -> 'history') <> 9
    or view #>> '{history,0,action}' <> 'ai_limit' or view #>> '{history,2,detail}' <> 'access completed' then
    raise exception 'Unexpected history: %', view -> 'history'; end if;
end $$;
reset role;

-- The service role can only read the switches and reserve through them.
set local role vayad_design_api;
do $$ declare row record; begin
  select * into row from vayad_private.read_ai_switches();
  if row.designs or not row.help or row.backgrounds then raise exception 'Unexpected switches'; end if;
  select * into row from vayad_private.reserve_design_generation('ca000000-0000-4000-8000-000000000002','designs');
  if row.status <> 'disabled' or row.attempt_id is not null then raise exception 'A switched-off feature reserved a call'; end if;
  select * into row from vayad_private.reserve_design_generation('ca000000-0000-4000-8000-000000000002','unknown');
  if row.status <> 'disabled' then raise exception 'An unknown feature reserved a call'; end if;
  select * into row from vayad_private.reserve_design_generation('ca000000-0000-4000-8000-000000000002','help');
  if row.status <> 'allowed' or row.attempt_id is null then raise exception 'A switched-on feature was refused: %', row.status; end if;
end $$;
reset role;

-- Deleting an account unlinks it from the history. The history stays.
delete from auth.users where id = 'ca000000-0000-4000-8000-000000000002';
do $$ begin
  if (select count(*) from vayad_private.console_history) <> 9
    or exists (select from vayad_private.console_history where subject_id is not null) then
    raise exception 'History kept a link to a deleted account'; end if;
end $$;
rollback;
