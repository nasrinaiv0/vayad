begin;
insert into auth.users(id) values
  ('71000000-0000-4000-8000-000000000001'), ('71000000-0000-4000-8000-000000000002');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('72000000-0000-4000-8000-000000000001', '71000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"2","unit_price":"19.75"}]'),
  ('72000000-0000-4000-8000-000000000002', '71000000-0000-4000-8000-000000000002', 'USD', '[{"quantity":"1","unit_price":"6.50"}]');

do $$ begin
  if vayad_private.next_recurring_date(date '2028-01-31', date '2028-02-01', 'monthly') <> date '2028-02-29'
    or vayad_private.next_recurring_date(date '2028-01-31', date '2028-03-01', 'monthly') <> date '2028-03-31'
    or vayad_private.next_recurring_date(date '2028-01-02', date '2028-01-03', 'weekly') <> date '2028-01-09' then
    raise exception 'Recurring month-end or weekly calculation failed';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"aal":"aal1"}', true);
do $$ begin
  if public.recurring_drafts_worker_available() then raise exception 'Runner is available before heartbeat'; end if;
  insert into public.recurring_draft_rules(source_draft_id, cadence, timezone, start_date)
    values ('72000000-0000-4000-8000-000000000001', 'weekly', 'Asia/Manila', (now() at time zone 'Asia/Manila')::date);
  if (select next_run_at from public.recurring_draft_rules) < statement_timestamp() - interval '24 hours'
     or (select next_run_at at time zone 'Asia/Manila' from public.recurring_draft_rules)::time <> time '00:00' then
    raise exception 'Start date did not use local midnight';
  end if;
  begin
    insert into public.recurring_draft_rules(source_draft_id, cadence, timezone, start_date)
      values ('72000000-0000-4000-8000-000000000002', 'daily', 'UTC', (now() at time zone 'UTC')::date);
    raise exception 'Another user draft could be scheduled';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.recurring_draft_rules(source_draft_id, cadence, timezone, start_date)
      values ('72000000-0000-4000-8000-000000000001', 'daily', 'Not/AZone', current_date);
    raise exception 'Invalid time zone accepted';
  exception when invalid_parameter_value then null; end;
  begin
    update public.recurring_draft_rules set next_run_at = now();
    raise exception 'User can override the worker schedule';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.run_recurring_draft_rules(statement_timestamp());
    raise exception 'Authenticated account can invoke the worker';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000002', true);
do $$ begin
  if exists (select from public.recurring_draft_rules) then raise exception 'Cross-tenant rule visible'; end if;
  update public.recurring_draft_rules set enabled = false;
  if found then raise exception 'Cross-tenant rule updated'; end if;
  delete from public.recurring_draft_rules;
  if found then raise exception 'Cross-tenant rule cancelled'; end if;
end $$;

reset role;
set local role vayad_worker;
do $$ begin
  if vayad_private.run_recurring_draft_rules(statement_timestamp()) <> 1
    or vayad_private.run_recurring_draft_rules(statement_timestamp()) <> 0 then
    raise exception 'Initial occurrence did not create exactly one draft';
  end if;
end $$;

reset role;
do $$ begin
  if (select count(*) from public.invoice_drafts where owner_id = '71000000-0000-4000-8000-000000000001'
      and currency = 'PHP' and items = '[{"quantity":"2","unit_price":"19.75"}]') <> 2 then
    raise exception 'Worker changed the exact stored draft inputs';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);
update public.recurring_draft_rules set enabled = false;
reset role;
set local role vayad_worker;
do $$ begin
  if vayad_private.run_recurring_draft_rules(statement_timestamp() + interval '28 days') <> 0 then
    raise exception 'Paused schedule generated a draft';
  end if;
end $$;
reset role;

set local role authenticated;
update public.recurring_draft_rules set enabled = true;
reset role;
set local role vayad_worker;
do $$ begin
  if vayad_private.run_recurring_draft_rules(statement_timestamp() + interval '28 days') <> 1
    or vayad_private.run_recurring_draft_rules(statement_timestamp() + interval '28 days') <> 0 then
    raise exception 'A late runner generated a backlog or failed to advance';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000002', true);
do $$ begin
  if exists (select from public.recurring_draft_runs) then raise exception 'Cross-tenant recurring history visible'; end if;
  begin
    delete from public.recurring_draft_runs;
    raise exception 'Browser session can change recurring history';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into auth.mfa_factors(user_id, status) values ('71000000-0000-4000-8000-000000000001', 'verified');
set local role authenticated;
select set_config('request.jwt.claim.sub', '71000000-0000-4000-8000-000000000001', true);
do $$ begin
  if exists (select from public.recurring_draft_rules) then raise exception 'Password-only session read enrolled user rules'; end if;
  if exists (select from public.recurring_draft_runs) then raise exception 'Password-only session read enrolled user history'; end if;
end $$;
select set_config('request.jwt.claims', '{"aal":"aal2"}', true);
do $$ begin
  if (select count(*) from public.recurring_draft_rules) <> 1 then raise exception 'MFA owner cannot read their rule'; end if;
  delete from public.recurring_draft_rules;
  if not found or (select count(*) from public.invoice_drafts) <> 3 or (select count(*) from public.recurring_draft_runs) <> 2 then
    raise exception 'Cancelling a rule removed previously generated drafts or their history';
  end if;
end $$;
rollback;
