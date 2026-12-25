-- A plan with seven steps that starts two weeks early. Synthetic rows only, and none stay.
begin;
do $$
declare
  reader text := 'vayad_private.collection_lead_days(jsonb)';
begin
  if has_function_privilege('anon',reader,'execute') or has_function_privilege('authenticated',reader,'execute')
    or has_function_privilege('vayad_worker',reader,'execute') or has_function_privilege('vayad_collection_runner',reader,'execute')
    or has_function_privilege('vayad_group_collection_api',reader,'execute')
    or not has_function_privilege('vayad_collection_runner','vayad_private.claim_group_collection_candidate()','execute')
    or not has_function_privilege('vayad_collection_runner',
         'vayad_private.finish_group_collection_candidate(uuid,uuid,integer,uuid,jsonb)','execute')
    or not has_function_privilege('vayad_group_collection_api',
         'vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)','execute')
    or has_function_privilege('authenticated','vayad_private.claim_group_collection_candidate()','execute')
    or has_function_privilege('authenticated',
         'vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)','execute') then
    raise exception 'The extended plans changed a role boundary';
  end if;
end $$;

do $$
declare
  days record;
begin
  for days in select * from (values
    ('{-3,0,7,30}'::int[],3), ('{0,7,30}',3), ('{-1,7,30}',3), ('{-14,-3,7,30}',14), ('{7,-20,30}',20), ('{-60}',60)
  ) t(offsets,expected) loop
    if vayad_private.collection_lead_days(jsonb_build_object('steps',(
      select jsonb_agg(jsonb_build_object('schedule',jsonb_build_object('offset_days',o))) from unnest(days.offsets) o
    ))) is distinct from days.expected then
      raise exception 'Wrong lead for %', days.offsets;
    end if;
  end loop;
  if vayad_private.collection_lead_days('{}') is distinct from 3
    or vayad_private.collection_lead_days('{"steps":[{"schedule":{"offset_days":"-9999"}}]}') is distinct from 3 then
    raise exception 'An unreadable plan must keep the usual three days';
  end if;
end $$;

insert into auth.users(id) values ('73100000-0000-4000-8000-000000000001');
insert into auth.sessions(id,user_id,aal)
  values ('73200000-0000-4000-8000-000000000001','73100000-0000-4000-8000-000000000001','aal1');
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
  values ('73100000-0000-4000-8000-000000000001','monthly',now()-interval '1 day',now()+interval '1 day');
insert into public.workspaces(id,name,created_by)
  values ('73300000-0000-4000-8000-000000000001','Early deposits','73100000-0000-4000-8000-000000000001');
insert into public.workspace_members values
  ('73300000-0000-4000-8000-000000000001','73100000-0000-4000-8000-000000000001','owner');
insert into public.email_connections(id,workspace_id,provider,sender)
  values ('73600000-0000-4000-8000-000000000001','73300000-0000-4000-8000-000000000001','fake','sender@example.test');
insert into public.workspace_clients(id,workspace_id,owner_id,name,email)
  values ('73400000-0000-4000-8000-000000000001','73300000-0000-4000-8000-000000000001',
          '73100000-0000-4000-8000-000000000001','Fixture','client@example.test');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
  select ('73500000-0000-4000-8000-0000000000'||n)::uuid,'73300000-0000-4000-8000-000000000001',
    '73400000-0000-4000-8000-000000000001','EARLY-'||n,'PHP',1000,(clock_timestamp() at time zone 'UTC')::date-2,
    (clock_timestamp() at time zone 'UTC')::date+n,'{}',repeat('c',64)
    from unnest(array[13,14,15]) n;
-- Earlier rehearsals leave their own workflows behind. They rest here, so that whatever is picked belongs to this test.
update vayad_private.group_collection_workflows set status='paused' where status='active';
insert into vayad_private.workspace_issuance_releases(workspace_id,market,review_reference,expires_at,collection_enabled)
  values ('73300000-0000-4000-8000-000000000001','PH','Isolated plan fixture',clock_timestamp()+interval '1 hour',true);

