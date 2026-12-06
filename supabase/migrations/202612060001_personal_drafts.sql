begin;

create schema if not exists vayad_private;
revoke all on schema vayad_private from public, anon, authenticated;
create function vayad_private.valid_items(lines jsonb) returns boolean
language sql immutable strict set search_path = pg_catalog as $$
  select case when jsonb_typeof(lines) <> 'array' then false else
    jsonb_array_length(lines) between 1 and 50 and not exists (
      select from jsonb_array_elements(lines) item where
        case when jsonb_typeof(item) <> 'object' then true else
          not (item ?& array['quantity','unit_price']) or
          item - 'quantity' - 'unit_price' <> '{}'::jsonb or
          jsonb_typeof(item->'quantity') <> 'string' or
          jsonb_typeof(item->'unit_price') <> 'string' or
          item->>'quantity' !~ '^(0|[1-9][0-9]{0,5})([.][0-9]{1,3})?$' or
          item->>'quantity' ~ '^0([.]0+)?$' or
          item->>'unit_price' !~ '^(0|[1-9][0-9]{0,6})([.][0-9]{1,2})?$'
        end
    )
  end
$$;

create table public.invoice_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  currency text not null check (currency in ('PHP', 'USD', 'EUR')),
  items jsonb not null check (
    vayad_private.valid_items(items)
    and octet_length(items::text) <= 16384
  )
);

create index invoice_drafts_owner_created on public.invoice_drafts(owner_id, created_at desc);
alter table public.invoice_drafts enable row level security;
revoke all on public.invoice_drafts from public, anon, authenticated;
grant select, insert(id, currency, items) on public.invoice_drafts to authenticated;
create policy read_own_drafts on public.invoice_drafts for select to authenticated
  using (owner_id = (select auth.uid()));
create policy create_own_drafts on public.invoice_drafts for insert to authenticated
  with check (owner_id = (select auth.uid()));
commit;
