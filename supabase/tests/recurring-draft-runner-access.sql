begin;
insert into auth.users(id) values ('75000000-0000-4000-8000-000000000001');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('76000000-0000-4000-8000-000000000001', '75000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"2","unit_price":"19.75"}]');
insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
  values ('75000000-0000-4000-8000-000000000001', '76000000-0000-4000-8000-000000000001', 'weekly', 'UTC', (now() at time zone 'UTC')::date);

set local role authenticated;
do $$ begin
  if has_function_privilege('vayad_private.run_recurring_drafts_now()', 'execute') then
    raise exception 'An ordinary authenticated user can run the scheduler';
  end if;
end $$;
reset role;

set local role vayad_recurring_runner;
do $$ begin
  if has_table_privilege('public.invoice_drafts', 'select')
     or has_table_privilege('public.recurring_draft_rules', 'select')
     or has_table_privilege('public.recurring_draft_runs', 'insert')
     or has_function_privilege('vayad_private.run_recurring_draft_rules(timestamptz)', 'execute')
     or has_function_privilege('vayad_private.claim_jobs(text,timestamptz,interval,int)', 'execute') then
    raise exception 'The scheduler can access private data or bypass its fixed operation';
  end if;
  if vayad_private.run_recurring_drafts_now() <> 1 then
    raise exception 'The restricted scheduler could not process a due draft';
  end if;
  if vayad_private.run_recurring_drafts_now() <> 0 then
    raise exception 'A repeated trigger produced another copy';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.invoice_drafts where owner_id = '75000000-0000-4000-8000-000000000001'
      and currency = 'PHP' and items = '[{"quantity":"2","unit_price":"19.75"}]') <> 2
     or (select count(*) from public.recurring_draft_runs where owner_id = '75000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'The triggered run did not preserve the draft and record exactly one copy';
  end if;
end $$;
rollback;
