-- What a person recorded about an invoice stays true when they save it again. Forward only, no record changes.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- The same rule for numbers as before, one for the archive, and one for the currency: PHP 1,000 that was recorded must never count as USD 1,000.
-- Every save and every payment holds the account's lock, so neither can slip in between.
create or replace function vayad_private.list_saved_estimate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  chosen constant text := lower(btrim(coalesce(new.snapshot #>> '{content,draft_number}', '')));
  before vayad_private.client_estimates;
begin
  select e.* into before from vayad_private.client_estimates e where e.draft_id = new.previous_draft_id and e.owner_id = new.owner_id;
  if chosen <> '' and chosen is distinct from lower(before.draft_number) and exists (
      select from vayad_private.client_estimates e where e.owner_id = new.owner_id and e.latest and lower(e.draft_number) = chosen
        and e.root_id is distinct from before.root_id) then
    raise exception 'Invoice number already used' using errcode = '23505', constraint = 'invoice_number_used';
  end if;
  if before.currency <> new.snapshot #>> '{content,invoice,currency}' and exists (
      select from vayad_private.recorded_payments p where p.draft_id = before.root_id and p.owner_id = new.owner_id) then
    raise exception 'Payments were recorded in another currency' using errcode = '23514', constraint = 'invoice_currency_paid';
  end if;
  perform vayad_private.list_client_estimate(new);
  -- The archive holds the newest revision, so an archived invoice stays there and its reminders stay off.
  update public.invoice_draft_archive a set draft_id = new.draft_id where a.draft_id = before.draft_id and a.owner_id = new.owner_id;
  return null;
end $$;
commit;
