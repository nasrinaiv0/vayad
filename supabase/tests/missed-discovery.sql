-- Two workers and a restart must yield one review, no late assignment or message.
do $$ declare
  missed constant uuid := '98700000-0000-4000-8000-000000000011';
  ws constant uuid := '98700000-0000-4000-8000-000000000001';
begin
  if (select count(*) from vayad_private.group_collection_discovery_exceptions
        where workspace_id=ws) <> 1
     or not exists (select from vayad_private.group_collection_discovery_exceptions
        where workspace_id=ws and invoice_id=missed and revision=2)
     or (select count(*) from public.audit_events where workspace_id=ws
         and action='group_collection.schedule_review'
         and detail->>'invoice_id'=missed::text and detail->>'reason'='missed_date') <> 1
     or exists (select from public.automation_assignments where invoice_id=missed)
     or exists (select from public.automation_jobs where invoice_id=missed)
     or exists (select from public.delivery_outbox where workspace_id=ws) then
    raise exception 'Missed discovery did not produce exactly one safe review';
  end if;
end $$;
