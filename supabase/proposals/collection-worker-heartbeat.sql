-- Rehearse after migration 012. Keep the heartbeat private to database operators.
begin;
create table vayad_private.collection_worker_state (
  singleton boolean primary key default true check (singleton),
  last_completed_at timestamptz not null,
  jobs_completed integer not null check (jobs_completed between 0 and 20)
);
alter table vayad_private.collection_worker_state enable row level security;
revoke all on vayad_private.collection_worker_state from public, anon, authenticated, vayad_collection_runner;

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
commit;
