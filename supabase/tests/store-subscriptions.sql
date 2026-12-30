-- Disposable customers and provider observations, never store credentials or a real order.
begin;
insert into auth.users(id,email,created_at) values
('db000000-0000-4000-8000-000000000001','buy@example.test',now()),
('db000000-0000-4000-8000-000000000002','other@example.test',now()),
('db000000-0000-4000-8000-000000000003','granted@example.test',now()),
('db000000-0000-4000-8000-000000000004','legacy@example.test',now());
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until,console_grant)
select id,'annual',now(),now()+interval '1 year',email='granted@example.test'
from auth.users where email in ('granted@example.test','legacy@example.test');
do $$ declare f regprocedure; begin
  foreach f in array array[
    'vayad_private.store_register(uuid,text,text)'::regprocedure,
    'vayad_private.store_recheck(text)'::regprocedure,
    'vayad_private.store_apply(text,text,bytea,bytea,text,text,timestamptz,timestamptz,boolean,boolean,bytea,bigint,bytea)'::regprocedure
  ] loop
    if has_function_privilege('anon',f,'execute') or has_function_privilege('authenticated',f,'execute')
        or not has_function_privilege('vayad_store_runner',f,'execute') then
      raise exception 'bad function permissions %', f;
    end if;
  end loop;
  if has_table_privilege('vayad_store_runner','vayad_private.store_receipts','select,insert,update,delete')
    or has_table_privilege('authenticated','vayad_private.store_receipts','select,insert,update,delete')
    or has_table_privilege('anon','vayad_private.store_accounts','select') then raise exception 'unexpected access'; end if;
end $$;

set local role vayad_store_runner;
do $$
declare
  one uuid := 'db000000-0000-4000-8000-000000000001';
  two uuid := 'db000000-0000-4000-8000-000000000002';
  signed_up text := repeat('a',64); other_user text := repeat('b',64);
  prior bytea := decode(repeat('12',32),'hex'); purchase bytea := decode(repeat('24',32),'hex');
  payload bytea := decode(repeat('34',75),'hex'); event bytea := decode(repeat('42',32),'hex');
  started timestamptz := now()-interval '1 day'; until_at timestamptz := now()+interval '30 days';
begin
  if not vayad_private.store_register(one,'play',signed_up)
     or not vayad_private.store_register(one,'play',signed_up)
     or not vayad_private.store_register(two,'play',other_user)
     or vayad_private.store_register('db000000-0000-4000-8000-000000000003','play',repeat('c',64))
     or vayad_private.store_register('db000000-0000-4000-8000-000000000004','play',repeat('d',64))
     or vayad_private.store_register(one,'play',other_user) then raise exception 'account binding failure'; end if;
  if vayad_private.store_apply('play',signed_up,prior,payload,'monthly','ACTIVE',started,until_at,
      true,true,null,2,event) <> 'ok' then raise exception 'first grant'; end if;
  if vayad_private.store_apply('play',signed_up,prior,payload,'monthly','ACTIVE',started,until_at,
      true,true,null,3,event) <> 'duplicate' then raise exception 'event replay'; end if;
  if vayad_private.store_apply('play',other_user,prior,payload,'monthly','ACTIVE',started,until_at,
      true,false,null,4,null) <> 'conflict' then raise exception 'wrong owner'; end if;
  if vayad_private.store_apply('play',other_user,purchase,payload,'annual','ACTIVE',started,until_at,
      true,false,prior,5,null) <> 'conflict' then raise exception 'linked across accounts'; end if;
  if vayad_private.store_apply('play',signed_up,purchase,payload,'annual','CANCELED',started,until_at,
      true,false,prior,6,null) <> 'ok' then raise exception 'upgrade'; end if;
  if vayad_private.store_apply('play',signed_up,prior,payload,'monthly','ACTIVE',started,until_at,
      true,false,null,7,null) <> 'retired' then raise exception 'replacement leaked'; end if;
  if vayad_private.store_apply('play',signed_up,purchase,payload,'annual','EXPIRED',started,until_at,
      false,false,prior,5,null) <> 'stale' then raise exception 'out of order'; end if;
end $$;
reset role;
do $$ begin
 if not exists(select from vayad_private.subscription_entitlements where owner_id='db000000-0000-4000-8000-000000000001'
   and store_managed and not console_grant and plan='annual' and revoked_at is null and valid_until=now()+interval '30 days')
   or exists(select from vayad_private.subscription_entitlements where owner_id='db000000-0000-4000-8000-000000000002')
   then raise exception 'incorrect access projection'; end if;
end $$;
update vayad_private.store_receipts set next_check=now()-interval '1 minute' where active;
set local role vayad_store_runner;
do $$ declare
  ref bytea := decode(repeat('24',32),'hex'); payload bytea := decode(repeat('34',75),'hex');
  one uuid := 'db000000-0000-4000-8000-000000000001'; apple text := 'db000000-0000-4000-8000-000000000012';
begin
 if (select count(*) from vayad_private.store_recheck('play'))<>1 then raise exception 'no retry'; end if;
 if exists(select from vayad_private.store_recheck('play')) then raise exception 'duplicate claim'; end if;
 if not vayad_private.store_register(one,'apple',apple) then raise exception 'additional provider'; end if;
 perform vayad_private.store_apply('apple',apple,ref,payload,'monthly','ACTIVE',now()-interval '1 day',
   now()+interval '1 month',true,false,null,8,null);
 perform vayad_private.store_apply('play',repeat('a',64),ref,payload,'annual','ON_HOLD',now()-interval '1 day',
   now()+interval '1 year',false,false,null,9,null);
end $$;
reset role;
do $$ begin
 if not exists(select from vayad_private.subscription_entitlements where owner_id='db000000-0000-4000-8000-000000000001'
               and plan='monthly' and revoked_at is null) then raise exception 'other store also removed'; end if;
 perform vayad_private.store_apply('apple','db000000-0000-4000-8000-000000000012',decode(repeat('24',32),'hex'),
   decode(repeat('34',75),'hex'),'monthly','REVOKED',now()-interval '1 day',now()+interval '1 month',false,false,null,10,null);
 if not exists(select from vayad_private.subscription_entitlements where owner_id='db000000-0000-4000-8000-000000000001'
              and revoked_at is not null) then raise exception 'revocation missing'; end if;
 delete from auth.users where id='db000000-0000-4000-8000-000000000001';
 if exists(select from vayad_private.store_receipts) or exists(select from vayad_private.store_events)
   or exists(select from vayad_private.store_retired) then raise exception 'store data left after erasure'; end if;
end $$;
rollback;
