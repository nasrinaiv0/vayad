-- One guest PDF per local installation. The browser/app keeps the random secret.
-- Only two digests and time are stored. The API holds its claim until rendering succeeds.
begin;
create table vayad_private.guest_pdf_receipts (
    installation bytea primary key check (octet_length(installation) = 32),
    document bytea not null check (octet_length(document) = 32),
    created_at timestamptz not null default now()
);
create index guest_pdf_receipts_created on vayad_private.guest_pdf_receipts (created_at);
alter table vayad_private.guest_pdf_receipts enable row level security;
revoke all on vayad_private.guest_pdf_receipts from public, anon, authenticated, vayad_draft_api;

create function vayad_private.claim_guest_pdf(p_installation bytea, p_document bytea)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
    if octet_length(p_installation) is distinct from 32 or octet_length(p_document) is distinct from 32 then
        return false;
    end if;
    -- The used marker stays on the installation. Bound server cleanup work per request.
    delete from vayad_private.guest_pdf_receipts
    where installation in (
        select installation from vayad_private.guest_pdf_receipts
        where created_at < now() - interval '30 days'
        order by created_at limit 32 for update skip locked
    );

    -- Concurrent downloads wait for the first transaction. A rollback frees the slot.
    insert into vayad_private.guest_pdf_receipts (installation, document) values (p_installation, p_document)
    on conflict (installation) do nothing;
    if found then return true; end if;
    return exists (
        select from vayad_private.guest_pdf_receipts where installation = p_installation and document = p_document
    );
end $$;
revoke all on function vayad_private.claim_guest_pdf(bytea,bytea) from public, anon, authenticated;
grant execute on function vayad_private.claim_guest_pdf(bytea,bytea) to vayad_draft_api;
commit;
