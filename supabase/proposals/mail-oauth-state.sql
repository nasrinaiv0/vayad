-- ISOLATED PROPOSAL. Requires verified identity and complete draft session assurance.
begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_mail_oauth') then
    create role vayad_mail_oauth nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_mail_oauth;

create table vayad_private.mail_oauth_pending (
  workspace_id uuid not null,
  actor_id uuid not null,
  session_id uuid not null references auth.sessions(id) on delete cascade,
  provider text not null check (provider in ('gmail', 'outlook')),
  state_digest bytea not null unique check (octet_length(state_digest) = 32),
  expires_at timestamptz not null,
  primary key (workspace_id, actor_id, session_id, provider),
  foreign key (workspace_id, actor_id) references public.workspace_members(workspace_id,user_id) on delete cascade
);
create index mail_oauth_pending_expiry on vayad_private.mail_oauth_pending(expires_at);
create index mail_oauth_pending_session on vayad_private.mail_oauth_pending(session_id);
alter table vayad_private.mail_oauth_pending enable row level security;
revoke all on vayad_private.mail_oauth_pending from public, anon, authenticated, vayad_mail_oauth;

create function vayad_private.require_mail_manager(p_workspace uuid,p_actor uuid,p_session uuid,p_aal text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor,p_session,p_aal);
  perform 1 from public.workspace_members
    where (workspace_id,user_id) = (p_workspace,p_actor) and role in ('owner','admin') for share;
  if not found then raise exception 'Mail authorization unavailable' using errcode = '42501'; end if;
end $$;
revoke all on function vayad_private.require_mail_manager(uuid,uuid,uuid,text)
  from public, anon, authenticated, vayad_mail_oauth;

create function vayad_private.begin_mail_oauth(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_provider text,p_digest bytea
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_mail_manager(p_workspace,p_actor,p_session,p_aal);
  delete from vayad_private.mail_oauth_pending where expires_at <= statement_timestamp();
  insert into vayad_private.mail_oauth_pending
    (workspace_id,actor_id,session_id,provider,state_digest,expires_at)
    values (p_workspace,p_actor,p_session,p_provider,p_digest,statement_timestamp()+interval '10 minutes')
    on conflict (workspace_id,actor_id,session_id,provider)
    do update set state_digest = excluded.state_digest, expires_at = excluded.expires_at;
  return true;
end $$;

create function vayad_private.complete_mail_oauth(
  p_workspace uuid,p_actor uuid,p_session uuid,p_aal text,p_provider text,p_digest bytea
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_mail_manager(p_workspace,p_actor,p_session,p_aal);
  delete from vayad_private.mail_oauth_pending
    where (workspace_id,actor_id,session_id,provider,state_digest) =
          (p_workspace,p_actor,p_session,p_provider,p_digest)
      and expires_at > clock_timestamp();
  return found;
end $$;

revoke all on function vayad_private.begin_mail_oauth(uuid,uuid,uuid,text,text,bytea),
  vayad_private.complete_mail_oauth(uuid,uuid,uuid,text,text,bytea) from public, anon, authenticated;
grant execute on function vayad_private.begin_mail_oauth(uuid,uuid,uuid,text,text,bytea),
  vayad_private.complete_mail_oauth(uuid,uuid,uuid,text,text,bytea) to vayad_mail_oauth;
commit;
