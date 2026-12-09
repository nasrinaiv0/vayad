-- Verify the worker and monitor roles against disposable migration history.
begin;
set local role vayad_collection_monitor;
do $$ begin
  if vayad_private.collection_heartbeat_status() is distinct from 'missing' then
    raise exception 'An unstarted worker was marked healthy';
  end if;
  if has_table_privilege('vayad_private.collection_worker_state', 'select')
    or has_function_privilege('vayad_private.record_collection_heartbeat(integer)', 'execute')
    or has_function_privilege('vayad_private.claim_collection_job(uuid)', 'execute') then
    raise exception 'The heartbeat monitor has worker or data access';
  end if;
end $$;
reset role;
set local role vayad_collection_runner;
select vayad_private.record_collection_heartbeat(0);
select vayad_private.record_collection_heartbeat(5);
do $$ begin
  if has_function_privilege('vayad_private.collection_heartbeat_status()', 'execute') then
    raise exception 'Worker can use the monitor function';
  end if;
  begin
    perform from vayad_private.collection_worker_state;
    raise exception 'Runner can read the operator heartbeat table';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.record_collection_heartbeat(21);
    raise exception 'An out-of-range batch size was accepted';
  exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.collection_worker_state
      where jobs_completed = 5 and last_completed_at between transaction_timestamp() and clock_timestamp()) <> 1 then
    raise exception 'The heartbeat record was not atomically updated';
  end if;
end $$;
set local role vayad_collection_monitor;
do $$ begin
  if vayad_private.collection_heartbeat_status() is distinct from 'healthy' then
    raise exception 'Completed worker batch was not marked healthy';
  end if;
end $$;
reset role;
update vayad_private.collection_worker_state set last_completed_at = clock_timestamp() - interval '6 minutes';
set local role vayad_collection_monitor;
do $$ begin
  if vayad_private.collection_heartbeat_status() is distinct from 'stale' then
    raise exception 'Expired worker batch was still healthy';
  end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin
    perform vayad_private.collection_heartbeat_status();
    raise exception 'Browser role can read worker health';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.record_collection_heartbeat(0);
    raise exception 'Browser role can write worker heartbeat';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
