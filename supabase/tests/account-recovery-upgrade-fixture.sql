-- Before the recovery migration on the restored synthetic database. Neither
-- an overdue manual request nor one already under review opts anyone in.
insert into public.privacy_requests(id, requester_id, kind, status, created_at) values
  ('abdb0000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001',
   'account_deletion','received',now() - interval '60 days'),
  ('abdb0000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002',
   'account_deletion','in_review',now() - interval '40 days');
update vayad_private.privacy_cases set hold_reason = 'legal_duty', hold_until = current_date + 5, hold_set_at = now()
  where request_id = 'abdb0000-0000-4000-8000-000000000002';
insert into vayad_private.apple_deletion_grants(request_id,envelope)
  values ('abdb0000-0000-4000-8000-000000000002',decode(repeat('ab',64),'hex'));
