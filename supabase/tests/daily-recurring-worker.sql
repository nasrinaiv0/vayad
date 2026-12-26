begin;
do $$
begin
  delete from vayad_private.recurring_draft_worker_state;
  if vayad_private.recurring_drafts_worker_available() then raise exception 'Available before the first run'; end if;
  insert into vayad_private.recurring_draft_worker_state(last_run_at) values (now() - interval '24 hours 30 minutes');
  if not vayad_private.recurring_drafts_worker_available() then raise exception 'A daily run counts as switched off'; end if;
  update vayad_private.recurring_draft_worker_state set last_run_at = now() - interval '27 hours';
  if vayad_private.recurring_drafts_worker_available() then raise exception 'A missed day counts as switched on'; end if;
  if has_function_privilege('anon', 'vayad_private.recurring_drafts_worker_available()', 'execute') then raise exception 'Open to strangers'; end if;
end $$;
rollback;
