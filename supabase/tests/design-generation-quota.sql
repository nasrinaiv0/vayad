begin;

set local role authenticated;
do $$ begin
  if has_function_privilege('vayad_private.reserve_design_attempt(uuid)', 'execute')
     or has_function_privilege('vayad_private.reserve_design_generation(uuid)', 'execute')
     or has_function_privilege('vayad_private.record_design_generation(uuid,boolean)', 'execute') then
    raise exception 'An authenticated client can reserve the provider budget';
  end if;
end $$;
reset role;

set local role vayad_design_api;
do $$ begin
  if has_table_privilege('vayad_private.design_generation_budget', 'select,update')
     or has_table_privilege('vayad_private.design_generation_attempts', 'select,insert,delete')
     or has_table_privilege('public.invoice_drafts', 'select')
     or has_function_privilege('vayad_private.run_recurring_drafts_now()', 'execute') then
    raise exception 'Design API role can read private data or change its budget';
  end if;
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000001')) is distinct from 'disabled' then
    raise exception 'Design generation was enabled without an operator budget';
  end if;
end $$;
reset role;

update vayad_private.design_generation_budget set daily_attempt_limit = 7;
insert into vayad_private.design_generation_attempts (subject_digest, reserved_at)
  values (sha256(uuid_send('a0000000-0000-4000-8000-000000000001')), clock_timestamp() - interval '25 hours');

set local role vayad_design_api;
do $$ begin
  for attempt in 1..6 loop
    if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000001')) is distinct from 'allowed' then
      raise exception 'Eligible account request was denied';
    end if;
  end loop;
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000001')) is distinct from 'account_limit' then
    raise exception 'Account exceeded its rolling hourly quota';
  end if;
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000002')) is distinct from 'allowed' then
    raise exception 'A different account could not use the remaining daily attempt';
  end if;
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000003')) is distinct from 'service_limit' then
    raise exception 'Multiple accounts exceeded the shared daily budget';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from vayad_private.design_generation_attempts) <> 7
     or exists (select from vayad_private.design_generation_attempts
       where reserved_at <= clock_timestamp() - interval '24 hours') then
    raise exception 'Only active admitted attempts should remain in the ledger';
  end if;
end $$;

-- An older account reservation still counts toward the provider budget for the rest of the day.
update vayad_private.design_generation_budget set daily_attempt_limit = 8;
update vayad_private.design_generation_attempts set reserved_at = clock_timestamp() - interval '2 hours';

set local role vayad_design_api;
do $$ begin
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000001')) is distinct from 'allowed' then
    raise exception 'The hourly window did not expire';
  end if;
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000004')) is distinct from 'service_limit' then
    raise exception 'Older attempts disappeared before the daily window expired';
  end if;
end $$;

rollback;

begin isolation level repeatable read;
update vayad_private.design_generation_budget set daily_attempt_limit = 100;
set local role vayad_design_api;
do $$ begin
  if (select status from vayad_private.reserve_design_generation('a0000000-0000-4000-8000-000000000001')) is distinct from 'disabled' then
    raise exception 'A transaction with a stale snapshot can reserve the budget';
  end if;
end $$;
rollback;
