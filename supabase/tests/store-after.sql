-- Verify what the worker is deliberately unable to read. Then remove only this fixture.
begin;
do $$
declare
  accounts uuid[] := array(select ('dc000000-0000-4000-8000-00000000000'||i)::uuid from generate_series(1,4) i);
begin
  if (select count(*) from vayad_private.subscription_entitlements where owner_id = any(accounts)
      and store_managed and plan='annual' and revoked_at is null and valid_until > now()) <> 2
    or (select count(*) from vayad_private.subscription_entitlements where owner_id = any(accounts[1:2])) <> 1
    or exists (select from vayad_private.subscription_entitlements where owner_id = accounts[4])
    or (select count(*) from vayad_private.store_receipts where owner_id = any(accounts)) <> 3
    or (select count(*) from vayad_private.store_events where owner_id = accounts[3]) <> 1
    or (select count(*) from vayad_private.store_retired where owner_id = accounts[3]) <> 1
    or exists (select from vayad_private.store_receipts where owner_id = any(accounts)
               and (ack_pending or position('fixture.'::bytea in sealed)>0)) then
    raise exception 'Incorrect durable store state';
  end if;
  delete from auth.users where id = any(accounts) and email ~ '^receipt[1-4]@fixture\.test$';
  if exists(select from vayad_private.store_accounts where owner_id = any(accounts))
    or exists(select from vayad_private.store_receipts where owner_id = any(accounts))
    or exists(select from vayad_private.store_events where owner_id = any(accounts))
    or exists(select from vayad_private.store_retired where owner_id = any(accounts)) then
    raise exception 'Private purchase traces after erasure';
  end if;
end $$;
commit;
