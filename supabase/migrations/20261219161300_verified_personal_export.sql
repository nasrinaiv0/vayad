-- The CX13 extension of 007 reads through RLS, so after subscription enforcement a lapsed account
-- can receive an empty export even when its personal records still exist.
-- Keep the bounded, owner-filtered projection and the same v1 public RPC.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Refuse to elevate an unknown implementation. The pinned CX13 body checks
-- active_workspace_session, filters by auth.uid(), excludes organization
-- contacts and caps both row counts and bytes. No caller-supplied owner.
do $$ begin
  if not exists (
    select from pg_catalog.pg_proc p
    where p.oid = 'public.export_personal_records()'::regprocedure
      and not p.prosecdef and p.proowner = current_user::regrole
      and p.prolang = (select oid from pg_catalog.pg_language where lanname='plpgsql')
      and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') =
        'c178aed66a8f44232cd0441324c5f7ab4092bb8a920ba9dcf95b7030b3003543'
  ) then
    raise exception 'Expected the reviewed CX13 personal export before changing privileges';
  end if;
  -- A schema move preserves the original OID and every direct EXECUTE grant.
  -- Never elevate an unexpected grantee, even if it currently lacks schema usage.
  if exists (
    select from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    where p.oid = 'public.export_personal_records()'::regprocedure
      and a.grantee <> p.proowner and (a.grantee <> 'authenticated'::regrole or a.is_grantable)
  ) then
    raise exception 'Unexpected personal export grant';
  end if;
end $$;

alter function public.export_personal_records() set schema vayad_private;
alter function vayad_private.export_personal_records() rename to export_verified_personal_records;
alter function vayad_private.export_verified_personal_records() reset all;
alter function vayad_private.export_verified_personal_records() set search_path = '';
alter function vayad_private.export_verified_personal_records() security definer;
revoke all on function vayad_private.export_verified_personal_records() from public, anon, authenticated;
grant execute on function vayad_private.export_verified_personal_records() to authenticated;

create function public.export_personal_records() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select vayad_private.export_verified_personal_records()
$$;
revoke all on function public.export_personal_records() from public, anon, authenticated;
grant execute on function public.export_personal_records() to authenticated;
-- Recheck the retained OID and new wrapper, including schema default grants.
do $$ begin
  if exists (
    select from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
    where p.oid in ('public.export_personal_records()'::regprocedure,
                    'vayad_private.export_verified_personal_records()'::regprocedure)
      and a.grantee <> p.proowner and (a.grantee <> 'authenticated'::regrole or a.is_grantable)
  ) then
    raise exception 'Unexpected personal export grant';
  end if;
end $$;
commit;
