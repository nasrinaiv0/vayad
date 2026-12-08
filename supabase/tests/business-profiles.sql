-- Business profiles are private to their owner. Every assertion raises on failure; rolls back.
begin;
insert into auth.users(id) values ('a1000000-0000-4000-8000-0000000000a1'), ('b1000000-0000-4000-8000-0000000000b1')
  on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', true);
insert into public.business_profiles(profile) values ('{"use": "business", "name": "Altavera"}');
do $$ begin
  if (select owner_id from public.business_profiles) <> 'a1000000-0000-4000-8000-0000000000a1' then
    raise exception 'Profile not owned by its creator';
  end if;
  begin
    insert into public.business_profiles(owner_id, profile) values ('b1000000-0000-4000-8000-0000000000b1', '{"use": "personal"}');
    raise exception 'Created a profile for another account';
  exception when insufficient_privilege then null; end;
  begin
    update public.business_profiles set profile = jsonb_build_object('use', 'business', 'pad', repeat('x', 700000));
    raise exception 'Oversized profile accepted';
  exception when check_violation then null; end;
  begin
    update public.business_profiles set profile = '{"use": "admin"}';
    raise exception 'Unknown use type accepted';
  exception when check_violation then null; end;
  begin
    update public.business_profiles set profile = '{"name": "Missing use"}';
    raise exception 'Profile accepted without a use type';
  exception when check_violation then null; end;
  if public.export_personal_records() #>> '{business_profile,profile,name}' is distinct from 'Altavera' then
    raise exception 'Owner profile was not included in their records export';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'b1000000-0000-4000-8000-0000000000b1', true);
do $$ begin
  if exists (select from public.business_profiles) then raise exception 'Another account read the profile'; end if;
  if public.export_personal_records()->'business_profile' is distinct from 'null'::jsonb then
    raise exception 'Another account exported the profile';
  end if;
  update public.business_profiles set profile = '{"use": "personal"}';
  if found then raise exception 'Another account changed the profile'; end if;
  delete from public.business_profiles;
  if found then raise exception 'Another account deleted the profile'; end if;
end $$;

reset role;
insert into auth.mfa_factors(user_id, status) values ('a1000000-0000-4000-8000-0000000000a1', 'verified');
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', true);
select set_config('request.jwt.claims', '{"aal":"aal1"}', true);
do $$ begin
  if exists (select from public.business_profiles) then raise exception 'Verified account read profile at AAL1'; end if;
  update public.business_profiles set profile = '{"use": "personal"}';
  if found then raise exception 'Verified account updated profile at AAL1'; end if;
  delete from public.business_profiles;
  if found then raise exception 'Verified account deleted profile at AAL1'; end if;
  begin
    perform public.export_personal_records();
    raise exception 'Verified account exported profile at AAL1';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims', '{"aal":"aal2"}', true);
do $$ begin
  update public.business_profiles set profile = '{"use": "business", "name": "Updated studio"}';
  if not found then raise exception 'Verified account could not update its profile at AAL2'; end if;
  if public.export_personal_records() #>> '{business_profile,profile,name}' is distinct from 'Updated studio' then
    raise exception 'Verified account could not export its profile at AAL2';
  end if;
end $$;

reset role;
set local role anon;
do $$ begin
  begin perform 1 from public.business_profiles; raise exception 'Anonymous read profiles';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
