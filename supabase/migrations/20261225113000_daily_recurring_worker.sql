-- The job that makes repeating drafts runs once a day. Judged by the last 15 minutes it looked switched off for almost the whole day.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function vayad_private.recurring_drafts_worker_available() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from vayad_private.recurring_draft_worker_state
                 where singleton and last_run_at >= statement_timestamp() - interval '26 hours')
$$;

commit;
