-- What people report about an answer from AI, for the owner of Vayad to read (Google Play asks for this).
-- A report holds the answer, the reason and an optional note. The owner sees no name with it. It goes with the
-- account, and after 180 days.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table vayad_private.ai_reports (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  reported_at timestamptz not null default clock_timestamp(),
  feature text not null check (feature in ('chat', 'terms', 'design', 'background')),
  reason text not null check (reason in ('offensive', 'unsafe', 'wrong', 'other')),
  note text not null default '' check (length(note) <= 300),
  answer text not null check (length(answer) between 1 and 4000)
);
create index ai_reports_owner on vayad_private.ai_reports (owner_id, reported_at);
create index ai_reports_age on vayad_private.ai_reports (reported_at);
alter table vayad_private.ai_reports enable row level security;
revoke all on vayad_private.ai_reports from public, anon, authenticated, vayad_design_api;

-- The service has checked who is asking. The same answer twice in a day is one report, and 20 a day is plenty.
create function vayad_private.report_ai_answer(p_subject uuid, p_feature text, p_reason text, p_note text, p_answer text)
returns text language plpgsql security definer set search_path = '' as $$
declare a_day_ago constant timestamptz := clock_timestamp() - interval '24 hours';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ai report ' || p_subject, 0));
  if exists (select from vayad_private.ai_reports r where r.owner_id = p_subject and r.reported_at > a_day_ago and r.answer = p_answer) then
    return 'saved';
  end if;
  if (select count(*) from vayad_private.ai_reports r where r.owner_id = p_subject and r.reported_at > a_day_ago) >= 20 then
    return 'limit';
  end if;
  insert into vayad_private.ai_reports (owner_id, feature, reason, note, answer) values (p_subject, p_feature, p_reason, p_note, p_answer);
  return 'saved';
end $$;

-- Every AI request, from anyone, also clears the reports whose time is over. No extra scheduled job is needed.
create function vayad_private.forget_old_ai_reports() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vayad_private.ai_reports r where r.reported_at < clock_timestamp() - interval '180 days';
  return null;
end $$;
create trigger forget_old_ai_reports after insert on vayad_private.design_generation_attempts
  for each statement execute function vayad_private.forget_old_ai_reports();
create trigger forget_old_ai_reports after insert on vayad_private.ai_reports
  for each statement execute function vayad_private.forget_old_ai_reports();

create function vayad_private.console_ai_reports() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform vayad_private.require_console();
  return coalesce((select jsonb_agg(to_jsonb(l) order by l.id desc) from (
    select r.id, r.reported_at as at, r.feature, r.reason, r.note, r.answer from vayad_private.ai_reports r
    where r.reported_at >= statement_timestamp() - interval '180 days' order by r.id desc limit 50) l), '[]'::jsonb);
end $$;
create function public.console_ai_reports() returns jsonb
language sql stable security invoker set search_path = '' as $$ select vayad_private.console_ai_reports() $$;

revoke all on function vayad_private.report_ai_answer(uuid,text,text,text,text), vayad_private.forget_old_ai_reports(),
  vayad_private.console_ai_reports(), public.console_ai_reports() from public, anon, authenticated, vayad_design_api;
grant execute on function vayad_private.report_ai_answer(uuid,text,text,text,text) to vayad_design_api;
grant execute on function vayad_private.console_ai_reports(), public.console_ai_reports() to authenticated;

commit;
