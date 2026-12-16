-- Run against an isolated, fully migrated database. No invoice content may change.
begin;
insert into auth.users(id) values ('ac000000-0000-4000-8000-000000000001'), ('ac000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
('ad000000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000001','aal1');
insert into public.invoice_drafts(id,owner_id,currency,items) values
('ae000000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000001','USD','[{"quantity":"2","unit_price":"2.25"}]'),
('ae000000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000002','USD','[{"quantity":"1","unit_price":"9.50"}]');
insert into public.invoice_draft_archive(draft_id,owner_id)
  values ('ae000000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000002');
set local role authenticated;
set local request.jwt.claim.sub='ac000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"ad000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  if has_table_privilege('anon','public.invoice_draft_archive','select,insert,update,delete')
    or has_column_privilege('authenticated','public.invoice_draft_archive','owner_id','insert')
    then raise exception 'Unexpected archive grant'; end if;
  begin
    insert into public.invoice_draft_archive(draft_id) values ('ae000000-0000-4000-8000-000000000001');
    raise exception 'Free created an archive entry';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
  values ('ac000000-0000-4000-8000-000000000001','annual',now()-interval '1 day',now()+interval '1 day');
set local role authenticated;
do $$ begin
  if exists (select from public.invoice_draft_archive) then raise exception 'Read another account archive'; end if;
  begin
    insert into public.invoice_draft_archive(draft_id) values ('ae000000-0000-4000-8000-000000000002');
    raise exception 'Archived another account draft';
  exception when foreign_key_violation then null; end;
  insert into public.invoice_draft_archive(draft_id) values ('ae000000-0000-4000-8000-000000000001');
  if (select count(*) from public.invoice_draft_archive) <> 1 then raise exception 'Archive failed'; end if;
  delete from public.invoice_draft_archive;
  if not found or (select items from public.invoice_drafts) is distinct from '[{"quantity":"2","unit_price":"2.25"}]'::jsonb
    then raise exception 'Restore affected invoice data'; end if;
  insert into public.invoice_draft_archive(draft_id) values ('ae000000-0000-4000-8000-000000000001');
end $$;
reset role;
update vayad_private.subscription_entitlements set revoked_at=now() where owner_id='ac000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  delete from public.invoice_draft_archive;
  if found or exists (select from public.invoice_draft_archive) then raise exception 'Expired account retained access'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.invoice_draft_archive where owner_id in
    ('ac000000-0000-4000-8000-000000000001','ac000000-0000-4000-8000-000000000002')) <> 2
    then raise exception 'Unexpected archive deletion'; end if;
  delete from public.invoice_drafts where id='ae000000-0000-4000-8000-000000000001';
  if exists(select from public.invoice_draft_archive where draft_id='ae000000-0000-4000-8000-000000000001')
    then raise exception 'Orphaned archive entry'; end if;
end $$;
rollback;
