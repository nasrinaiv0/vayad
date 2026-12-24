-- A person's own mailboxes, for emailing a draft to a client from their own address. Forward only.
-- Credentials arrive sealed: the key stays with the API server and is never stored here.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

do $$ begin
  if exists (select from pg_catalog.pg_roles where rolname = 'vayad_mailbox_api') then
    if exists (select from pg_catalog.pg_roles r where r.rolname = 'vayad_mailbox_api'
      and (r.rolcanlogin or r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolreplication or r.rolbypassrls
        or exists (select from pg_catalog.pg_auth_members m where m.member = r.oid))) then
      raise exception 'Existing mailbox API role has unexpected privileges';
    end if;
  else
    create role vayad_mailbox_api nologin;
  end if;
end $$;
grant usage on schema vayad_private to vayad_mailbox_api;

create table vayad_private.personal_mailboxes (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gmail', 'outlook', 'yahoo', 'icloud', 'other')),
  address text not null check (length(address) between 3 and 254 and address = lower(address)
    and address ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  credential bytea not null check (octet_length(credential) between 32 and 20000),
  -- The provider refused this access. The person has to connect again.
  refused boolean not null default false,
  connected_at timestamptz not null default clock_timestamp(),
  constraint personal_mailbox_once unique (owner_id, address)
);
create table vayad_private.personal_mailbox_states (
  state_digest bytea primary key check (octet_length(state_digest) = 32),
  owner_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  provider text not null check (provider in ('gmail', 'outlook')),
  expires_at timestamptz not null
);
create index personal_mailbox_states_owner on vayad_private.personal_mailbox_states (owner_id);
create table vayad_private.personal_mailbox_attempts (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  tried_at timestamptz not null default clock_timestamp()
);
create index personal_mailbox_attempts_owner on vayad_private.personal_mailbox_attempts (owner_id, tried_at);
create table vayad_private.personal_mailbox_sends (
  owner_id uuid not null references auth.users(id) on delete cascade,
  send_digest bytea not null check (octet_length(send_digest) = 32),
  accepted boolean not null default false,
  claimed_at timestamptz not null default clock_timestamp(),
  primary key (owner_id, send_digest)
);
alter table vayad_private.personal_mailboxes enable row level security;
alter table vayad_private.personal_mailbox_states enable row level security;
alter table vayad_private.personal_mailbox_attempts enable row level security;
alter table vayad_private.personal_mailbox_sends enable row level security;
revoke all on vayad_private.personal_mailboxes, vayad_private.personal_mailbox_states,
  vayad_private.personal_mailbox_attempts, vayad_private.personal_mailbox_sends
  from public, anon, authenticated, vayad_mailbox_api;

-- Every function starts with the live session and MFA check, then holds one lock for the account.
create function vayad_private.enter_mailboxes(p_owner uuid, p_session uuid, p_aal text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_owner, p_session, p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 670125));
end $$;

create function vayad_private.begin_mailbox_oauth(p_owner uuid, p_session uuid, p_aal text, p_provider text, p_digest bytea)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailbox_states where owner_id = p_owner;
  insert into vayad_private.personal_mailbox_states(state_digest, owner_id, session_id, provider, expires_at)
    values (p_digest, p_owner, p_session, p_provider, clock_timestamp() + interval '10 minutes');
end $$;

