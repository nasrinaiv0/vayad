-- Shared state and probe behavior using fake accounts and provider outcomes.
begin;
update vayad_private.design_generation_budget set daily_attempt_limit = 20;
do $$ begin
  if has_function_privilege('vayad_design_api', 'vayad_private.reserve_design_attempt(uuid)', 'execute')
    or has_function_privilege('authenticated', 'vayad_private.reserve_design_generation(uuid)', 'execute')
    or has_table_privilege('vayad_design_api', 'vayad_private.design_provider_outcomes', 'select') then
    raise exception 'Circuit can be bypassed or runtime can read private outcome rows';
  end if;
end $$;

set local role vayad_design_api;
do $$
declare
  actor constant uuid := '99000000-0000-4000-8000-000000000001';
  other constant uuid := '99000000-0000-4000-8000-000000000002';
  previous uuid;
  receipt uuid;
begin
  select attempt_id into strict previous from vayad_private.reserve_design_generation(actor);
  for i in 1..3 loop
    select attempt_id into strict receipt from vayad_private.reserve_design_generation(actor);
    if receipt is null then raise exception 'Expected a reserved attempt'; end if;
    perform vayad_private.record_design_generation(receipt, false);
    perform vayad_private.record_design_generation(receipt, true);
  end loop;
  perform vayad_private.record_design_generation(previous, true);
  if (select status from vayad_private.reserve_design_generation(other)) <> 'circuit_open' then
    raise exception 'An old success or duplicate closed the shared circuit';
  end if;
end $$;
reset role;

update vayad_private.design_provider_circuit set opens_until = clock_timestamp() - interval '1 second';
set local role vayad_design_api;
do $$
declare
  actor constant uuid := '99000000-0000-4000-8000-000000000001';
  other constant uuid := '99000000-0000-4000-8000-000000000002';
  trial record;
begin
  select * into strict trial from vayad_private.reserve_design_generation(other);
  if trial.status <> 'allowed' or trial.attempt_id is null
    or (select status from vayad_private.reserve_design_generation(actor)) <> 'circuit_open' then
    raise exception 'Recovery allowed more than one probe';
  end if;
  perform vayad_private.record_design_generation(trial.attempt_id, true);
  for i in 1..3 loop
    if (select status from vayad_private.reserve_design_generation(other)) <> 'allowed' then
      raise exception 'Successful probe did not reopen admission';
    end if;
  end loop;
end $$;
reset role;
update vayad_private.design_provider_outcomes set reserved_at = clock_timestamp() - interval '46 seconds'
  where outcome is null;
set local role vayad_design_api;
do $$ begin
  if (select status from vayad_private.reserve_design_generation('99000000-0000-4000-8000-000000000001'))
      <> 'circuit_open' then
    raise exception 'Abandoned provider attempts did not open the shared circuit';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.design_generation_attempts) <> 8
     or (select count(*) from vayad_private.design_provider_outcomes where outcome = 'timed_out') <> 3 then
    raise exception 'Circuit changed durable quota accounting or stale receipt classification';
  end if;
end $$;
rollback;
