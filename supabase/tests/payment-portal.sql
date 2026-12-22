-- Synthetic workspace and invoice. No provider execution or customer data.
begin;
insert into public.workspaces(id,name,created_by)
values ('98600000-0000-4000-8000-000000000001','Synthetic portal workspace',
        '91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98600000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98600000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer');
insert into public.workspace_clients(id,owner_id,workspace_id,name,email)
values ('98600000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001',
        '98600000-0000-4000-8000-000000000001','Synthetic client','fixture@example.test');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
values ('98600000-0000-4000-8000-000000000003','98600000-0000-4000-8000-000000000001',
        '98600000-0000-4000-8000-000000000002','INV-0020','PHP',10000,current_date,current_date,'{}',repeat('1',64)),
       ('98600000-0000-4000-8000-000000000006','98600000-0000-4000-8000-000000000001',
        '98600000-0000-4000-8000-000000000002','INV-0021','PHP',10000,current_date,current_date,'{}',repeat('2',64));

set local role vayad_payment_portal_api;
do $$ begin
  begin
    perform vayad_private.create_invoice_portal_link('98600000-0000-4000-8000-000000000001',
      '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1',
      '98600000-0000-4000-8000-000000000003','98600000-0000-4000-8000-000000000004',repeat('a',64));
    raise exception 'Uncleared portal did not fail closed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into vayad_private.workspace_issuance_releases
  (workspace_id,market,review_reference,expires_at,portal_enabled,corrections_enabled)
values ('98600000-0000-4000-8000-000000000001','PH','Synthetic portal clearance',
        clock_timestamp() + interval '1 hour',true,true);
insert into public.portal_links(token_sha256,workspace_id,invoice_id,created_at,expires_at,request_id)
values (repeat('d',64),'98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003',
        clock_timestamp() - interval '2 days',clock_timestamp() - interval '1 day',
        '98600000-0000-4000-8000-000000000005');
insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
values ('portal-fixture','98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003','paid',1500);
insert into public.payment_allocations(workspace_id,invoice_id,payment_id,kind,amount_minor)
values ('98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003','portal-fixture','payment',1500);

do $$ begin
  if has_function_privilege('authenticated','vayad_private.lookup_invoice_portal_link(text)','execute')
     or has_function_privilege('anon','vayad_private.lookup_invoice_portal_link(text)','execute')
     or has_function_privilege('vayad_payment_portal_api','vayad_private.read_invoice_portal_link(text)','execute')
     or has_function_privilege('authenticated','vayad_private.read_invoice_portal_link(text)','execute')
     or has_function_privilege('anon','vayad_private.read_invoice_portal_link(text)','execute')
     or has_table_privilege('vayad_payment_portal_api','public.portal_links','select') then
    raise exception 'Portal privileges allow bypass';
  end if;
end $$;

set local role vayad_payment_portal_api;
do $$
declare
  ws constant uuid := '98600000-0000-4000-8000-000000000001';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  owner_session constant uuid := '92000000-0000-4000-8000-000000000001';
  invoice constant uuid := '98600000-0000-4000-8000-000000000003';
  request_id constant uuid := '98600000-0000-4000-8000-000000000004';
  first_expiry timestamptz;
  projection jsonb;
begin
  first_expiry := vayad_private.create_invoice_portal_link(ws,owner,owner_session,'aal1',
    invoice,request_id,repeat('a',64));
  if first_expiry is null or first_expiry > clock_timestamp() + interval '1 hour'
     or first_expiry is distinct from vayad_private.create_invoice_portal_link(
       ws,owner,owner_session,'aal1',invoice,request_id,repeat('a',64)) then
    raise exception 'Portal idempotency or expiry window is wrong';
  end if;
  begin
    perform vayad_private.create_invoice_portal_link(ws,owner,owner_session,'aal1',
      invoice,request_id,repeat('b',64));
    raise exception 'Request ID could be rebound to a different digest';
  exception when unique_violation then null; end;
  begin
    perform vayad_private.revoke_invoice_portal_link(ws,'91000000-0000-4000-8000-000000000002',
      '92000000-0000-4000-8000-000000000002','aal1',invoice,request_id);
    raise exception 'Read-only workspace member could revoke the link';
  exception when insufficient_privilege then null; end;

  projection := vayad_private.lookup_invoice_portal_link(repeat('a',64))->'invoice';
  if projection->>'outstanding_minor' is distinct from '8500'
      or projection->>'invoice_number' is distinct from 'INV-0020'
      or projection - array['business_name','invoice_number','currency','due_date',
                              'outstanding_minor','expires_at'] <> '{}'::jsonb
      or (vayad_private.lookup_invoice_portal_link(repeat('b',64))->>'status') is distinct from 'missing'
      or (vayad_private.lookup_invoice_portal_link(repeat('d',64))->>'status') is distinct from 'missing' then
    raise exception 'Incorrect or overbroad public invoice projection';
  end if;
  for attempt in 1..29 loop
    if (vayad_private.lookup_invoice_portal_link(repeat('a',64))->>'status') is distinct from 'available' then
      raise exception 'A recognized link was limited before its allowance';
    end if;
  end loop;
  if (vayad_private.lookup_invoice_portal_link(repeat('a',64))->>'status') is distinct from 'limited' then
    raise exception 'Recognized link exceeded its per-window allowance';
  end if;
  perform vayad_private.revoke_invoice_portal_link(ws,owner,owner_session,'aal1',invoice,request_id);
  perform vayad_private.revoke_invoice_portal_link(ws,owner,owner_session,'aal1',invoice,request_id);
  if (vayad_private.lookup_invoice_portal_link(repeat('a',64))->>'status') is distinct from 'missing' then
    raise exception 'Revoked portal link remained accessible';
  end if;
  begin
    perform vayad_private.create_invoice_portal_link(ws,owner,owner_session,'aal1',
      invoice,request_id,repeat('a',64));
    raise exception 'Revoked portal could be reactivated';
  exception when unique_violation then null; end;
