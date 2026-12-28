-- No user, invoice payload or digest derived from personal information alone is necessary.
begin;
do $$
declare
  fn constant text := 'vayad_private.claim_guest_pdf(bytea,bytea)';
  rel constant text := 'vayad_private.guest_pdf_receipts';
  who text;
begin
  if not (select relrowsecurity from pg_class where oid = rel::regclass) then raise exception 'missing RLS'; end if;
  if not has_function_privilege('vayad_draft_api',fn,'execute') then raise exception 'service cannot claim'; end if;
  foreach who in array array['anon','authenticated','vayad_draft_api'] loop
    if has_table_privilege(who,rel,'select,insert,update,delete,truncate,references,trigger') then
      raise exception 'direct guest access by %', who;
    end if;
  end loop;
  if has_function_privilege('anon',fn,'execute') or has_function_privilege('authenticated',fn,'execute') then
    raise exception 'client can claim outside the API';
  end if;
  if exists(select from pg_attribute where attrelid = rel::regclass and attnum > 0
            and attname not in ('installation', 'document', 'created_at')) then raise exception 'unexpected guest data'; end if;
end $$;
set local role vayad_draft_api;
do $$
declare a bytea := decode(repeat('11',32),'hex'); b bytea := decode(repeat('22',32),'hex');
begin
  if vayad_private.claim_guest_pdf(a,b) is not true then raise exception 'first use'; end if;
  if vayad_private.claim_guest_pdf(a,b) is not true then raise exception 'interrupted retry'; end if;
  if vayad_private.claim_guest_pdf(a,a) is not false then raise exception 'replacement allowed'; end if;
  if vayad_private.claim_guest_pdf(b,a) is not true then raise exception 'independent installs'; end if;
  if vayad_private.claim_guest_pdf(''::bytea,b) is not false or vayad_private.claim_guest_pdf(null,b) is not false
      then raise exception 'invalid key'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.guest_pdf_receipts) <> 2 then raise exception 'duplicate receipt'; end if;
  update vayad_private.guest_pdf_receipts set created_at = now() - interval '31 days';
  perform vayad_private.claim_guest_pdf(decode(repeat('33',32),'hex'), decode(repeat('44',32),'hex'));
  if (select count(*) from vayad_private.guest_pdf_receipts) <> 1 then raise exception 'old receipt survived cleanup'; end if;
end $$;
rollback;
