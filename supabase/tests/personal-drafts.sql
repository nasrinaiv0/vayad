-- Run as a database administrator against a disposable Supabase database.
begin;
insert into auth.users (id) values ('11111111-1111-4111-8111-111111111111'), ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.invoice_drafts (currency,items) values ('PHP','[{"quantity":"1","unit_price":"24.50"}]');
do $$ begin
 if (select count(*) from public.invoice_drafts) <> 1 then raise exception 'Owner cannot read draft'; end if;
end $$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$ begin
 if exists(select from public.invoice_drafts) then raise exception 'Cross-account read'; end if;
 begin
  insert into public.invoice_drafts(owner_id,currency,items) values ('11111111-1111-4111-8111-111111111111','PHP','[{}]');
  raise exception 'Owner spoof allowed';
 exception when insufficient_privilege then null; end;
end $$;
do $$ begin
 begin
  insert into public.invoice_drafts(currency,items) values ('PHP','[{"quantity":"0","unit_price":"99"}]');
  raise exception 'Malformed draft accepted';
 exception when check_violation then null; end;
end $$;
set local role anon;
do $$ begin
 begin perform 1 from public.invoice_drafts; raise exception 'Anonymous read allowed';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
