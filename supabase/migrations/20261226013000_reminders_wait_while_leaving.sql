-- "Reminders and recurring invoices pause now" is what a person reads when they ask us to delete their account. That was not
-- true for reminders they send themselves. Forward only, no record changes: cancelling the request resumes them.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function vayad_private.list_message_plans(p_actor uuid, p_session uuid, p_aal text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'estimate_id', m.draft_id, 'status', case when m.status = 'active' and vayad_private.leaving(p_actor) then 'paused' else m.status end, 'time_zone', m.time_zone,
      'number', e.draft_number, 'due_date', e.due_date, 'currency', e.currency,
      'balance', greatest(e.total - coalesce((select sum(p.amount) from vayad_private.recorded_payments p
        where p.draft_id = m.draft_id and p.owner_id = p_actor), 0), 0)::text,
      'archived', exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = p_actor),
      'client', c.found,
      'steps', (select jsonb_agg(jsonb_build_object('position', s.position, 'send_on', s.send_on, 'channel', s.channel, 'words', s.words,
        'status', s.status, 'settled_at', s.settled_at) order by s.position) from vayad_private.message_steps s where s.plan_id = m.id))
      order by m.status = 'finished', m.created_at desc, m.id), '[]'::jsonb)
    from vayad_private.message_plans m
    join vayad_private.client_estimates e on e.root_id = m.draft_id and e.owner_id = p_actor and e.latest
    -- The same match as the client page: the name wins over the email address.
    left join lateral (
      select jsonb_build_object('id', w.id, 'name', w.name, 'email', w.email, 'phone', w.phone, 'messenger', w.messenger,
        'instagram', w.instagram, 'telegram', w.telegram, 'channel', w.channel, 'opted_out', w.opted_out) as found
      from public.workspace_clients w
      where w.owner_id = p_actor and w.workspace_id is null and (vayad_private.client_key(w.name) = e.client_key
        or (e.client_email <> '' and lower(btrim(w.email)) = e.client_email))
      order by vayad_private.client_key(w.name) = e.client_key desc, w.id limit 1
    ) c on true
    where m.owner_id = p_actor and (m.finished_at is null or m.finished_at > clock_timestamp() - interval '90 days'));
end $$;

create or replace function vayad_private.start_message_plan(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_estimate uuid, p_zone text, p_steps jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  estimate vayad_private.client_estimates;
  known vayad_private.message_plans;
  today date;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  -- The same lock as saving, paying and deleting an estimate: what is checked here is current.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text, 670124));
  select e.* into estimate from vayad_private.client_estimates e
    where e.owner_id = p_actor and e.latest and e.root_id = (select o.root_id from vayad_private.client_estimates o where o.draft_id = p_estimate and o.owner_id = p_actor);
  if not found then
    return 'missing';
  end if;
  select m.* into known from vayad_private.message_plans m where m.id = p_id;
  if found then
    return case when known.owner_id = p_actor and known.draft_id = estimate.root_id then 'saved' else 'running' end;
  end if;
  if exists (select from vayad_private.message_plans m where m.owner_id = p_actor and m.draft_id = estimate.root_id and m.status <> 'finished') then
    return 'running';
  end if;
  if estimate.total <= coalesce((select sum(p.amount) from vayad_private.recorded_payments p where p.draft_id = estimate.root_id and p.owner_id = p_actor), 0)
      or exists (select from public.invoice_draft_archive a where a.draft_id = estimate.draft_id and a.owner_id = p_actor) then
    return 'settled';
  end if;
  if vayad_private.leaving(p_actor) then
    raise exception 'The account is being deleted' using errcode = '55000';
  end if;
  if (select count(*) from vayad_private.message_plans m where m.owner_id = p_actor and m.status <> 'finished') >= 200 then
    return 'full';
  end if;
  if not exists (select from pg_catalog.pg_timezone_names z where z.name = p_zone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  today := (clock_timestamp() at time zone p_zone)::date;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) not between 1 and 12 or exists (
      select from jsonb_to_recordset(p_steps) as s(send_on date) where s.send_on is null or s.send_on < today or s.send_on > today + 730) then
    raise exception 'Wrong reminder dates' using errcode = '22023';
  end if;
  insert into vayad_private.message_plans(id, owner_id, draft_id, time_zone) values (p_id, p_actor, estimate.root_id, p_zone);
  insert into vayad_private.message_steps(plan_id, position, send_on, channel, words)
    select p_id, row_number() over (order by s.send_on), s.send_on, s.channel, s.words
    from jsonb_to_recordset(p_steps) as s(send_on date, channel text, words text);
  return 'saved';
end $$;

create or replace function vayad_private.change_message_plan(p_actor uuid, p_session uuid, p_aal text, p_id uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if p_action = 'remove' then
    delete from vayad_private.message_plans where id = p_id and owner_id = p_actor;
    return true;
  elsif p_action not in ('pause', 'continue') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  if p_action = 'continue' and vayad_private.leaving(p_actor) then
    raise exception 'The account is being deleted' using errcode = '55000';
  end if;
  update vayad_private.message_plans set status = case p_action when 'pause' then 'paused' else 'active' end
    where id = p_id and owner_id = p_actor and status <> 'finished';
  return found;
end $$;
commit;
