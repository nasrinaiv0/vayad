begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_privacy_reviewer') then
    create role vayad_privacy_reviewer nologin;
  end if;
end $$;

-- An operator can enable intake after approving the contact and request handling process.
create table vayad_private.privacy_intake (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
revoke all on vayad_private.privacy_intake from public, anon, authenticated;
insert into vayad_private.privacy_intake default values;

create function vayad_private.privacy_intake_available() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from vayad_private.privacy_intake where singleton), false)
$$;
revoke all on function vayad_private.privacy_intake_available() from public, anon, authenticated;
grant execute on function vayad_private.privacy_intake_available() to authenticated;

create function public.privacy_intake_available() returns boolean
language sql stable security invoker set search_path = '' as $$
  select vayad_private.privacy_intake_available()
$$;
revoke all on function public.privacy_intake_available() from public, anon, authenticated;
grant execute on function public.privacy_intake_available() to authenticated;

create table public.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid default auth.uid() references auth.users(id) on delete set null,
  kind text not null check (kind in ('access', 'rectification', 'erasure', 'account_deletion')),
  status text not null default 'received'
    check (status in ('received', 'in_review', 'completed', 'closed', 'cancelled')),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp()
);
create index privacy_requests_requester_recent on public.privacy_requests(requester_id, created_at desc);
create unique index privacy_requests_one_open_kind on public.privacy_requests(requester_id, kind)
  where status in ('received', 'in_review');
create index privacy_requests_review_queue on public.privacy_requests(created_at)
  where status in ('received', 'in_review');

create function vayad_private.transition_privacy_request() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if (old.status = 'received' and new.status in ('in_review', 'cancelled'))
    or (old.status = 'in_review' and new.status in ('completed', 'closed')) then
    new.updated_at := statement_timestamp();
    return new;
  end if;
  raise exception 'Invalid privacy request transition' using errcode = '23514';
end $$;
revoke all on function vayad_private.transition_privacy_request() from public, anon, authenticated;
create trigger transition_privacy_request before update of status on public.privacy_requests
for each row execute function vayad_private.transition_privacy_request();

alter table public.privacy_requests enable row level security;
revoke all on public.privacy_requests from public, anon, authenticated;
grant select, insert(kind), update(status) on public.privacy_requests to authenticated;
grant usage on schema public to vayad_privacy_reviewer;
grant select, update(status) on public.privacy_requests to vayad_privacy_reviewer;

create policy requester_reads_own on public.privacy_requests for select to authenticated
  using (requester_id = (select auth.uid()));
create policy requester_opens_own on public.privacy_requests for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'received'
    and (select vayad_private.privacy_intake_available()));
create policy requester_cancels_received on public.privacy_requests for update to authenticated
  using (requester_id = (select auth.uid()) and status = 'received')
  with check (requester_id = (select auth.uid()) and status = 'cancelled');
create policy reviewer_reads_queue on public.privacy_requests for select to vayad_privacy_reviewer
  using (true);
create policy reviewer_handles_queue on public.privacy_requests for update to vayad_privacy_reviewer
  using (status in ('received', 'in_review'))
  with check (status in ('in_review', 'completed', 'closed'));

commit;
