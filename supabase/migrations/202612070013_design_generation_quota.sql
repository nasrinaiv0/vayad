begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_design_api') then
    create role vayad_design_api nologin;
  end if;
end $$;

-- An operator must set a reviewed daily budget before the API can reserve any attempts.
create table vayad_private.design_generation_budget (
  singleton boolean primary key default true check (singleton),
  daily_attempt_limit integer check (daily_attempt_limit between 1 and 1000)
);
insert into vayad_private.design_generation_budget default values;

create table vayad_private.design_generation_attempts (
  subject_digest bytea not null check (octet_length(subject_digest) = 32),
  reserved_at timestamptz not null
);

alter table vayad_private.design_generation_budget enable row level security;
alter table vayad_private.design_generation_attempts enable row level security;
revoke all on vayad_private.design_generation_budget, vayad_private.design_generation_attempts
  from public, anon, authenticated, vayad_design_api;

create function vayad_private.reserve_design_attempt(p_subject uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  daily_limit integer;
  attempt_time timestamptz;
  actor_digest bytea;
  daily_count integer;
  hourly_count integer;
begin
  -- Each query after this row lock must see the preceding reservation's commit.
  if p_subject is null or current_setting('transaction_isolation') <> 'read committed' then
    return 'disabled';
  end if;

  select budget.daily_attempt_limit into daily_limit
    from vayad_private.design_generation_budget budget where budget.singleton for update;
  if daily_limit is null then
    return 'disabled';
  end if;

  attempt_time := clock_timestamp();
  actor_digest := sha256(uuid_send(p_subject));
  delete from vayad_private.design_generation_attempts attempts
    where attempts.reserved_at <= attempt_time - interval '24 hours';

  select count(*), count(*) filter (
    where attempts.subject_digest = actor_digest and attempts.reserved_at > attempt_time - interval '1 hour'
  ) into daily_count, hourly_count from vayad_private.design_generation_attempts attempts;
  if hourly_count >= 6 then
    return 'account_limit';
  end if;
  if daily_count >= daily_limit then
    return 'service_limit';
  end if;

  insert into vayad_private.design_generation_attempts (subject_digest, reserved_at)
    values (actor_digest, attempt_time);
  return 'allowed';
end $$;

revoke all on function vayad_private.reserve_design_attempt(uuid) from public, anon, authenticated;
grant usage on schema vayad_private to vayad_design_api;
grant execute on function vayad_private.reserve_design_attempt(uuid) to vayad_design_api;

commit;
