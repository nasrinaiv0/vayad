-- Owner decision, 23 December 2026: each account can make 10 pictures with AI image generation in a
-- calendar month (UTC). A picture is counted when it is requested and given back if none was made.
-- Other AI requests keep only the provider's own limits.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create table vayad_private.background_uses (
  attempt_id uuid primary key,
  subject_digest bytea not null check (octet_length(subject_digest) = 32),
  used_at timestamptz not null
);
create index background_uses_subject_idx on vayad_private.background_uses (subject_digest, used_at);
alter table vayad_private.background_uses enable row level security;
revoke all on vayad_private.background_uses from public, anon, authenticated, vayad_design_api;

create function vayad_private.backgrounds_left(p_digest bytea) returns integer
language sql volatile security definer set search_path = '' as $$
  select greatest(0, 10 - count(*)::integer) from vayad_private.background_uses u
    where u.subject_digest = p_digest and u.used_at >= date_trunc('month', clock_timestamp(), 'UTC')
$$;

create or replace function vayad_private.reserve_design_generation(p_subject uuid, p_feature text)
returns table (status text, attempt_id uuid)
language plpgsql security definer set search_path = '' as $$
declare digest bytea := sha256(uuid_send(p_subject));
begin
  if (select case p_feature when 'designs' then s.designs when 'help' then s.help when 'backgrounds' then s.backgrounds end
      from vayad_private.ai_switches s where s.singleton) is not true then
    return query select 'disabled'::text, null::uuid;
    return;
  end if;
  if p_feature = 'backgrounds' and p_subject is not null then
    -- One account's requests take turns, so two at once cannot share the last picture.
    perform pg_advisory_xact_lock(hashtextextended('vayad.background_uses:' || p_subject::text, 0));
    delete from vayad_private.background_uses u where u.used_at < date_trunc('month', clock_timestamp(), 'UTC');
    if vayad_private.backgrounds_left(digest) = 0 then
      return query select 'monthly_limit'::text, null::uuid;
      return;
    end if;
  end if;
  select r.status, r.attempt_id into status, attempt_id from vayad_private.reserve_design_generation(p_subject) r;
  if p_feature = 'backgrounds' and attempt_id is not null then
    insert into vayad_private.background_uses values (attempt_id, digest, clock_timestamp());
  end if;
  return next;
end $$;

-- Reports what is left. An attempt that made no picture is given back; an unreported one stays counted.
create function vayad_private.settle_background(p_attempt uuid, p_made boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare digest bytea;
begin
  select u.subject_digest into digest from vayad_private.background_uses u where u.attempt_id = p_attempt;
  if digest is null then return null; end if;
  if p_made is false then
    delete from vayad_private.background_uses u where u.attempt_id = p_attempt;
  end if;
  return vayad_private.backgrounds_left(digest);
end $$;

revoke all on function vayad_private.backgrounds_left(bytea), vayad_private.settle_background(uuid,boolean)
  from public, anon, authenticated, vayad_design_api;
grant execute on function vayad_private.settle_background(uuid,boolean) to vayad_design_api;

commit;
