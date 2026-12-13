-- ISOLATED PROPOSAL. Requires mail-oauth-state.sql and mail-credential-vault.sql.
-- Lets the mail OAuth API record which mailbox a workspace manager connected, list the
-- workspace's mailboxes and disconnect one. Every function re-checks the verified session and
-- the manager role; nothing is granted to authenticated clients.
begin;

-- One live row per workspace mailbox. Revoked rows stay as history; a later reconnect makes a new row.
create unique index if not exists email_connections_live_mailbox
  on public.email_connections (workspace_id, provider, lower(sender))
  where status <> 'revoked' and provider in ('gmail', 'outlook');

create function vayad_private.mail_connection_json(c public.email_connections)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'provider', c.provider, 'sender', c.sender, 'status', c.status,
    'ready', c.status = 'connected' and c.token_ref <> '', 'connected_at', c.created_at)
$$;
revoke all on function vayad_private.mail_connection_json(public.email_connections)
  from public, anon, authenticated, vayad_worker;

-- Returns the connection to install credentials for. Reconnecting the same mailbox reuses its live
-- row (so saved workflows keep their reference) and drops the old credential first.
create function vayad_private.prepare_mail_connection(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_provider text, p_sender text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  found_id uuid;
begin
  perform vayad_private.require_mail_manager(p_workspace, p_actor, p_session, p_aal);
  if p_provider not in ('gmail', 'outlook') or p_sender is null or length(p_sender) > 254
     or p_sender !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Mail connection unavailable' using errcode = '22023';
  end if;
  select c.id into found_id from public.email_connections c
   where (c.workspace_id, c.provider) = (p_workspace, p_provider) and lower(c.sender) = lower(p_sender)
     and c.status <> 'revoked'
   for update;
  if found_id is null then
    insert into public.email_connections (workspace_id, provider, sender, status, scopes)
      values (p_workspace, p_provider, lower(p_sender), 'connected',
              case p_provider when 'gmail' then array['https://www.googleapis.com/auth/gmail.send']
                              else array['https://graph.microsoft.com/Mail.Send'] end)
      on conflict do nothing
      returning id into found_id;
    if found_id is null then
      raise exception 'Mail connection changed' using errcode = '40001';
    end if;
    return found_id;
  end if;
  delete from vayad_private.mail_credentials where (workspace_id, connection_id) = (p_workspace, found_id);
  update public.email_connections set status = 'connected', token_ref = ''
   where (workspace_id, id) = (p_workspace, found_id);
  return found_id;
end $$;

create function vayad_private.list_mail_connections(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_mail_manager(p_workspace, p_actor, p_session, p_aal);
  return coalesce((select jsonb_agg(vayad_private.mail_connection_json(c) order by c.created_at, c.id)
    from public.email_connections c
    where c.workspace_id = p_workspace and c.provider in ('gmail', 'outlook') and c.status <> 'revoked'), '[]'::jsonb);
end $$;

-- Revoking fires discard_revoked_mail_credential, which deletes the stored tokens.
create function vayad_private.revoke_mail_connection(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_connection uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  row_ public.email_connections;
begin
  perform vayad_private.require_mail_manager(p_workspace, p_actor, p_session, p_aal);
  update public.email_connections set status = 'revoked'
   where (workspace_id, id) = (p_workspace, p_connection) and provider in ('gmail', 'outlook')
   returning * into row_;
  if not found then
    raise exception 'Mail connection unavailable' using errcode = 'P0002';
  end if;
  return vayad_private.mail_connection_json(row_);
end $$;

create function vayad_private.read_mail_connection(
  p_workspace uuid, p_actor uuid, p_session uuid, p_aal text, p_connection uuid
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  row_ public.email_connections;
begin
  perform vayad_private.require_mail_manager(p_workspace, p_actor, p_session, p_aal);
  select * into row_ from public.email_connections c where (c.workspace_id, c.id) = (p_workspace, p_connection);
  if not found then
    raise exception 'Mail connection unavailable' using errcode = 'P0002';
  end if;
  return vayad_private.mail_connection_json(row_);
end $$;

revoke all on function
  vayad_private.prepare_mail_connection(uuid, uuid, uuid, text, text, text),
  vayad_private.list_mail_connections(uuid, uuid, uuid, text),
  vayad_private.revoke_mail_connection(uuid, uuid, uuid, text, uuid),
  vayad_private.read_mail_connection(uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated, vayad_worker, vayad_mail_delivery;
grant execute on function
  vayad_private.prepare_mail_connection(uuid, uuid, uuid, text, text, text),
  vayad_private.list_mail_connections(uuid, uuid, uuid, text),
  vayad_private.revoke_mail_connection(uuid, uuid, uuid, text, uuid),
  vayad_private.read_mail_connection(uuid, uuid, uuid, text, uuid)
  to vayad_mail_oauth;

commit;
