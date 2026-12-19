-- Disposable restored 019 fixture, after all numbered migrations and before other tests.
do $$ begin
  if (select count(*) from auth.users) <> 2
     or (select count(*) from public.invoice_drafts) <> 2
     or not exists (select from public.invoice_drafts
       where id = '93000000-0000-4000-8000-000000000002'
       and owner_id = '91000000-0000-4000-8000-000000000002'
       and currency = 'PHP' and items->0->>'unit_price' = '1000.00')
     or exists (select from vayad_private.subscription_entitlements)
     or (select count(distinct attempt_id) from vayad_private.design_generation_attempts) <> 2
     or (select count(*) from vayad_private.design_generation_attempts) <> 2 then
    raise exception '019 customer ownership, invoice values, quota history or access changed';
  end if;
end $$;