end $$;
reset role;

set local role vayad_worker;
do $$ begin
  if exists(select from public.portal_links where token_sha256 = repeat('a',64)) then
    raise exception 'Legacy worker can read a manager-issued portal link';
  end if;
  begin
    insert into public.portal_links(token_sha256,workspace_id,invoice_id,expires_at,request_id)
    values (repeat('e',64),'98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003',
            clock_timestamp() + interval '1 hour','98600000-0000-4000-8000-000000000009');
    raise exception 'Legacy worker could create a manager-issued portal link';
  exception when insufficient_privilege then null; end;
  insert into public.portal_links(token_sha256,workspace_id,invoice_id,expires_at)
  values (repeat('f',64),'98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003',
          clock_timestamp() + interval '1 hour');
  update public.portal_links set revoked_at = clock_timestamp() where token_sha256 = repeat('f',64);
  if not exists (select from public.portal_links where token_sha256 = repeat('f',64)
                    and request_id is null and revoked_at is not null) then
    raise exception 'Legacy portal behavior was lost';
  end if;
end $$;
reset role;

set local role vayad_invoice_issuer;
select * from vayad_private.record_invoice_correction(
 '98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000006',
 '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1',
 '98600000-0000-4000-8000-000000000007','credit','PHP',1500,'pricing');
reset role;

set local role vayad_payment_portal_api;
do $$ begin
  if vayad_private.create_invoice_portal_link('98600000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1',
    '98600000-0000-4000-8000-000000000006','98600000-0000-4000-8000-000000000008',repeat('c',64)
  ) is not null then
    raise exception 'Corrected invoice could receive a new share link';
  end if;
end $$;
reset role;

-- A genuine recipient's link, opened while someone sprays made-up tokens.
insert into public.portal_links(token_sha256,workspace_id,invoice_id,expires_at,request_id)
values (repeat('9',64),'98600000-0000-4000-8000-000000000001','98600000-0000-4000-8000-000000000003',
        clock_timestamp() + interval '1 hour','98600000-0000-4000-8000-000000000010');

set local role vayad_payment_portal_api;
do $$
declare
  status text;
  seen_limited boolean := false;
begin
  for attempt in 1..601 loop
    status := vayad_private.lookup_invoice_portal_link(
      encode(sha256(convert_to('missing synthetic ' || attempt::text,'UTF8')),'hex')
    )->>'status';
    if status = 'limited' then
      seen_limited := true;
    elsif status is distinct from 'missing' or seen_limited then
      raise exception 'Missing lookup bypassed the shared allowance or had invalid status';
    end if;
  end loop;
  if not seen_limited then raise exception 'Shared lookup limit did not apply'; end if;
  -- Same statement, so the same minute: the shared allowance is used up here.
  for attempt in 1..30 loop
    if (vayad_private.lookup_invoice_portal_link(repeat('9',64))->>'status') is distinct from 'available' then
      raise exception 'Made-up tokens used up the allowance of a genuine link';
    end if;
  end loop;
  if (vayad_private.lookup_invoice_portal_link(repeat('9',64))->>'status') is distinct from 'limited' then
    raise exception 'Genuine link exceeded its own allowance';
  end if;
end $$;
reset role;

do $$ begin
  if (select array_agg(token_sha256 order by token_sha256) from vayad_private.portal_lookup_limits)
       is distinct from array[repeat('9',64),repeat('a',64)]
     or (select attempts from vayad_private.portal_lookup_budget) <> 600 then
    raise exception 'Unknown lookups created keyed rows or exceeded the shared budget';
  end if;
  if (select count(*) from public.payments where provider_payment_id = 'portal-fixture') <> 1
     or (select count(*) from public.payment_allocations where payment_id = 'portal-fixture') <> 1
     or (select count(*) from public.audit_events where action = 'portal_link.create'
          and workspace_id = '98600000-0000-4000-8000-000000000001') <> 1
     or (select count(*) from public.audit_events where action = 'portal_link.revoke'
          and workspace_id = '98600000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'Portal link reads or retries generated financial or duplicate audit writes';
  end if;
end $$;
rollback;
