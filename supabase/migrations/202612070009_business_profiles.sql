-- Business profile captured during onboarding (name, contacts, logo, payment details and the chosen
-- invoice design). One row per account, readable and writable only by its owner.
-- Rollback: drop table public.business_profiles.
begin;

create table public.business_profiles (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  -- Validated by the app (parseProfile); bounded here so no client can store unbounded data.
  profile jsonb not null
    check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 600000
           and profile ->> 'use' in ('business', 'personal')),
  updated_at timestamptz not null default now()
);

alter table public.business_profiles enable row level security;
revoke all on public.business_profiles from public, anon, authenticated;
grant select, insert, update, delete on public.business_profiles to authenticated;

create policy owner_reads_profile on public.business_profiles for select to authenticated
  using (owner_id = (select auth.uid()));
create policy owner_creates_profile on public.business_profiles for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy owner_updates_profile on public.business_profiles for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy owner_deletes_profile on public.business_profiles for delete to authenticated
  using (owner_id = (select auth.uid()));

commit;
