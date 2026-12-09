do $$
declare
  ws uuid := '98700000-0000-4000-8000-000000000001';
begin
  if (select count(*) from vayad_private.group_collection_enrollments where workspace_id = ws) <> 1
    or not exists (select from vayad_private.group_collection_enrollments where workspace_id = ws
      and revision = 2 and invoice_id = '98700000-0000-4000-8000-000000000010')
    or (select count(*) from public.automation_jobs where workspace_id = ws and state = 'cancelled') <> 3
    or (select count(*) from public.client_activity where workspace_id = ws and kind = 'automation.review') <> 1
    or (select count(*) from public.audit_events where workspace_id = ws and action = 'workflow.assign') <> 1
    or exists (select from public.delivery_outbox where workspace_id = ws) then
    raise exception 'Group automation history, deduplication or cancellation failed';
  end if;
end $$;

set role vayad_worker;
do $$ begin
  if exists (select from public.automation_jobs where workspace_id = '98700000-0000-4000-8000-000000000001')
    or exists (select from public.automation_assignments where workspace_id = '98700000-0000-4000-8000-000000000001') then
    raise exception 'The legacy worker could read the guarded group queue';
  end if;
end $$;
reset role;
