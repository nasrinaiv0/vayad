-- Add shared provider recovery without resetting the budget or existing reservations.
begin;

create table vayad_private.design_provider_circuit (
  singleton boolean primary key default true check (singleton),
  generation bigint not null default 0,
  consecutive_failures integer not null default 0 check (consecutive_failures between 0 and 3),
  opens_until timestamptz
);
insert into vayad_private.design_provider_circuit default values;

create table vayad_private.design_provider_outcomes (
  id uuid primary key default gen_random_uuid(),
  generation bigint not null,
  reserved_at timestamptz not null,
  outcome text check (outcome in ('succeeded', 'failed', 'timed_out'))
);
alter table vayad_private.design_provider_circuit enable row level security;
alter table vayad_private.design_provider_outcomes enable row level security;
revoke all on vayad_private.design_provider_circuit, vayad_private.design_provider_outcomes
  from public, anon, authenticated, vayad_design_api;

create function vayad_private.reserve_design_generation(p_subject uuid)
returns table (status text, attempt_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  state vayad_private.design_provider_circuit;
  at_time timestamptz;
  expired integer;
begin
  if p_subject is null or current_setting('transaction_isolation') <> 'read committed' then
    return query select 'disabled'::text, null::uuid;
    return;
  end if;
  select * into strict state from vayad_private.design_provider_circuit where singleton for update;
  at_time := clock_timestamp();
  delete from vayad_private.design_provider_outcomes where reserved_at <= at_time - interval '24 hours';
  with stale as (
    update vayad_private.design_provider_outcomes set outcome = 'timed_out'
      where outcome is null and reserved_at < at_time - interval '45 seconds' returning generation
  )
  select count(*) into expired from stale where generation = state.generation;

  if state.opens_until is null and expired > 0 then
    state.consecutive_failures := least(3, state.consecutive_failures + expired);
    if state.consecutive_failures = 3 then
      state.generation := state.generation + 1;
      state.opens_until := at_time + interval '90 seconds';
    end if;
    update vayad_private.design_provider_circuit c
      set generation = state.generation, opens_until = state.opens_until,
          consecutive_failures = state.consecutive_failures where c.singleton;
  end if;
  if state.opens_until > at_time then
    return query select 'circuit_open'::text, null::uuid;
    return;
  end if;

  status := vayad_private.reserve_design_attempt(p_subject);
  if status = 'allowed' then
    if state.opens_until is not null then
      -- Fence older in-flight outcomes and reserve one recovery probe.
      update vayad_private.design_provider_circuit c
        set generation = c.generation + 1, opens_until = at_time + interval '90 seconds'
        where c.singleton returning c.* into state;
    end if;
    insert into vayad_private.design_provider_outcomes as a(generation, reserved_at)
      values (state.generation, at_time) returning a.id into attempt_id;
  end if;
  return next;
end $$;

create function vayad_private.record_design_generation(p_attempt uuid, p_succeeded boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  state vayad_private.design_provider_circuit;
  attempt_generation bigint;
begin
  if p_attempt is null or p_succeeded is null then return; end if;
  select * into strict state from vayad_private.design_provider_circuit where singleton for update;
  update vayad_private.design_provider_outcomes a
    set outcome = case when p_succeeded then 'succeeded' else 'failed' end
    where a.id = p_attempt and a.outcome is null and a.reserved_at >= clock_timestamp() - interval '45 seconds'
    returning a.generation into attempt_generation;
  if not found or attempt_generation <> state.generation then return; end if;
  if p_succeeded then
    update vayad_private.design_provider_circuit set consecutive_failures = 0, opens_until = null where singleton;
  elsif state.consecutive_failures >= 2 or state.opens_until is not null then
    update vayad_private.design_provider_circuit set consecutive_failures = 3, generation = generation + 1,
      opens_until = clock_timestamp() + interval '90 seconds' where singleton;
  else
    update vayad_private.design_provider_circuit set consecutive_failures = consecutive_failures + 1 where singleton;
  end if;
end $$;

revoke execute on function vayad_private.reserve_design_attempt(uuid) from vayad_design_api;
revoke all on function vayad_private.reserve_design_generation(uuid),
  vayad_private.record_design_generation(uuid,boolean) from public, anon, authenticated;
grant execute on function vayad_private.reserve_design_generation(uuid),
  vayad_private.record_design_generation(uuid,boolean) to vayad_design_api;
commit;
