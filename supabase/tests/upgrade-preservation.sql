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
