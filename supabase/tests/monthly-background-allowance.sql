-- After every migration: ten pictures a month for each account, given back only when none was made.
begin;
do $$ begin
  if has_table_privilege('vayad_design_api', 'vayad_private.background_uses', 'select,insert,update,delete')
    or has_table_privilege('authenticated', 'vayad_private.background_uses', 'select')
    or has_function_privilege('vayad_design_api', 'vayad_private.backgrounds_left(bytea)', 'execute')
    or has_function_privilege('authenticated', 'vayad_private.settle_background(uuid,boolean)', 'execute')
    or has_function_privilege('anon', 'vayad_private.settle_background(uuid,boolean)', 'execute') then
    raise exception 'The monthly count can be read or changed directly';
  end if;
end $$;
delete from vayad_private.background_uses;
update vayad_private.ai_switches set designs = true, backgrounds = true where singleton;
-- Last month's pictures never count against this month.
insert into vayad_private.background_uses
  select gen_random_uuid(), sha256(uuid_send('a4000000-0000-4000-8000-000000000001')),
    date_trunc('month', clock_timestamp(), 'UTC') - interval '1 second' from generate_series(1, 10);

set local role vayad_design_api;
do $$
declare
  one constant uuid := 'a4000000-0000-4000-8000-000000000001';
  two constant uuid := 'a4000000-0000-4000-8000-000000000002';
  receipt uuid;
  remaining integer;
begin
  for made in 1..10 loop
    select attempt_id into receipt from vayad_private.reserve_design_generation(one, 'backgrounds') where status = 'allowed';
    if receipt is null then raise exception 'Picture % was refused', made; end if;
    perform vayad_private.record_design_generation(receipt, true);
    remaining := vayad_private.settle_background(receipt, true);
    if remaining <> 10 - made then raise exception 'Wrong count after picture %: %', made, remaining; end if;
  end loop;
  if (select r.status || coalesce(r.attempt_id::text, '') from vayad_private.reserve_design_generation(one, 'backgrounds') r)
      <> 'monthly_limit' then
    raise exception 'An eleventh picture was allowed';
  end if;
  if vayad_private.settle_background(receipt, null) <> 0 then raise exception 'An unknown outcome was given back'; end if;
  -- A request that made no picture is given back.
  if vayad_private.settle_background(receipt, false) <> 1 then raise exception 'A failed picture stayed counted'; end if;
  if vayad_private.settle_background(receipt, false) is not null then raise exception 'One picture was given back twice'; end if;
  -- Template designs and other accounts are not limited by this count.
  if (select r.status from vayad_private.reserve_design_generation(one, 'designs') r) <> 'allowed'
    or (select r.status from vayad_private.reserve_design_generation(two, 'backgrounds') r) <> 'allowed' then
    raise exception 'The limit reached another feature or account';
  end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.background_uses) <> 10
    or exists (select from vayad_private.background_uses where used_at < date_trunc('month', clock_timestamp(), 'UTC')) then
    raise exception 'Old or template requests were kept in the monthly count';
  end if;
  update vayad_private.ai_switches set backgrounds = false where singleton;
end $$;
set local role vayad_design_api;
do $$ begin
  if (select r.status from vayad_private.reserve_design_generation('a4000000-0000-4000-8000-000000000003', 'backgrounds') r) <> 'disabled' then
    raise exception 'A picture was allowed while the feature is off';
  end if;
end $$;
rollback;
