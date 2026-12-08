begin;

do $$ begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'vayad_invoice_issuer') then
    create role vayad_invoice_issuer nologin;
  end if;
end $$;

-- The next value may hold the exhausted sentinel after issuing the last valid number.
alter table public.invoice_sequences
  drop constraint invoice_sequences_next_value_check,
  add constraint invoice_sequences_next_value_check check (next_value between 1 and 100000000);

-- The trusted server passes the verified actor ID. Lock membership, client and workspace
-- sequence through commit. The sequence lock also coordinates with the legacy allocator.
create function vayad_private.lock_invoice_issuance(
  p_workspace uuid, p_client uuid, p_actor uuid, p_invoice uuid
) returns table (
  prefix text, next_value bigint, existing_number text, existing_issued_at timestamptz,
  existing_digest text, existing_lifecycle text
)
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.workspace_members m
    where m.workspace_id = p_workspace and m.user_id = p_actor and m.role in ('owner', 'admin')
    for share;
  if not found then
    raise exception 'Invoice issuance is unavailable for this actor' using errcode = '42501';
  end if;

  perform 1 from public.workspace_clients c
    where c.workspace_id = p_workspace and c.id = p_client for key share;
  if not found then
    raise exception 'Invoice client is unavailable in this workspace' using errcode = '42501';
  end if;

  insert into public.invoice_sequences(workspace_id) values (p_workspace) on conflict do nothing;

  perform 1 from public.invoice_sequences s where s.workspace_id = p_workspace for update;

  -- Read after taking the lock so a waiting caller sees a concurrently committed invoice.
  return query
    select s.prefix, s.next_value, i.number, i.issued_at, i.snapshot_sha256, i.lifecycle
    from public.invoice_sequences s
    left join public.invoices i on i.workspace_id = s.workspace_id and i.id = p_invoice
    where s.workspace_id = p_workspace;
end $$;

create function vayad_private.persist_issued_invoice(
  p_workspace uuid, p_client uuid, p_actor uuid, p_invoice uuid, p_snapshot text, p_total_minor bigint
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  issuance_state record;
  document jsonb;
  invoice_number text;
  currency_code text;
  amount numeric;
  digest text;
  issued_at timestamptz;
begin
  select * into strict issuance_state
    from vayad_private.lock_invoice_issuance(p_workspace, p_client, p_actor, p_invoice);
  if issuance_state.existing_number is not null then
    raise exception 'Invoice ID is already issued' using errcode = '23505';
  end if;
  if issuance_state.next_value > 99999999 then
    raise exception 'Invoice sequence is exhausted' using errcode = '22003';
  end if;

  invoice_number := issuance_state.prefix || '-' ||
    lpad(issuance_state.next_value::text, greatest(4, length(issuance_state.next_value::text)), '0');
  if p_snapshot is null or octet_length(p_snapshot) > 262144 then
    raise exception 'Invalid invoice snapshot size' using errcode = '22023';
  end if;

  document := p_snapshot::jsonb;
  currency_code := document #>> '{draft,currency}';
  amount := (document #>> '{totals,total}')::numeric;
  if document->>'number' is distinct from invoice_number
      or (document->>'workspace_id')::uuid is distinct from p_workspace
      or (document->>'client_id')::uuid is distinct from p_client
      or document #>> '{totals,currency}' is distinct from currency_code
      or currency_code is null or currency_code not in ('PHP', 'USD', 'EUR', 'JPY')
      or p_total_minor is null or amount is null
      or p_total_minor <> amount * (case when currency_code = 'JPY' then 1 else 100 end) then
    raise exception 'Invoice snapshot does not match issuance' using errcode = '22023';
  end if;

  digest := encode(sha256(convert_to(p_snapshot, 'UTF8')), 'hex');
  issued_at := (document->>'issued_at')::timestamptz;
  insert into public.invoices(
    id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date,
    snapshot, snapshot_sha256, issued_at
  ) values (
    p_invoice, p_workspace, p_client, invoice_number, currency_code, p_total_minor,
    (document #>> '{draft,issue_date}')::date, (document #>> '{draft,due_date}')::date,
    document, digest, issued_at
  );

  update public.invoice_sequences s set next_value = s.next_value + 1
    where s.workspace_id = p_workspace;
  insert into public.audit_events(workspace_id, actor, action, at, detail)
    values (p_workspace, p_actor::text, 'invoice.issued', issued_at,
      jsonb_build_object('invoice_id', p_invoice, 'number', invoice_number, 'snapshot_sha256', digest));
  return digest;
end $$;

revoke all on function vayad_private.lock_invoice_issuance(uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
revoke all on function vayad_private.persist_issued_invoice(uuid, uuid, uuid, uuid, text, bigint)
  from public, anon, authenticated;
grant usage on schema vayad_private to vayad_invoice_issuer;
grant execute on function vayad_private.lock_invoice_issuance(uuid, uuid, uuid, uuid)
  to vayad_invoice_issuer;
grant execute on function vayad_private.persist_issued_invoice(uuid, uuid, uuid, uuid, text, bigint)
  to vayad_invoice_issuer;

commit;
