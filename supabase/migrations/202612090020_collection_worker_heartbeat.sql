-- Keep the heartbeat private to the worker, monitor and database operators.
begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_collection_monitor') then
    create role vayad_collection_monitor nologin;
  end if;
end $$;

create table vayad_private.collection_worker_state (
  singleton boolean primary key default true check (singleton),
  last_completed_at timestamptz not null,
  jobs_completed integer not null check (jobs_completed between 0 and 20)
);
alter table vayad_private.collection_worker_state enable row level security;
revoke all on vayad_private.collection_worker_state from public, anon, authenticated, vayad_collection_runner, vayad_collection_monitor;

create function vayad_private.record_collection_heartbeat(completed integer)
returns void language sql security definer set search_path = '' as $$
  insert into vayad_private.collection_worker_state(singleton, last_completed_at, jobs_completed)
    values (true, pg_catalog.clock_timestamp(), completed)
  on conflict (singleton) do update
    set last_completed_at = excluded.last_completed_at, jobs_completed = excluded.jobs_completed
    where excluded.last_completed_at > collection_worker_state.last_completed_at
$$;
revoke all on function vayad_private.record_collection_heartbeat(integer) from public, anon, authenticated;
grant execute on function vayad_private.record_collection_heartbeat(integer) to vayad_collection_runner;

-- Return only a coarse operational state to the monitor. One minute between
-- polls and a bounded batch of 20 jobs leave headroom before this deadline.
create function vayad_private.collection_heartbeat_status()
returns text language sql security definer set search_path = '' as $$
  select coalesce((
    select case when last_completed_at >= pg_catalog.clock_timestamp() - interval '5 minutes'
      then 'healthy' else 'stale' end
    from vayad_private.collection_worker_state where singleton
  ), 'missing')
$$;
revoke all on function vayad_private.collection_heartbeat_status()
  from public, anon, authenticated, vayad_collection_runner;
grant usage on schema vayad_private to vayad_collection_monitor;
grant execute on function vayad_private.collection_heartbeat_status() to vayad_collection_monitor;
commit;
