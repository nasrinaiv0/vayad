begin;

-- A database operator records qualified market approval. Browser and runtime roles
-- have no access to grant or change approval. Absence, expiry or revocation closes it.
create table vayad_private.workspace_issuance_releases (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  market text not null check (market = 'PH'),
  review_reference text not null check (
    length(trim(review_reference)) between 1 and 120 and review_reference !~ '[[:cntrl:]]'
  ),
  authorized_at timestamptz not null default statement_timestamp() check (isfinite(authorized_at)),
  expires_at timestamptz not null check (isfinite(expires_at) and expires_at > authorized_at),
  revoked_at timestamptz check (revoked_at is null or (isfinite(revoked_at) and revoked_at >= authorized_at))
);
revoke all on vayad_private.workspace_issuance_releases
  from public, anon, authenticated, vayad_invoice_issuer, vayad_worker;

create or replace function vayad_private.lock_invoice_issuance(
  p_workspace uuid, p_client uuid, p_actor uuid, p_invoice uuid
) returns table (
  prefix text, next_value bigint, existing_number text, existing_issued_at timestamptz,
  existing_digest text, existing_lifecycle text
)
language plpgsql security definer set search_path = '' as $$
declare
  release_record record;
  checked_at timestamptz;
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

  -- The counter lock makes a committed retry visible before checking new issuance.
  if not exists (select from public.invoices i where i.workspace_id = p_workspace and i.id = p_invoice) then
    select r.authorized_at, r.expires_at, r.revoked_at into release_record
      from vayad_private.workspace_issuance_releases r where r.workspace_id = p_workspace for share;
    checked_at := clock_timestamp();
    if not found or release_record.revoked_at is not null
       or checked_at < release_record.authorized_at or checked_at >= release_record.expires_at then
      raise exception 'Invoice issuance has no current market release approval' using errcode = '42501';
    end if;
  end if;

  return query
    select s.prefix, s.next_value, i.number, i.issued_at, i.snapshot_sha256, i.lifecycle
    from public.invoice_sequences s
    left join public.invoices i on i.workspace_id = s.workspace_id and i.id = p_invoice
    where s.workspace_id = p_workspace;
end $$;

commit;
