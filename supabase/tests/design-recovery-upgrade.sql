-- A pre-existing daily reservation survives 021 and still counts against the same budget.
begin;
do $$ begin
  if (select daily_attempt_limit from vayad_private.design_generation_budget) is distinct from 2
    or (select count(*) from vayad_private.design_generation_attempts
      where subject_digest = sha256(uuid_send('a2000000-0000-4000-8000-000000000001'))) <> 1
    or exists (select from vayad_private.design_provider_outcomes) then
    raise exception 'The circuit did not preserve the existing budget and quota history';
  end if;
end $$;
set local role vayad_design_api;
do $$ begin
  if (select status from vayad_private.reserve_design_generation('a2000000-0000-4000-8000-000000000002'))
      is distinct from 'allowed'
    or (select status from vayad_private.reserve_design_generation('a2000000-0000-4000-8000-000000000003'))
      is distinct from 'service_limit' then
    raise exception 'Upgrade allowed the new circuit to bypass an existing reservation';
  end if;
end $$;
rollback;
delete from vayad_private.design_generation_attempts
  where subject_digest = sha256(uuid_send('a2000000-0000-4000-8000-000000000001'));
update vayad_private.design_generation_budget set daily_attempt_limit = null;
