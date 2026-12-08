-- Synthetic acceptance after the Python adapter stores a complete draft.
begin;
create table public.draft_proposal_trigger_probe (id integer);
do $$ begin
  if has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE')
     or not (select relrowsecurity from pg_class where oid = 'public.draft_proposal_trigger_probe'::regclass) then
    raise exception 'Advisor hardening left direct access or broke automatic RLS';
  end if;
end $$;

do $$ begin
  if exists (
    select from pg_constraint fk where fk.conname in (
      'automation_rule_versions_approved_by_fkey',
      'payment_allocations_payment_invoice_fkey', 'workspaces_created_by_fkey'
    ) and not exists (
      select from pg_index idx where idx.indrelid = fk.conrelid and idx.indisvalid
        and idx.indpred is null and idx.indkey[0:cardinality(fk.conkey)-1] = fk.conkey
    )
  ) then
    raise exception 'Advisor hardening left a foreign key without a covering index';
  end if;
end $$;

do $$ begin
  if (select count(*) from public.invoice_drafts where id='93000000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.invoice_draft_snapshots where draft_id='93000000-0000-4000-8000-000000000001') <> 1
     or (select items from public.invoice_drafts where id='93000000-0000-4000-8000-000000000001')
       <> '[{"quantity":"1","unit_price":"1000.00"}]'::jsonb then
    raise exception 'Atomic storage projection or retry failed';
  end if;
end $$;
-- Exercise scope independently of existing column-level protection.
insert into public.workspaces(id, name, created_by)
  values ('95000000-0000-4000-8000-000000000001', 'Synthetic workspace',
          '91000000-0000-4000-8000-000000000002');
grant insert(workspace_id) on public.workspace_clients to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000001"}',true);
do $$ begin
  begin
    insert into public.invoice_drafts(currency, items)
      values ('KWD', '[{"quantity":"1","unit_price":"1.234"}]');
    raise exception 'The old partial browser save path accepted a new market currency';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.workspace_clients(name, workspace_id)
      values ('Synthetic workspace contact', '95000000-0000-4000-8000-000000000001');
    raise exception 'Personal contact writer can create a workspace contact';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.invoice_draft_snapshots) <> 2
    or (select count(*) from public.invoice_draft_snapshots
        where previous_draft_id = '93000000-0000-4000-8000-000000000001') <> 1
    or public.export_personal_records() #>> '{drafts,0,snapshot,totals,total}' is distinct from '1008.00'
    or public.export_personal_records() #>> '{drafts,0,snapshot,content,reference}' is distinct from 'PO-SYNTHETIC' then
    raise exception 'Owner snapshot or complete export missing';
  end if;
  begin
    insert into public.invoice_draft_snapshots(draft_id,owner_id,snapshot)
      values ('93000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001','{}');
    raise exception 'Browser direct write allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.persist_complete_draft('91000000-0000-4000-8000-000000000001',
      '92000000-0000-4000-8000-000000000001','aal1','93000000-0000-4000-8000-000000000001','{}');
    raise exception 'Browser can call server writer';
  exception when insufficient_privilege then null; end;
  insert into public.recurring_draft_rules(source_draft_id,cadence,timezone,start_date)
    values ('93000000-0000-4000-8000-000000000001','weekly','Asia/Manila',
            (statement_timestamp() at time zone 'Asia/Manila')::date);
end $$;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  if exists(select from public.invoice_draft_snapshots) then raise exception 'Cross-tenant snapshot read'; end if;
  if not exists (
    select from public.recurring_draft_rules
    where id = '94000000-0000-4000-8000-000000000001' and not enabled
  ) or (select count(*) from public.recurring_draft_runs) <> 1
     or (select count(*) from public.invoice_drafts) <> 2 then
    raise exception 'Existing schedule was not paused with its historical drafts and runs preserved';
  end if;
  if public.export_personal_records() #>> '{business_profile,profile,name}' is distinct from 'Historical studio'
     or public.export_personal_records() #> '{drafts,0,snapshot}' is distinct from 'null'::jsonb then
    raise exception 'Restored legacy records were not exported faithfully';
  end if;
  begin
    update public.recurring_draft_rules set enabled = true
    where id = '94000000-0000-4000-8000-000000000001';
    raise exception 'Resumed a schedule using a legacy source';
  exception when check_violation then null; end;
  begin
    insert into public.recurring_draft_rules(source_draft_id,cadence,timezone,start_date)
      values ('93000000-0000-4000-8000-000000000003','weekly','UTC',
              (statement_timestamp() at time zone 'UTC')::date);
    raise exception 'Scheduled an incomplete source';
  exception when check_violation then null; end;
  begin
    insert into public.recurring_draft_rules(source_draft_id,cadence,timezone,start_date)
      values ('93000000-0000-4000-8000-000000000001','weekly','UTC',
              (statement_timestamp() at time zone 'UTC')::date);
    raise exception 'Scheduled another account''s source';
  exception when check_violation then null; end;
