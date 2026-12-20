-- After the isolated worker and lifecycle rehearsal. Never write a history row.
begin;
do $$
declare
  signature text := 'vayad_private.read_group_collection_history(uuid,uuid,uuid,text,bigint,integer,boolean)';
begin
  if has_function_privilege('anon',signature,'execute')
    or has_function_privilege('authenticated',signature,'execute')
    or has_function_privilege('vayad_worker',signature,'execute')
    or has_function_privilege('vayad_collection_runner',signature,'execute')
    or not has_function_privilege('vayad_group_collection_api',signature,'execute') then
    raise exception 'Unexpected history reader';
  end if;
end $$;
set local role vayad_group_collection_api;
do $$
declare
  ws uuid := '98700000-0000-4000-8000-000000000001';
  actor uuid := '91000000-0000-4000-8000-000000000001';
  token uuid := '92000000-0000-4000-8000-000000000001';
  held jsonb;
  enrolled jsonb;
begin
  if (select count(*) from vayad_private.read_group_collection_history(ws,actor,token,'aal1',null,21,false)) <> 2 then
    raise exception 'Unrelated workspace activity or missing history';
  end if;
  select * into strict held from vayad_private.read_group_collection_history(ws,actor,token,'aal1',null,1,false);
  select * into strict enrolled from vayad_private.read_group_collection_history(
    ws,actor,token,'aal1',(held->>'id')::bigint,1,false);
  if held->>'invoice_number' is distinct from 'AUTO-011' or held->>'status' is distinct from 'held'
    or held->>'hold' is distinct from 'missed_date' or held->'steps' is distinct from '[]'::jsonb
    or enrolled->>'invoice_number' is distinct from 'AUTO-010' or enrolled->>'revision' is distinct from '2'
    or enrolled->>'status' is distinct from 'stopped' or enrolled->>'timezone' is distinct from 'UTC'
    or enrolled->>'workflow_name' is distinct from 'Group Invoice Collection'
    or jsonb_array_length(enrolled->'steps') is distinct from 4
    or (select count(*) from jsonb_array_elements(enrolled->'steps') s where s->>'state'='cancelled') <> 3
    or (enrolled || held)::text ~ 'command_id|actor|sender|provider_message_id|idempotency_key|digest|@' then
    raise exception 'Incorrect group history or sensitive details';
  end if;
  if (select count(*) from vayad_private.read_group_collection_history(ws,actor,token,'aal1',null,21,true)) <> 2
    or exists (select from vayad_private.read_group_collection_history(
      ws,actor,token,'aal1',(enrolled->>'id')::bigint,1,false)) then
    raise exception 'Review filter or exclusive cursor lost records';
  end if;
  begin
    perform vayad_private.read_group_collection_history('98800000-0000-4000-8000-000000000001',actor,token,'aal1',null,1,false);
    raise exception 'A member of a different workspace could see collection history';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.read_group_collection_history(ws,actor,'92000000-0000-4000-8000-000000000002','aal1',null,1,false);
    raise exception 'An unbound session read collection history';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.read_group_collection_history(ws,'91000000-0000-4000-8000-000000000002',
      '92000000-0000-4000-8000-000000000002','aal1',null,1,false);
    raise exception 'A manager without a plan read collection history';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