set local role vayad_group_collection_api;
do $$
declare
  ws constant uuid := '73300000-0000-4000-8000-000000000001';
  actor constant uuid := '73100000-0000-4000-8000-000000000001';
  token constant uuid := '73200000-0000-4000-8000-000000000001';
  workflow constant uuid := '73700000-0000-4000-8000-000000000001';
  plan jsonb := jsonb_build_object('name','Deposit first','timezone','UTC','steps',(
    select jsonb_agg(jsonb_build_object('name','Day '||o,'otherwise','record_activity',
      'schedule',jsonb_build_object('anchor','due_date','offset_days',o,'local_time','09:00')) order by o)
    from unnest(array[-14,-7,-3,0,7,14,30]) o));
begin
  perform vayad_private.save_group_collection(ws,actor,token,'aal1',workflow,0,plan,repeat('a',64),
    '73600000-0000-4000-8000-000000000001',true,'{}',true,'{}','{}');
  perform vayad_private.control_group_collection(ws,actor,token,'aal1',workflow,1,'draft',gen_random_uuid(),'activate');
end $$;
reset role;

set local role vayad_collection_runner;
do $$
declare
  ws constant uuid := '73300000-0000-4000-8000-000000000001';
  workflow constant uuid := '73700000-0000-4000-8000-000000000001';
  picked record;
  jobs jsonb;
begin
  -- Only the invoice due in exactly fourteen days joins today. The one due later waits its turn.
  select * into strict picked from vayad_private.claim_group_collection_candidate();
  if picked.workspace_id is distinct from ws or picked.invoice_id is distinct from '73500000-0000-4000-8000-000000000014' then
    raise exception 'A plan that starts 14 days early picked %', picked.invoice_id;
  end if;
  select jsonb_agg(jsonb_build_object('step_index',n-1,'run_at',at,'local_intent',to_char(at,'YYYY-MM-DD"T"HH24:MI:SS+00:00')) order by n)
    into jobs from (select n,((picked.due_date+o)::timestamp+interval '9 hours') at time zone 'UTC' as at
      from unnest(array[-14,-7,-3,0,7,14,30]) with ordinality t(o,n)) planned;
  if vayad_private.finish_group_collection_candidate(ws,workflow,1,picked.invoice_id,jobs) is distinct from 7 then
    raise exception 'The seven steps were not enrolled';
  end if;
  if exists (select from vayad_private.claim_group_collection_candidate()) then
    raise exception 'A late or early invoice joined without review';
  end if;
  -- One day too late for the first step. A person decides, as before.
  set local vayad.review_missed = 'on';
  select * into strict picked from vayad_private.claim_group_collection_candidate();
  if picked.invoice_id is distinct from '73500000-0000-4000-8000-000000000013'
    or vayad_private.finish_group_collection_candidate(ws,workflow,1,picked.invoice_id,jobs) is distinct from -1
    or exists (select from vayad_private.claim_group_collection_candidate()) then
    raise exception 'A missed start did not go to review once';
  end if;
end $$;
reset role;

set local role vayad_group_collection_api;
do $$
declare
  entry jsonb;
begin
  select h into strict entry from vayad_private.read_group_collection_history('73300000-0000-4000-8000-000000000001',
    '73100000-0000-4000-8000-000000000001','73200000-0000-4000-8000-000000000001','aal1',null,26,false) h
    where h->>'status' = 'active';
  if (select jsonb_agg(s->>'name') from jsonb_array_elements(entry->'steps') s) is distinct from
      '["Day -14","Day -7","Day -3","Day 0","Day 7","Day 14","Day 30"]'::jsonb
    or (select jsonb_agg((s->>'step_index')::int) from jsonb_array_elements(entry->'steps') s) is distinct from '[0,1,2,3,4,5,6]' then
    raise exception 'History lost a step: %', entry->'steps';
  end if;
end $$;
rollback;
