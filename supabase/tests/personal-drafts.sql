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

-- Two personal workspaces have independent client directories.
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.workspace_clients(id,name,email)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','First client','first@example.test');

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
insert into public.workspace_clients(id,name) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Second client');
do $$
begin
  if (select count(*) from public.workspace_clients) <> 1 or
     exists(select from public.workspace_clients where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then
    raise exception 'Second owner has incorrect client visibility';
  end if;
  update public.workspace_clients set name='Unauthorized edit' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if found then raise exception 'Cross-owner client edit allowed'; end if;
  begin
    insert into public.workspace_clients(owner_id,name) values ('11111111-1111-4111-8111-111111111111','Spoofed client');
    raise exception 'Spoofed client owner allowed';
  exception when insufficient_privilege then null; end;
  begin
    update public.workspace_clients set owner_id='11111111-1111-4111-8111-111111111111' where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    raise exception 'Client ownership reassignment allowed';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
begin
  if (select count(*) from public.workspace_clients) <> 1 or not exists(
    select from public.workspace_clients where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and name='First client'
  ) then raise exception 'First owner has incorrect client state'; end if;
  update public.workspace_clients set name='Revised client',email='new@example.test' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if not exists(select from public.workspace_clients where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    and name='Revised client' and email='new@example.test') then raise exception 'Owner edit did not persist'; end if;
end $$;

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$
begin
  begin perform 1 from public.workspace_clients; raise exception 'Anonymous client read allowed';
  exception when insufficient_privilege then null; end;
  begin insert into public.workspace_clients(name) values ('Anonymous client'); raise exception 'Anonymous client insert allowed';
  exception when insufficient_privilege then null; end;
  begin update public.workspace_clients set name='Anonymous edit'; raise exception 'Anonymous client update allowed';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
