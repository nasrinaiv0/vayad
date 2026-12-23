-- Owner decision, 23 December 2026: Vayad sets no AI request limit of its own.
-- The AI provider's credit, key and rate limits apply. The owner's switches and the pause after
-- repeated provider failures stay, and each request is still counted for 24 hours.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function vayad_private.reserve_design_attempt(p_subject uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare attempt_time timestamptz := clock_timestamp();
begin
  if p_subject is null or current_setting('transaction_isolation') <> 'read committed' then
    return 'disabled';
  end if;
  delete from vayad_private.design_generation_attempts attempts
    where attempts.reserved_at <= attempt_time - interval '24 hours';
  insert into vayad_private.design_generation_attempts (subject_digest, reserved_at)
    values (sha256(uuid_send(p_subject)), attempt_time);
  return 'allowed';
end $$;

-- The budget row stays, empty, because console_read still reports it to older web versions.
update vayad_private.design_generation_budget set daily_attempt_limit = null where daily_attempt_limit is not null;
drop function public.console_set_ai_limit(integer);
drop function vayad_private.console_set_ai_limit(integer);

commit;
