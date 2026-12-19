-- Archiving is a reversible list preference for a saved revision. It must never
-- edit an invoice, suppress a scheduled action, or duplicate financial data.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
create table public.invoice_draft_archive (
  owner_id uuid not null default auth.uid(),
  draft_id uuid not null,
  primary key (owner_id, draft_id),
  foreign key (draft_id, owner_id) references public.invoice_drafts(id, owner_id) on delete cascade
);
alter table public.invoice_draft_archive enable row level security;
revoke all on public.invoice_draft_archive from public, anon, authenticated;
grant select, insert(draft_id), delete on public.invoice_draft_archive to authenticated;
create policy manage_own_archive on public.invoice_draft_archive for all to authenticated
  using (owner_id = (select auth.uid()) and (select vayad_private.subscribed()))
  with check (owner_id = (select auth.uid()) and (select vayad_private.subscribed()));
commit;
