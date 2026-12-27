-- A reminder shows the saved invoice it is about: its logo, items, total, what was paid and how to pay. Read only. Forward only.
-- No reminder goes out for an invoice that the person recorded as paid in full.
-- The job gets the invoice only for a follow-up it holds right now, and only when it is clearly the same invoice.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Nothing comes back when the match is not certain, and the reminder then goes out without the summary.
-- When the person recorded the whole total as paid, only that comes back, and the job sends no reminder.
-- The logo comes along, because it tops the message. The page background is large and stays behind.
create function vayad_private.read_follow_up_invoice(p_id uuid, p_lease uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case
      when p.paid >= e.total then jsonb_build_object('settled', 'paid')
      when not exists (select from public.invoice_draft_archive a where a.draft_id = e.draft_id and a.owner_id = f.owner_id)
        then jsonb_build_object(
          'snapshot', s.snapshot #- '{content,presentation,background}',
          'paid', p.paid::text, 'balance', (e.total - p.paid)::text) end
    from vayad_private.follow_ups f
    join vayad_private.client_estimates e on e.owner_id = f.owner_id and e.latest and lower(e.draft_number) = lower(f.label)
    join public.invoice_draft_snapshots s on s.draft_id = e.draft_id and s.owner_id = f.owner_id
    cross join lateral (select coalesce(sum(r.amount), 0) as paid from vayad_private.recorded_payments r
      where r.draft_id = e.root_id and r.owner_id = f.owner_id) p
    where f.id = p_id and f.lease = p_lease
      -- A follow-up without a number is called "Invoice", which is nobody's number.
      and lower(f.label) not in ('invoice', 'estimate')
      -- The same invoice as in the first email: saved before the follow-up began, for this client, with this due date and currency.
      and exists (select from vayad_private.client_estimates first
        where first.root_id = e.root_id and first.owner_id = f.owner_id and first.saved_at <= f.created_at)
      and e.client_email in ('', lower(f.client_address))
      and e.due_date = f.due_date
      and f.amount like e.currency || ' %'
      and (select count(*) from vayad_private.client_estimates other
        where other.owner_id = f.owner_id and other.latest and lower(other.draft_number) = lower(f.label)) = 1
      and e.total > 0
$$;

revoke all on function vayad_private.read_follow_up_invoice(uuid, uuid) from public, anon, authenticated;
grant execute on function vayad_private.read_follow_up_invoice(uuid, uuid) to vayad_follow_up_runner;
commit;
