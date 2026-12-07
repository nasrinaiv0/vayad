begin;

-- Clients must enter the private issuance transaction through the verified server.
-- An independently callable allocator can consume numbers without storing an invoice.
revoke all on function vayad_private.allocate_invoice_number(uuid)
  from public, anon, authenticated, vayad_worker, vayad_invoice_issuer;

commit;
