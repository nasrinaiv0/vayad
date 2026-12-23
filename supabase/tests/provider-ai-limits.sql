-- After every migration: Vayad adds no request limit, and the switches and access rules still hold.
begin;
do $$ begin
  if to_regprocedure('public.console_set_ai_limit(integer)') is not null
    or to_regprocedure('vayad_private.console_set_ai_limit(integer)') is not null then
    raise exception 'A Vayad limit can still be set';
  end if;
  if has_function_privilege('vayad_design_api', 'vayad_private.reserve_design_attempt(uuid)', 'execute')
    or has_function_privilege('authenticated', 'vayad_private.reserve_design_attempt(uuid)', 'execute')
    or has_function_privilege('anon', 'vayad_private.reserve_design_attempt(uuid)', 'execute')
    or has_function_privilege('authenticated', 'vayad_private.reserve_design_generation(uuid,text)', 'execute') then
    raise exception 'A request can skip the switches';
  end if;
end $$;
delete from vayad_private.design_generation_attempts;
update vayad_private.ai_switches set designs = true, help = false where singleton;
insert into vayad_private.design_generation_attempts (subject_digest, reserved_at)
  values (sha256(uuid_send('a3000000-0000-4000-8000-000000000001')), clock_timestamp() - interval '25 hours');

set local role vayad_design_api;
do $$ declare receipt uuid; begin
  for attempt in 1..40 loop
    select attempt_id into receipt from vayad_private.reserve_design_generation('a3000000-0000-4000-8000-000000000001', 'designs')
      where status = 'allowed';
    if receipt is null then raise exception 'Request % was limited', attempt; end if;
    perform vayad_private.record_design_generation(receipt, true);
  end loop;
  if (select status from vayad_private.reserve_design_generation('a3000000-0000-4000-8000-000000000001', 'help')) <> 'disabled' then
    raise exception 'A feature that is off accepted a request';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.design_generation_attempts) <> 40 then
    raise exception 'Requests from the last 24 hours were not counted exactly';
  end if;
end $$;
rollback;