create function vayad_private.complete_mailbox_oauth(p_owner uuid, p_session uuid, p_aal text, p_provider text, p_digest bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailbox_states s
    where s.state_digest = p_digest and s.owner_id = p_owner and s.session_id = p_session
      and s.provider = p_provider and s.expires_at > clock_timestamp();
  return found;
end $$;

-- Ten sign-in attempts an hour, so Vayad cannot be used to guess mailbox passwords.
create function vayad_private.begin_mailbox_check(p_owner uuid, p_session uuid, p_aal text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailbox_attempts where owner_id = p_owner and tried_at <= clock_timestamp() - interval '1 hour';
  if (select count(*) from vayad_private.personal_mailbox_attempts where owner_id = p_owner) >= 10 then return false; end if;
  insert into vayad_private.personal_mailbox_attempts(owner_id) values (p_owner);
  return true;
end $$;

create function vayad_private.mailbox_view(m vayad_private.personal_mailboxes)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'provider', m.provider, 'address', m.address, 'ready', not m.refused, 'connected_at', m.connected_at)
$$;

create function vayad_private.save_mailbox(p_owner uuid, p_session uuid, p_aal text, p_id uuid, p_provider text, p_address text, p_credential bytea)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved vayad_private.personal_mailboxes;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailboxes where owner_id = p_owner and address = lower(p_address);
  if (select count(*) from vayad_private.personal_mailboxes where owner_id = p_owner) >= 10 then
    raise exception 'Mailbox limit reached' using errcode = '54000';
  end if;
  insert into vayad_private.personal_mailboxes(id, owner_id, provider, address, credential)
    values (p_id, p_owner, p_provider, lower(p_address), p_credential) returning * into saved;
  return vayad_private.mailbox_view(saved);
end $$;

create function vayad_private.list_mailboxes(p_owner uuid, p_session uuid, p_aal text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_owner, p_session, p_aal);
  return coalesce((select jsonb_agg(vayad_private.mailbox_view(m) order by m.connected_at, m.id)
    from vayad_private.personal_mailboxes m where m.owner_id = p_owner), '[]'::jsonb);
end $$;

create function vayad_private.read_mailbox(p_owner uuid, p_session uuid, p_aal text, p_id uuid)
returns table(provider text, address text, credential bytea, refused boolean)
language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_owner, p_session, p_aal);
  return query select m.provider, m.address, m.credential, m.refused
    from vayad_private.personal_mailboxes m where m.id = p_id and m.owner_id = p_owner;
end $$;

create function vayad_private.refresh_mailbox(p_owner uuid, p_session uuid, p_aal text, p_id uuid, p_old bytea, p_new bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  update vayad_private.personal_mailboxes m set credential = p_new, refused = false
    where m.id = p_id and m.owner_id = p_owner and m.credential = p_old;
  return found;
end $$;

create function vayad_private.flag_mailbox(p_owner uuid, p_session uuid, p_aal text, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  update vayad_private.personal_mailboxes set refused = true where id = p_id and owner_id = p_owner;
end $$;

create function vayad_private.remove_mailbox(p_owner uuid, p_session uuid, p_aal text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailboxes where id = p_id and owner_id = p_owner;
  return found;
end $$;

-- Mail providers cannot recognize a repeated message, so one email is claimed here before it is sent.
create function vayad_private.claim_mailbox_send(p_owner uuid, p_session uuid, p_aal text, p_digest bytea)
returns text language plpgsql security definer set search_path = '' as $$
declare
  earlier boolean;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  delete from vayad_private.personal_mailbox_sends where claimed_at <= clock_timestamp() - interval '1 day';
  select s.accepted into earlier from vayad_private.personal_mailbox_sends s where s.owner_id = p_owner and s.send_digest = p_digest;
  if found then return case when earlier then 'accepted' else 'unknown' end; end if;
  insert into vayad_private.personal_mailbox_sends(owner_id, send_digest) values (p_owner, p_digest);
  return 'new';
end $$;

-- True: the provider took the message. False: it certainly was not sent. An unknown result is never settled.
create function vayad_private.finish_mailbox_send(p_owner uuid, p_session uuid, p_aal text, p_digest bytea, p_accepted boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  if p_accepted then
    update vayad_private.personal_mailbox_sends set accepted = true where owner_id = p_owner and send_digest = p_digest;
  elsif not p_accepted then
    delete from vayad_private.personal_mailbox_sends where owner_id = p_owner and send_digest = p_digest and not accepted;
  end if;
end $$;

do $$
declare
  fn regprocedure;
begin
  for fn in select p.oid::regprocedure from pg_catalog.pg_proc p
    where p.pronamespace = 'vayad_private'::regnamespace and p.proname in ('enter_mailboxes', 'begin_mailbox_oauth', 'complete_mailbox_oauth',
      'begin_mailbox_check', 'mailbox_view', 'save_mailbox', 'list_mailboxes', 'read_mailbox', 'refresh_mailbox', 'flag_mailbox',
      'remove_mailbox', 'claim_mailbox_send', 'finish_mailbox_send') loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    if fn::text !~ '(enter_mailboxes|mailbox_view)' then
      execute format('grant execute on function %s to vayad_mailbox_api', fn);
    end if;
  end loop;
end $$;
commit;
