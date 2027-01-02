-- Disposable restored 019 fixture, after all numbered migrations and before other tests.
do $$ begin
  if (select count(*) from auth.users) <> 2
     or (select count(*) from public.invoice_drafts) <> 2
     or not exists (select from public.invoice_drafts
       where id = '93000000-0000-4000-8000-000000000002'
       and owner_id = '91000000-0000-4000-8000-000000000002'
       and currency = 'PHP' and items->0->>'unit_price' = '1000.00')
     or exists (select from vayad_private.subscription_entitlements)
     or exists (select from vayad_private.design_generation_attempts
       where subject_digest <> decode(repeat('00',32),'hex')
          or reserved_at <> '2025-01-02 12:34:56.123456+00'::timestamptz)
     or (select count(distinct attempt_id) from vayad_private.design_generation_attempts) <> 2
     or (select count(*) from vayad_private.design_generation_attempts) <> 2 then
    raise exception '019 customer ownership, invoice values, quota history or access changed';
  end if;
end $$;

-- A new reservation expires both old entries and receives a fresh identity.
begin;
update vayad_private.design_generation_budget set daily_attempt_limit=2 where singleton;
do $$ begin
  if vayad_private.reserve_design_attempt('91000000-0000-4000-8000-000000000001') <> 'allowed' then
    raise exception 'Reservation after identity backfill was rejected';
  end if;
  if (select count(*) from vayad_private.design_generation_attempts) <> 1
     or not exists (select from vayad_private.design_generation_attempts
       where attempt_id > 2 and subject_digest = sha256(uuid_send('91000000-0000-4000-8000-000000000001'))
         and reserved_at >= transaction_timestamp()) then
    raise exception 'Reservation after identity backfill was not isolated';
  end if;
end $$;
rollback;

-- The two old requests retain their status, hold and grant. Exercise the
-- actual worker and then remove just this fixture before later queue tests.
begin;
do $$
declare
  pending constant uuid := 'abdb0000-0000-4000-8000-000000000001';
  reviewed constant uuid := 'abdb0000-0000-4000-8000-000000000002';
begin
  if exists (select from vayad_private.privacy_cases where delete_at is not null or lease is not null or retry_at is not null)
    or exists (select from vayad_private.deletion_worker_state where last_run_at is not null)
    or not exists (select from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
      where r.id = pending and r.status = 'received' and r.requester_id = '91000000-0000-4000-8000-000000000001')
    or not exists (select from public.privacy_requests r join vayad_private.privacy_cases c on c.request_id = r.id
      where r.id = reviewed and r.status = 'in_review' and r.requester_id = '91000000-0000-4000-8000-000000000002'
        and c.hold_reason = 'legal_duty')
    or vayad_private.read_apple_deletion_grant(reviewed) is distinct from decode(repeat('ab',64),'hex') then
    raise exception 'Recovery migration changed a manual request or started a schedule';
  end if;
end $$;
set local role vayad_deletion_runner;
do $$ begin
  if vayad_private.claim_due_deletion() is not null then raise exception 'An old manual request became due'; end if;
end $$;
rollback;
delete from public.privacy_requests where id in
  ('abdb0000-0000-4000-8000-000000000001','abdb0000-0000-4000-8000-000000000002');
