begin;
insert into auth.users values
  ('50000000-0000-4000-8000-000000000001'), ('50000000-0000-4000-8000-000000000002');
insert into auth.mfa_factors(user_id, status) values
  ('50000000-0000-4000-8000-000000000001', 'verified'), ('50000000-0000-4000-8000-000000000002', 'unverified');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('51000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"1","unit_price":"1.00"}]'),
  ('51000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', 'PHP', '[{"quantity":"1","unit_price":"1.00"}]');
insert into public.privacy_requests(requester_id, kind) values
  ('50000000-0000-4000-8000-000000000001', 'access');
insert into public.workspaces(id, name, created_by) values
  ('52000000-0000-4000-8000-000000000001', 'Example studio', '50000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
  ('52000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'owner');

set local role authenticated;
select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"aal":"aal1"}', true);
do $$ begin
  if public.account_assurance_ok() or exists (select from public.invoice_drafts)
      or exists (select from public.workspaces) or exists (select from public.privacy_requests) then
    raise exception 'Password-only session bypassed a verified second factor';
  end if;
  begin
    insert into public.invoice_drafts(currency, items) values ('PHP', '[{"quantity":"1","unit_price":"1.00"}]');
    raise exception 'Password-only session wrote an invoice draft';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.create_workspace('Unverified workspace');
    raise exception 'Password-only session created a workspace';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.allocate_invoice_number('52000000-0000-4000-8000-000000000001');
    raise exception 'Password-only session allocated a number';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims', '{"aal":"aal2"}', true);
do $$ begin
  if not public.account_assurance_ok() or (select count(*) from public.invoice_drafts) <> 1
      or (select count(*) from public.workspaces) <> 1 or (select count(*) from public.privacy_requests) <> 1 then
    raise exception 'Verified session failed existing tenant policies';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '50000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"aal":"aal1"}', true);
do $$ begin
  if not public.account_assurance_ok() or (select count(*) from public.invoice_drafts) <> 1 then
    raise exception 'An unverified enrollment locked a password-only account';
  end if;
end $$;
rollback;
