-- Run in the synthetic rehearsal after the private heartbeat proposal.
begin;
set local role vayad_collection_runner;
select vayad_private.record_collection_heartbeat(0);
select vayad_private.record_collection_heartbeat(5);
do $$ begin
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
set local role authenticated;
do $$ begin
  begin
    perform vayad_private.record_collection_heartbeat(0);
    raise exception 'Browser role can write worker heartbeat';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
