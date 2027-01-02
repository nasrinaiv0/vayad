-- Forward only. Keep existing RPCs, runner grants and the status vocabulary of installed apps.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- A partial payment can be removed while a reminder is being prepared.
-- Use the same account lock as record_payment and the runner's final balance read.
create or replace function vayad_private.remove_payment(p_actor uuid, p_session uuid, p_aal text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  delete from vayad_private.recorded_payments where id = p_id and owner_id = p_actor;
  return found;
end $$;

alter table vayad_private.follow_ups
  add column leased_mailbox uuid,
  add column failed_attempts smallint not null default 0 check (failed_attempts between 0 and 3);

-- Preserve the previous step as evidence. An explicit Continue can only authorize a later step.
update vayad_private.follow_ups set status = 'paused', reason = 'unclear'
  where status = 'active' and problem = 'unknown';

-- An older runner could finish a plan after an uncertain final attempt.
-- Keep its original retention deadline and prevent a public date choice from restarting it.
create or replace function vayad_private.follow_up_choice_open(f vayad_private.follow_ups)
returns boolean language sql stable set search_path = '' as $$
  select (f.status <> 'ended' or (f.problem is distinct from 'unknown' and f.ended_at > clock_timestamp() - interval '30 days'))
    and exists (select from vayad_private.personal_mailboxes m where m.owner_id = f.owner_id and m.address = f.mailbox_address and m.reads_version is not null)
$$;

-- One budget for unfinished checks, pre-dispatch crashes and confirmed non-acceptance.
-- A provider outcome that may have accepted the email never comes through here.
create function vayad_private.retry_follow_up(p_id uuid, p_lease uuid, p_problem text)
returns void language sql set search_path = '' as $$
  update vayad_private.follow_ups f set lease = null, taken_at = null, leased_mailbox = null,
    failed_attempts = least(3, f.failed_attempts + 1), problem = p_problem,
    retry_at = clock_timestamp() + case when f.failed_attempts = 0 then interval '1 hour' else interval '2 hours' end,
    status = case when f.status = 'active' and f.failed_attempts >= 2 then 'paused' else f.status end,
    reason = case when f.status = 'active' and f.failed_attempts >= 2 then 'unclear' else f.reason end
    where f.id = p_id and f.lease = p_lease
$$;
revoke all on function vayad_private.retry_follow_up(uuid,uuid,text)
  from public, anon, authenticated, vayad_follow_up_runner, vayad_mailbox_api;

create or replace function vayad_private.finish_follow_up(p_id uuid, p_lease uuid, p_result text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f vayad_private.follow_ups;
  claimed_on date;
  retry boolean;
begin
  -- A refusal affecting several plans takes the same lock as a STOP before locking any row.
  if p_result = 'bad_recipient' then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(x.owner_id::text, 670125))
      from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease;
  end if;
  select x.* into f from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease for update;
  if not found then return; end if;
  if p_result is null or p_result not in ('sent', 'unknown', 'refused', 'bad_recipient', 'later', 'reconnect') then
    raise exception 'Unknown result' using errcode = '22023';
  end if;
  select send_on into claimed_on from vayad_private.follow_up_steps where follow_up_id = p_id and status = 'claimed';
  if not found then return; end if;
  if p_result = 'bad_recipient' then
    -- Only an explicit recipient failure, never a content or sender rejection.
    update vayad_private.follow_ups set status = 'paused', reason = 'refused'
      where owner_id = f.owner_id and lower(client_address) = lower(f.client_address) and status = 'active';
    p_result := 'refused';
  end if;
  -- A client can choose a new date while the provider answers. Never put the superseded step back.
  retry := p_result in ('later','reconnect') and (f.pay_on is null or f.pay_on <= claimed_on);
  update vayad_private.follow_up_steps set settled_at = case when not retry then clock_timestamp() end,
      status = case when retry then 'waiting' when p_result in ('later','reconnect') then 'skipped' else p_result end
    where follow_up_id = p_id and status = 'claimed';
  if retry and p_result = 'later' then
    perform vayad_private.retry_follow_up(p_id,p_lease,'send_failed');
    return;
  end if;
  if p_result = 'reconnect' then
    update vayad_private.personal_mailboxes m set refused = true
      where m.id = f.leased_mailbox and m.owner_id = f.owner_id and m.address = f.mailbox_address
        and m.reads_accepted_at <= f.taken_at;
  end if;
  update vayad_private.follow_ups set lease = null, taken_at = null, leased_mailbox = null, failed_attempts = 0,
      problem = case when p_result = 'unknown' then 'unknown' end, retry_at = clock_timestamp(),
      status = case when p_result in ('refused','unknown') and status = 'active' then 'paused' else status end,
      reason = case when status <> 'active' then reason when p_result = 'refused' then 'refused' when p_result = 'unknown' then 'unclear' end
    where id = p_id;
  if p_result = 'sent' then perform vayad_private.follow_up_next(p_id); end if;
end $$;

create or replace function vayad_private.take_follow_up(p_version text, p_providers text[])
returns table(id uuid, lease uuid, owner_id uuid, mailbox_id uuid, provider text, mailbox_address text, credential bytea,
  client_address text, business text, label text, amount text, subject text, message_id text, due_date date, wording jsonb,
  kind text, send_on date, read_from timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f vayad_private.follow_ups;
  step vayad_private.follow_up_steps;
  box vayad_private.personal_mailboxes;
  stale record;
begin
  -- Only a lease lost before the irreversible claim is safe to retry.
  for stale in select x.id,x.lease from vayad_private.follow_ups x
      where x.lease is not null and x.taken_at < clock_timestamp() - interval '3 minutes' for update skip locked loop
    if exists (select from vayad_private.follow_up_steps where follow_up_id = stale.id and status = 'claimed') then
      perform vayad_private.finish_follow_up(stale.id,stale.lease,'unknown');
    else
      perform vayad_private.retry_follow_up(stale.id,stale.lease,'check_failed');
    end if;
  end loop;
  delete from vayad_private.follow_ups where ended_at < clock_timestamp() - interval '90 days';

  select x.* into f from vayad_private.follow_ups x
    where x.status = 'active' and x.lease is null and x.retry_at <= clock_timestamp()
      and vayad_private.follow_up_allowed(x, p_version, p_providers)
    order by x.retry_at, x.id limit 1 for update skip locked;
  if not found then return; end if;
  select m.* into box from vayad_private.personal_mailboxes m where m.owner_id = f.owner_id and m.address = f.mailbox_address
    and not m.refused and m.reads_version = p_version and m.provider = any(p_providers) for share;
  if not found then return; end if;
  select s.* into step from vayad_private.follow_up_steps s where s.follow_up_id = f.id and s.status = 'waiting'
    and s.send_on <= (clock_timestamp() at time zone f.time_zone)::date order by s.send_on desc limit 1;
  if not found then return; end if;
  update vayad_private.follow_up_steps set status = 'skipped', settled_at = clock_timestamp()
    where follow_up_id = f.id and status = 'waiting' and send_on < step.send_on;
  -- Continue clears problem. A new lease after review starts a new retry budget.
  update vayad_private.follow_ups set lease = gen_random_uuid(), taken_at = clock_timestamp(), leased_mailbox = box.id,
      failed_attempts = case when problem is null then 0 else failed_attempts end
    where id = f.id returning * into f;
  return query select f.id, f.lease, f.owner_id, box.id, box.provider, box.address, box.credential, f.client_address, f.business, f.label,
      f.amount, f.subject, f.message_id, f.due_date, f.wording, step.kind, step.send_on, f.read_from;
end $$;

create or replace function vayad_private.renew_follow_up_mailbox(p_id uuid, p_lease uuid, p_old bytea, p_new bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update vayad_private.personal_mailboxes m set credential = p_new from vayad_private.follow_ups f
    where f.id = p_id and f.lease = p_lease and f.status = 'active' and f.taken_at >= clock_timestamp() - interval '3 minutes'
      and m.id = f.leased_mailbox and m.owner_id = f.owner_id and m.address = f.mailbox_address and m.credential = p_old
      and not m.refused and m.reads_accepted_at <= f.taken_at;
  return found;
end $$;

create or replace function vayad_private.decide_follow_up(p_id uuid, p_lease uuid, p_send_on date, p_outcome text,
    p_version text, p_providers text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  f vayad_private.follow_ups;
  today date;
begin
  select x.* into f from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease;
  if not found then return false; end if;
  -- Serialize with mailbox replacement, pause-all and other reminders to this client.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(f.owner_id::text, 670125));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(f.owner_id::text || lower(f.client_address), 670126));
  select x.* into f from vayad_private.follow_ups x where x.id = p_id and x.lease = p_lease for update;
  if not found or exists (select from vayad_private.follow_up_steps s where s.follow_up_id = p_id and s.status = 'claimed') then
    return false;
  end if;
  today := (clock_timestamp() at time zone f.time_zone)::date;
  if f.taken_at < clock_timestamp() - interval '3 minutes' or p_outcome = 'check_failed' then
    perform vayad_private.retry_follow_up(p_id,p_lease,'check_failed');
    return false;
  end if;
  if p_outcome in ('send','more_time') then
    if f.read_from > f.taken_at or not vayad_private.follow_up_allowed(f, p_version, p_providers)
       or not exists (select from vayad_private.personal_mailboxes m where m.id = f.leased_mailbox and m.owner_id = f.owner_id
         and m.address = f.mailbox_address and m.reads_accepted_at <= f.taken_at)
       or p_send_on is distinct from (select max(s.send_on) from vayad_private.follow_up_steps s
         where s.follow_up_id = p_id and s.status = 'waiting' and s.send_on <= today) then
      update vayad_private.follow_ups set lease = null, taken_at = null, leased_mailbox = null where id = p_id;
      return false;
    end if;
  end if;
  if p_outcome = 'send' then
    update vayad_private.follow_up_steps set status = 'claimed', settled_at = clock_timestamp()
      where follow_up_id = p_id and send_on = p_send_on and status = 'waiting';
    if not found then return false; end if;
    update vayad_private.follow_ups set checked_at = taken_at, read_from = greatest(read_from, taken_at - interval '2 minutes'), problem = null
      where id = p_id;
    return true;
  elsif p_outcome = 'refused' then
    update vayad_private.personal_mailboxes set refused = true
      where id = f.leased_mailbox and owner_id = f.owner_id and address = f.mailbox_address
        and reads_accepted_at <= f.taken_at;
  elsif p_outcome = 'more_time' then
    delete from vayad_private.follow_up_steps where follow_up_id = p_id and status = 'waiting';
    insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (p_id, today + 7, 'weekly') on conflict do nothing;
    update vayad_private.follow_ups set checked_at = taken_at, read_from = taken_at, more_time_at = taken_at, problem = null where id = p_id;
  elsif p_outcome in ('paid', 'question', 'stop', 'unclear') then
    update vayad_private.follow_ups set checked_at = taken_at, read_from = taken_at, problem = null,
      status = 'paused', reason = coalesce(reason, p_outcome) where id = p_id;
    if p_outcome = 'stop' then
      update vayad_private.follow_ups set status = 'paused', reason = 'stop'
        where owner_id = f.owner_id and lower(client_address) = lower(f.client_address) and status <> 'ended';
    end if;
  else
    raise exception 'Unknown outcome' using errcode = '22023';
  end if;
  update vayad_private.follow_ups set lease = null, taken_at = null, leased_mailbox = null, failed_attempts = 0 where id = p_id;
  return false;
end $$;
commit;
