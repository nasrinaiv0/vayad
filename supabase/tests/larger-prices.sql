-- Synthetic account only. A whole invoice with a nine-digit price is saved and read back, and nothing larger is.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values ('da200000-0000-4000-8000-000000000001', 'rupiah@example.test');
insert into auth.sessions(id, user_id, aal) values ('db200000-0000-4000-8000-000000000001', 'da200000-0000-4000-8000-000000000001', 'aal1');

create function pg_temp.save(n int, currency text, price text) returns uuid language sql as $$
  select vayad_private.persist_complete_draft('da200000-0000-4000-8000-000000000001', 'db200000-0000-4000-8000-000000000001', 'aal1',
    ('dd200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', price),
      'content', jsonb_build_object('client_name', 'Haven Coffee', 'payment_terms_days', 30, 'invoice', jsonb_build_object('currency', currency, 'issue_date', '2026-12-26',
        'due_date', '2027-01-25', 'items', jsonb_build_array(jsonb_build_object('quantity', '1', 'unit_price', price))))))
$$;

do $$
declare refused text;
begin
  perform pg_temp.save(1, 'IDR', '15000000.00');
  perform pg_temp.save(2, 'VND', '999999999');
  perform pg_temp.save(3, 'PHP', '9999999.99');
  if (select count(*) from public.invoice_drafts where owner_id = 'da200000-0000-4000-8000-000000000001'
      and items->0->>'unit_price' in ('15000000.00', '999999999', '9999999.99')) <> 3 then raise exception 'A price was not kept as it was written'; end if;
  foreach refused in array array['1000000000', '-1', '01', '1e8', '15,000,000', '1.23456'] loop
    begin
      perform pg_temp.save(9, 'IDR', refused);
      raise exception 'Price % was kept', refused using errcode = 'P0002';
    exception when invalid_parameter_value then null; end;
  end loop;
end $$;
rollback;