end $$;
reset role;
set local role vayad_worker;
do $$ begin
  if vayad_private.run_recurring_draft_rules(statement_timestamp()) <> 1
     or vayad_private.run_recurring_draft_rules(statement_timestamp()) <> 0 then
    raise exception 'Recurring snapshot occurrence duplicated or lost';
  end if;
end $$;
reset role;
do $$ declare generated jsonb; expected_issue date; source_logo text; begin
  select snapshot #>> '{content,presentation,logo_png}' into source_logo
    from public.invoice_draft_snapshots where draft_id = '93000000-0000-4000-8000-000000000001';
  select s.snapshot, (r.scheduled_at at time zone r.timezone)::date into generated, expected_issue
    from public.recurring_draft_runs r join public.invoice_draft_snapshots s on s.draft_id=r.draft_id
    where r.owner_id='91000000-0000-4000-8000-000000000001';
  if generated is null or generated #>> '{content,invoice,issue_date}' is distinct from to_char(expected_issue,'YYYY-MM-DD')
    or generated #>> '{content,invoice,due_date}' is distinct from to_char(expected_issue+30,'YYYY-MM-DD')
    or generated #>> '{content,invoice,notes}' is distinct from 'Retain notes'
    or generated #>> '{content,client_name}' is distinct from 'Synthetic customer'
    or generated #>> '{content,sender,tax_id}' is distinct from 'TEST-001'
    or generated #>> '{content,reference}' is distinct from 'PO-SYNTHETIC'
    or generated #> '{content,draft_number}' is not null
    or generated #>> '{content,presentation,sender_label}' is distinct from 'Synthetic billing'
    or source_logo is null or generated #>> '{content,presentation,logo_png}' is distinct from source_logo
    or generated #>> '{content,custom_fields,Project}' is distinct from 'Synthetic project'
    or generated #>> '{content,invoice,items,0,tax_percent}' is distinct from '12'
    or generated #>> '{content,invoice,items,0,discount_percent}' is distinct from '10'
    or generated #>> '{totals,total}' is distinct from '1008.00' then
    raise exception 'Recurring full snapshot changed financial inputs or dates';
  end if;
end $$;
insert into auth.mfa_factors(user_id,status) values ('91000000-0000-4000-8000-000000000001','verified');
set local role vayad_draft_api;
do $$ begin
  begin
    perform vayad_private.read_complete_draft('91000000-0000-4000-8000-000000000001',
      '92000000-0000-4000-8000-000000000001','aal1','93000000-0000-4000-8000-000000000001');
    raise exception 'MFA bypass';
  exception when insufficient_privilege then null; end;
  if not exists (
    select from vayad_private.read_complete_draft('91000000-0000-4000-8000-000000000001',
      '92000000-0000-4000-8000-000000000003','aal2','93000000-0000-4000-8000-000000000001')
    where snapshot is not null
  ) then
    raise exception 'Verified MFA session denied';
  end if;
end $$;
reset role;
delete from auth.sessions where id='92000000-0000-4000-8000-000000000003';
set local role vayad_draft_api;
do $$ begin
  begin
    perform vayad_private.read_complete_draft('91000000-0000-4000-8000-000000000001',
      '92000000-0000-4000-8000-000000000003','aal2','93000000-0000-4000-8000-000000000001');
    raise exception 'Revoked session allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal2","session_id":"92000000-0000-4000-8000-000000000003"}',true);
do $$ begin
  if exists(select from public.invoice_draft_snapshots) then raise exception 'Revoked direct read allowed'; end if;
  begin perform public.export_personal_records(); raise exception 'Revoked export allowed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from auth.mfa_factors where user_id = '91000000-0000-4000-8000-000000000001';
delete from auth.users where id = '91000000-0000-4000-8000-000000000001';
do $$ begin
  if exists(select from public.invoice_draft_snapshots) then
    raise exception 'Draft snapshots survived synthetic account deletion';
  end if;
end $$;
rollback;
