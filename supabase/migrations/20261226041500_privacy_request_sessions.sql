-- A session that was signed out can no longer read, open or cancel a privacy request. Until now its access token kept
-- working here for the rest of its hour, so "Sign out everywhere" didn't stop a copied one.
-- settings-session-assurance.sql, still a proposal, adds the same rule to more tables under its own name.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create policy require_live_session on public.privacy_requests as restrictive for all to authenticated
  using ((select vayad_private.active_workspace_session()))
  with check ((select vayad_private.active_workspace_session()));
commit;
