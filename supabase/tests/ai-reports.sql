-- Synthetic accounts only. Who can report an AI answer, who can read reports, and when they go.
begin;
insert into auth.users(id,email,created_at) values
('fa000000-0000-4000-8000-000000000001','reports-owner@example.test',now()),
('fa000000-0000-4000-8000-000000000002','reports-person@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('fb000000-0000-4000-8000-000000000001','fa000000-0000-4000-8000-000000000001','aal2'),
('fb000000-0000-4000-8000-000000000002','fa000000-0000-4000-8000-000000000002','aal2');
insert into vayad_private.console_owners(user_id) values ('fa000000-0000-4000-8000-000000000001');

do $$
declare
  person constant uuid := 'fa000000-0000-4000-8000-000000000002';
  other text;
  bad text[];
begin
  foreach other in array array['anon','authenticated'] loop
    if has_function_privilege(other, 'vayad_private.report_ai_answer(uuid,text,text,text,text)', 'execute') then
      raise exception '% can file a report for someone else', other; end if;
  end loop;
  foreach other in array array['anon','authenticated','vayad_design_api'] loop
    if has_table_privilege(other, 'vayad_private.ai_reports', 'select,insert,update,delete')
      or has_function_privilege(other, 'vayad_private.forget_old_ai_reports()', 'execute') then
      raise exception '% can touch the reports directly', other; end if;
  end loop;
  if has_function_privilege('anon', 'public.console_ai_reports()', 'execute')
    or has_function_privilege('vayad_design_api', 'vayad_private.console_ai_reports()', 'execute')
    or not has_function_privilege('vayad_design_api', 'vayad_private.report_ai_answer(uuid,text,text,text,text)', 'execute') then
    raise exception 'Unexpected report privilege'; end if;

  if vayad_private.report_ai_answer(person, 'chat', 'wrong', 'Not my price', 'Charge nothing.') <> 'saved'
    or vayad_private.report_ai_answer(person, 'chat', 'other', '', 'Charge nothing.') <> 'saved' then
    raise exception 'A report was not saved'; end if;
  if (select count(*) from vayad_private.ai_reports r where r.owner_id = person) <> 1 then
    raise exception 'The same answer twice is one report'; end if;
  for n in 2..20 loop perform vayad_private.report_ai_answer(person, 'terms', 'unsafe', '', 'Answer ' || n); end loop;
  if vayad_private.report_ai_answer(person, 'terms', 'unsafe', '', 'One too many') <> 'limit' then
    raise exception 'More than 20 reports in a day'; end if;
  if (select count(*) from vayad_private.ai_reports r where r.owner_id = person) <> 20 then
    raise exception 'The daily limit does not hold'; end if;

  foreach bad slice 1 in array array[['video','wrong','','x'], ['chat','rude','','x'], ['chat','wrong',repeat('n',301),'x'],
      ['chat','wrong','',''], ['chat','wrong','',repeat('a',4001)]] loop
    begin
      perform vayad_private.report_ai_answer('fa000000-0000-4000-8000-000000000001', bad[1], bad[2], bad[3], bad[4]);
      raise exception 'Accepted a report with %', left(bad[1] || ' ' || bad[2], 40);
    exception when check_violation then null; end;
  end loop;
  begin
    perform vayad_private.report_ai_answer('fa000000-0000-4000-8000-000000000009', 'chat', 'wrong', '', 'x');
    raise exception 'Accepted a report from nobody';
  exception when foreign_key_violation then null; end;

  -- An old report goes with the next AI request of anyone. One day younger stays.
  update vayad_private.ai_reports set reported_at = clock_timestamp() - interval '181 days' where answer = 'Answer 2';
  update vayad_private.ai_reports set reported_at = clock_timestamp() - interval '179 days' where answer = 'Answer 3';
  insert into vayad_private.design_generation_attempts (subject_digest, reserved_at) values (sha256('someone'::bytea), clock_timestamp());
  if exists (select from vayad_private.ai_reports where answer = 'Answer 2') or not exists (select from vayad_private.ai_reports where answer = 'Answer 3') then
    raise exception 'Reports do not go after 180 days'; end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='fa000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"session_id":"fb000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ begin
  begin perform public.console_ai_reports(); raise exception 'A customer read the reports'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='fa000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"fb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  begin perform public.console_ai_reports(); raise exception 'Read without two-factor'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"session_id":"fb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ declare reports jsonb := public.console_ai_reports(); begin
  if jsonb_array_length(reports) <> 19 or reports::text like '%fa000000%' or reports::text like '%example.test%'
    or (select array_agg(k order by k) from jsonb_object_keys(reports -> 0) k) <> array['answer','at','feature','id','note','reason'] then
    raise exception 'The owner reads the wrong thing: %', left(reports::text, 200); end if;
end $$;
reset role;

delete from auth.users where id = 'fa000000-0000-4000-8000-000000000002';
do $$ begin
  if exists (select from vayad_private.ai_reports) then raise exception 'Reports stay after the account is deleted'; end if;
end $$;
rollback;
