-- Keeps one encrypted Apple token per open account deletion request, only until Apple is
-- disconnected or the request ends. Nothing is collected at ordinary sign-in. The table stays
-- empty until the server has the owner's Apple key and the key that seals these tokens.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table vayad_private.apple_deletion_grants (
  request_id uuid primary key references public.privacy_requests(id) on delete cascade,
  envelope bytea not null check (octet_length(envelope) between 32 and 4096),
  created_at timestamptz not null default statement_timestamp()
);
alter table vayad_private.apple_deletion_grants enable row level security;
revoke all on vayad_private.apple_deletion_grants
  from public, anon, authenticated, vayad_draft_api, vayad_privacy_reviewer;

-- The API passes the subject Apple returned. It must be this account's own Apple identity.
create function vayad_private.store_apple_deletion_grant(
  p_actor uuid, p_session uuid, p_aal text, p_request uuid, p_subject text, p_envelope bytea
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  -- The row lock orders this with a cancellation, which erases the grant.
  perform 1 from public.privacy_requests r
   where r.id = p_request and r.requester_id = p_actor and r.kind = 'account_deletion'
     and r.status in ('received', 'in_review')
   for update;
  if not found or not exists (
    select from auth.identities i
    where i.user_id = p_actor and i.provider = 'apple' and i.provider_id = p_subject
  ) then
    return false;
  end if;
  insert into vayad_private.apple_deletion_grants(request_id, envelope) values (p_request, p_envelope)
    on conflict (request_id) do update set envelope = excluded.envelope, created_at = statement_timestamp();
  return true;
end $$;

create function vayad_private.read_apple_deletion_grant(p_request uuid)
returns bytea language sql stable security definer set search_path = '' as $$
  select g.envelope from vayad_private.apple_deletion_grants g
    join public.privacy_requests r on r.id = g.request_id
   where g.request_id = p_request and r.status = 'in_review'
$$;

create function vayad_private.forget_apple_deletion_grant(p_request uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from vayad_private.apple_deletion_grants where request_id = p_request;
  return found;
end $$;

create function vayad_private.settle_apple_deletion_grant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' then
    if exists (select from vayad_private.apple_deletion_grants where request_id = new.id) then
      raise exception 'Disconnect Apple before completing account deletion' using errcode = '23514';
    end if;
  else
    delete from vayad_private.apple_deletion_grants where request_id = new.id;
  end if;
  return null;
end $$;
create trigger settle_apple_deletion_grant after update of status on public.privacy_requests
  for each row when (old.status is distinct from new.status and new.status in ('completed', 'closed', 'cancelled'))
  execute function vayad_private.settle_apple_deletion_grant();

revoke all on function
  vayad_private.store_apple_deletion_grant(uuid, uuid, text, uuid, text, bytea),
  vayad_private.read_apple_deletion_grant(uuid),
  vayad_private.forget_apple_deletion_grant(uuid),
  vayad_private.settle_apple_deletion_grant()
  from public, anon, authenticated, vayad_draft_api, vayad_privacy_reviewer;
grant execute on function vayad_private.store_apple_deletion_grant(uuid, uuid, text, uuid, text, bytea)
  to vayad_draft_api;
grant usage on schema vayad_private to vayad_privacy_reviewer;
grant execute on function vayad_private.read_apple_deletion_grant(uuid),
  vayad_private.forget_apple_deletion_grant(uuid) to vayad_privacy_reviewer;

commit;
