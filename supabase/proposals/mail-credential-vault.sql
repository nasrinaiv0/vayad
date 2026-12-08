-- ISOLATED PROPOSAL. Requires mail-oauth-state.sql and operator-managed encryption keys.
begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_mail_delivery') then
    create role vayad_mail_delivery nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_mail_delivery;

create table vayad_private.mail_credentials (
  workspace_id uuid not null,
  connection_id uuid not null,
  envelope bytea not null check (octet_length(envelope) between 32 and 20000),
  access_expires_at timestamptz not null,
  refresh_claim uuid,
  primary key (workspace_id, connection_id),
  foreign key (workspace_id, connection_id) references public.email_connections(workspace_id, id)
    on delete cascade
);
alter table vayad_private.mail_credentials enable row level security;
revoke all on vayad_private.mail_credentials
  from public, anon, authenticated, vayad_mail_oauth, vayad_mail_delivery, vayad_worker;

create policy require_active_mail_connection_session on public.email_connections
  as restrictive for all to authenticated
  using ((select vayad_private.active_workspace_session()))
  with check ((select vayad_private.active_workspace_session()));

-- Serialize with revocation and bind the credential to the approved sender and provider.
create function vayad_private.require_mail_connection(
  p_workspace uuid, p_connection uuid, p_provider text, p_sender text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.email_connections c
   where (c.workspace_id,c.id,c.provider,c.sender) =
         (p_workspace,p_connection,p_provider,p_sender)
     and c.status = 'connected' and c.provider in ('gmail','outlook')
     and c.token_ref in ('', 'vault://mail/' || p_connection::text)
   for update;
  if not found then raise exception 'Mail credentials unavailable' using errcode = '42501'; end if;
end $$;
revoke all on function vayad_private.require_mail_connection(uuid,uuid,text,text)
  from public, anon, authenticated, vayad_mail_oauth, vayad_mail_delivery, vayad_worker;

create function vayad_private.install_mail_credential(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text,
  p_connection uuid, p_provider text, p_sender text, p_envelope bytea, p_expiry timestamptz
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_mail_manager(p_workspace,p_actor,p_session,p_aal);
  perform vayad_private.require_mail_connection(p_workspace,p_connection,p_provider,p_sender);
  if p_expiry is null or p_expiry <= clock_timestamp() or p_expiry > clock_timestamp()+interval '1 day' then
    raise exception 'Mail credentials unavailable' using errcode = '22023';
  end if;
  insert into vayad_private.mail_credentials (workspace_id,connection_id,envelope,access_expires_at)
    values (p_workspace,p_connection,p_envelope,p_expiry) on conflict do nothing;
  if not found then return false; end if;
  update public.email_connections set token_ref = 'vault://mail/' || p_connection::text
    where (workspace_id,id) = (p_workspace,p_connection);
  return true;
end $$;

create function vayad_private.read_mail_credential(
  p_workspace uuid, p_connection uuid, p_provider text, p_sender text
) returns bytea language sql security definer set search_path = '' as $$
  select m.envelope from vayad_private.mail_credentials m
   join public.email_connections c on (c.workspace_id,c.id) = (m.workspace_id,m.connection_id)
   where (c.workspace_id,c.id,c.provider,c.sender) =
         (p_workspace,p_connection,p_provider,p_sender)
     and c.status = 'connected' and c.token_ref = 'vault://mail/' || p_connection::text
     and m.access_expires_at > statement_timestamp()
$$;

create function vayad_private.claim_mail_refresh(
  p_workspace uuid, p_connection uuid, p_provider text, p_sender text, p_claim uuid
) returns bytea language plpgsql security definer set search_path = '' as $$
declare previous bytea;
begin
  perform vayad_private.require_mail_connection(p_workspace,p_connection,p_provider,p_sender);
  if p_claim is null then return null; end if;
  -- After an ambiguous exchange or a crash, only reconnect may clear the claim.
  update vayad_private.mail_credentials set refresh_claim = p_claim
   where (workspace_id,connection_id) = (p_workspace,p_connection) and refresh_claim is null
     and access_expires_at <= clock_timestamp()+interval '5 minutes'
   returning envelope into previous;
  return previous;
end $$;

create function vayad_private.finish_mail_refresh(
  p_workspace uuid, p_connection uuid, p_provider text, p_sender text, p_claim uuid,
  p_envelope bytea, p_expiry timestamptz
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_mail_connection(p_workspace,p_connection,p_provider,p_sender);
  if p_expiry is null or p_expiry <= clock_timestamp() or p_expiry > clock_timestamp()+interval '1 day' then
    raise exception 'Mail credentials unavailable' using errcode = '22023';
  end if;
  update vayad_private.mail_credentials
    set envelope = p_envelope, access_expires_at = p_expiry, refresh_claim = null
    where (workspace_id,connection_id,refresh_claim) = (p_workspace,p_connection,p_claim);
  return found;
end $$;

create function vayad_private.discard_mail_credential() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vayad_private.mail_credentials where (workspace_id,connection_id) = (old.workspace_id,old.id);
  return null;
end $$;
create trigger discard_revoked_mail_credential after update of status on public.email_connections
  for each row when (old.status is distinct from new.status and new.status = 'revoked')
  execute function vayad_private.discard_mail_credential();

revoke all on function vayad_private.install_mail_credential(uuid,uuid,uuid,text,uuid,text,text,bytea,timestamptz),
  vayad_private.read_mail_credential(uuid,uuid,text,text),
  vayad_private.claim_mail_refresh(uuid,uuid,text,text,uuid),
  vayad_private.finish_mail_refresh(uuid,uuid,text,text,uuid,bytea,timestamptz),
  vayad_private.discard_mail_credential() from public, anon, authenticated, vayad_worker;
grant execute on function
  vayad_private.install_mail_credential(uuid,uuid,uuid,text,uuid,text,text,bytea,timestamptz) to vayad_mail_oauth;
grant execute on function vayad_private.read_mail_credential(uuid,uuid,text,text),
  vayad_private.claim_mail_refresh(uuid,uuid,text,text,uuid),
  vayad_private.finish_mail_refresh(uuid,uuid,text,text,uuid,bytea,timestamptz) to vayad_mail_delivery;

commit;
