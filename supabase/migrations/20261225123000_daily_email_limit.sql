-- A stolen account must not turn Vayad into a way to send spam. Every email is claimed here before it goes out,
-- so the claims of the last 24 hours are also the count. Emails from Vayad's own address share one good name with
-- the sign-in codes, so they have the lower limit and may only go to a small number of different people.
-- No live version calls the old function: sending has never been switched on.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter table vayad_private.personal_mailbox_sends
  add column recipient bytea check (octet_length(recipient) = 32),
  add column by_vayad boolean not null default false;

drop function vayad_private.claim_mailbox_send(uuid, uuid, text, bytea);

-- 'new': send it now. 'accepted' or 'unknown': the same email was claimed before. 'emails' or 'people': over the limit.
create function vayad_private.claim_mailbox_send(p_owner uuid, p_session uuid, p_aal text, p_digest bytea, p_recipient bytea, p_by_vayad boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  earlier boolean;
  emails integer;
  people integer;
  known boolean;
begin
  perform vayad_private.enter_mailboxes(p_owner, p_session, p_aal);
  if p_recipient is null or p_by_vayad is null then raise exception 'A recipient and a sender are needed' using errcode = '22023'; end if;
  delete from vayad_private.personal_mailbox_sends where claimed_at <= clock_timestamp() - interval '1 day';
  select s.accepted into earlier from vayad_private.personal_mailbox_sends s where s.owner_id = p_owner and s.send_digest = p_digest;
  if found then return case when earlier then 'accepted' else 'unknown' end; end if;

  select count(*), count(distinct s.recipient), coalesce(bool_or(s.recipient = p_recipient), false) into emails, people, known
    from vayad_private.personal_mailbox_sends s where s.owner_id = p_owner and s.by_vayad = p_by_vayad;
  if emails >= (case when p_by_vayad then 50 else 200 end) then return 'emails'; end if;
  if p_by_vayad and people >= 20 and not known then return 'people'; end if;

  insert into vayad_private.personal_mailbox_sends(owner_id, send_digest, recipient, by_vayad) values (p_owner, p_digest, p_recipient, p_by_vayad);
  return 'new';
end $$;

revoke all on function vayad_private.claim_mailbox_send(uuid, uuid, text, bytea, bytea, boolean) from public, anon, authenticated;
grant execute on function vayad_private.claim_mailbox_send(uuid, uuid, text, bytea, bytea, boolean) to vayad_mailbox_api;
commit;
