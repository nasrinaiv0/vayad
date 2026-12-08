begin;

-- The scheduler login needs one operation and no access to customer or collection data.
do $$ begin
  create role vayad_recurring_runner nologin;
exception when duplicate_object then
  null;
end $$;

create function vayad_private.run_recurring_drafts_now() returns integer
language sql security definer set search_path = '' as $$
  select vayad_private.run_recurring_draft_rules(statement_timestamp())
$$;
revoke all on function vayad_private.run_recurring_drafts_now() from public, anon, authenticated;
grant usage on schema vayad_private to vayad_recurring_runner;
grant execute on function vayad_private.run_recurring_drafts_now() to vayad_recurring_runner;

commit;
