begin;

-- Only this private boolean reads Supabase Auth's session and user tables. Its input is
-- the current access token verified by the Data API. It exposes no profile or session data.
create function vayad_private.active_workspace_session() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.jwt() ->> 'role') = 'authenticated'
    and (select auth.jwt() -> 'is_anonymous') = 'false'::jsonb
    and (select auth.jwt() ->> 'aal') in ('aal1', 'aal2')
    and exists (
      select from auth.sessions s join auth.users u on u.id = s.user_id
      where s.user_id = (select auth.uid())
        and s.id = (select case
          when auth.jwt() ->> 'session_id' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
          then (auth.jwt() ->> 'session_id')::uuid
        end)
        and (s.not_after is null or s.not_after > statement_timestamp())
        and (u.banned_until is null or u.banned_until <= statement_timestamp())
        and u.deleted_at is null
        and not u.is_anonymous
        and ((select auth.jwt() ->> 'aal') = 'aal1' or s.aal::text = 'aal2')
    )
    and (select vayad_private.account_assurance_ok())
$$;
revoke all on function vayad_private.active_workspace_session() from public, anon, authenticated;
grant execute on function vayad_private.active_workspace_session() to authenticated;

-- A personal scope is always the caller's own account. For a business scope, both
-- the existing workspace-membership RLS and this caller-specific row lookup apply.
create function public.verify_workspace_identity(requested_workspace text) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when (select vayad_private.active_workspace_session()) then case
      when requested_workspace = 'personal' then 'owner'
      when requested_workspace ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then (
        select m.role from public.workspace_members m
        where m.user_id = (select auth.uid()) and m.workspace_id = requested_workspace::uuid
      )
    end
  end
$$;
revoke all on function public.verify_workspace_identity(text) from public, anon, authenticated;
grant execute on function public.verify_workspace_identity(text) to authenticated;

commit;
