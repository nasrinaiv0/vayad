-- A price in rupiah or dong is often 10,000,000 or more. It was priced and shown, and could then not be saved.
-- Up to nine digits before the decimals are kept now, the same as the price of an invoice allows. The total of an
-- invoice has its own limit in the service. Every price that was accepted before still is, so no kept record changes.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function vayad_private.valid_items(lines jsonb) returns boolean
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
          item->>'unit_price' !~ '^(0|[1-9][0-9]{0,8})([.][0-9]{1,4})?$'
        end
    )
  end
$$;
commit;
