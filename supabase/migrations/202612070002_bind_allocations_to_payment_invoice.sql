-- Ledger entries must use the invoice bound to the payment when it was created.
-- Validate existing rows during this transaction. A mismatch aborts the migration.
begin;

alter table public.payments
  add constraint payments_workspace_payment_invoice_key
  unique (workspace_id, provider_payment_id, invoice_id);

alter table public.payment_allocations
  drop constraint payment_allocations_workspace_id_payment_id_fkey,
  add constraint payment_allocations_payment_invoice_fkey
  foreign key (workspace_id, payment_id, invoice_id)
  references public.payments (workspace_id, provider_payment_id, invoice_id);
-- The existing allocations_payment index starts with the workspace and payment IDs.

revoke update on public.payments from vayad_worker;
grant update (status, amount_minor) on public.payments to vayad_worker;

commit;
