-- ISOLATED PROPOSAL. Requires the issuance release gate and collection worker migrations.
begin;

alter table vayad_private.workspace_issuance_releases
  add column corrections_enabled boolean not null default false;

create table vayad_private.invoice_corrections (
  workspace_id uuid not null,
  invoice_id uuid not null,
  id uuid not null,
  kind text not null check (kind in ('credit', 'void')),
  reason text not null check (reason in ('duplicate', 'pricing', 'cancelled', 'other')),
  currency text not null check (currency in ('PHP', 'USD', 'EUR', 'JPY')),
  reduction_minor bigint not null check (reduction_minor >= 0 and (kind = 'void' or reduction_minor > 0)),
  outstanding_after_minor bigint not null check (outstanding_after_minor >= 0),
  actor_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(workspace_id, invoice_id, id),
  foreign key(workspace_id, invoice_id) references public.invoices(workspace_id, id)
);
alter table vayad_private.invoice_corrections enable row level security;
revoke all on vayad_private.invoice_corrections from public, anon, authenticated, vayad_invoice_issuer, vayad_worker;
create trigger invoice_corrections_append_only before update or delete
  on vayad_private.invoice_corrections for each row execute function vayad_private.refuse_ledger_change();

create function vayad_private.invoice_receivable(p_workspace uuid, p_invoice uuid)
returns table (net_minor bigint, paid_minor bigint)
language sql stable security invoker set search_path = '' as $$
  select i.total_minor - coalesce((select sum(c.reduction_minor) from vayad_private.invoice_corrections c
                where (c.workspace_id, c.invoice_id) = (i.workspace_id, i.id)), 0)::bigint,
    coalesce((select sum(a.amount_minor) from public.payment_allocations a
              where (a.workspace_id, a.invoice_id) = (i.workspace_id, i.id)), 0)::bigint
  from public.invoices i where (i.workspace_id, i.id) = (p_workspace, p_invoice)
$$;
revoke all on function vayad_private.invoice_receivable(uuid, uuid) from public, anon, authenticated;

create function vayad_private.read_workspace_invoice_balance(p_workspace uuid, p_invoice uuid)
returns table (
  currency text, lifecycle text, disputed boolean, issued_minor text, credits_minor text,
  applied_minor text, outstanding_minor text
)
language plpgsql stable security definer set search_path = '' as $$
declare
  invoice public.invoices;
  receivable record;
begin
  if not coalesce(vayad_private.active_workspace_session(), false)
     or not vayad_private.is_member(p_workspace) then
    raise exception 'Invoice balance unavailable' using errcode = '42501';
  end if;
  select i.* into invoice from public.invoices i where (i.workspace_id,i.id) = (p_workspace,p_invoice);
  if not found then return; end if;
  select * into strict receivable from vayad_private.invoice_receivable(p_workspace,p_invoice);
  if receivable.net_minor < 0 or receivable.paid_minor < 0 then
    raise exception 'Invoice balance requires reconciliation' using errcode = '23514';
  end if;
  return query select invoice.currency, invoice.lifecycle, invoice.disputed, invoice.total_minor::text,
    (invoice.total_minor-receivable.net_minor)::text, receivable.paid_minor::text,
    case when invoice.lifecycle = 'void' then '0'::text
         else greatest(receivable.net_minor-receivable.paid_minor,0)::text end;
end $$;

create function public.read_workspace_invoice_balance(p_workspace uuid, p_invoice uuid)
returns table (
  currency text, lifecycle text, disputed boolean, issued_minor text, credits_minor text,
  applied_minor text, outstanding_minor text
)
language sql stable security invoker set search_path = '' as $$
  select * from vayad_private.read_workspace_invoice_balance(p_workspace,p_invoice)
$$;
revoke all on function vayad_private.read_workspace_invoice_balance(uuid,uuid),
  public.read_workspace_invoice_balance(uuid,uuid) from public, anon, authenticated;
grant execute on function vayad_private.read_workspace_invoice_balance(uuid,uuid),
  public.read_workspace_invoice_balance(uuid,uuid) to authenticated;

-- This is a server-only correction. An adapter must supply the actor's verified session.
create function vayad_private.record_invoice_correction(
  p_workspace uuid, p_invoice uuid, p_actor uuid, p_session uuid, p_aal text,
  p_id uuid, p_kind text, p_currency text, p_credit_minor bigint, p_reason text
) returns table (reduction_minor bigint, outstanding_after_minor bigint, recorded_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  invoice public.invoices;
  prior vayad_private.invoice_corrections;
  receivable record;
  reduction bigint;
begin
  perform vayad_private.require_draft_session(p_actor, p_session, p_aal);
  if p_id is null or p_kind is null or p_kind not in ('credit', 'void')
     or p_reason is null or p_reason not in ('duplicate', 'pricing', 'cancelled', 'other')
     or (p_kind = 'credit' and coalesce(p_credit_minor, 0) <= 0)
     or (p_kind = 'void' and p_credit_minor is not null) then
    raise exception 'Invalid invoice correction' using errcode = '22023';
  end if;

  -- Shared lock with the internal collection worker avoids changing a claimed workflow mid-step.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vayad.collection', 0));
  perform 1 from public.workspace_members
    where (workspace_id, user_id) = (p_workspace, p_actor) and role = 'owner' for share;
  if not found then raise exception 'Invoice correction unavailable' using errcode = '42501'; end if;
  select i.* into invoice from public.invoices i
    where (i.workspace_id, i.id) = (p_workspace, p_invoice) for no key update;
  if not found then raise exception 'Invoice correction unavailable' using errcode = '42501'; end if;
  if p_currency is distinct from invoice.currency then
    raise exception 'Invoice correction currency mismatch' using errcode = '22023';
  end if;

  select c.* into prior from vayad_private.invoice_corrections c
    where (c.workspace_id, c.invoice_id, c.id) = (p_workspace, p_invoice, p_id);
  if found then
    if (p_actor, p_kind, p_reason) is distinct from (prior.actor_id, prior.kind, prior.reason)
       or (p_kind = 'credit' and p_credit_minor is distinct from prior.reduction_minor) then
      raise exception 'Invoice correction identifier conflict' using errcode = '23505';
    end if;
    return query select prior.reduction_minor, prior.outstanding_after_minor, prior.recorded_at;
    return;
  end if;

  perform 1 from vayad_private.workspace_issuance_releases r
    where r.workspace_id = p_workspace and r.corrections_enabled and r.revoked_at is null
      and clock_timestamp() >= r.authorized_at and clock_timestamp() < r.expires_at for share;
  if not found then raise exception 'Invoice correction requires current clearance' using errcode = '42501'; end if;

  select * into strict receivable from vayad_private.invoice_receivable(p_workspace, p_invoice);
  if invoice.lifecycle <> 'issued' or invoice.disputed or receivable.paid_minor < 0
     or exists (select from public.payments p where (p.workspace_id, p.invoice_id) = (p_workspace, p_invoice)
                  and p.status = 'pending')
     or exists (select from public.payment_proofs p
                  where (p.workspace_id, p.invoice_id) = (p_workspace, p_invoice) and p.status = 'pending_review')
     or exists (select from public.automation_jobs j
                  where (j.workspace_id, j.invoice_id) = (p_workspace, p_invoice)
                    and j.state in ('dispatch_pending', 'unknown'))
     or (select coalesce(sum(case when a.kind = 'credit' then a.excess_minor
                                  when a.kind = 'refund' then -a.excess_minor else 0 end), 0)
           from public.payment_allocations a
           where (a.workspace_id, a.invoice_id) = (p_workspace, p_invoice)) <> 0 then
    raise exception 'Reconcile invoice activity before recording a correction' using errcode = '23514';
  end if;
  if p_kind = 'void' and receivable.paid_minor <> 0 then
    raise exception 'A void requires a zero applied payment balance' using errcode = '23514';
  end if;
  reduction := case when p_kind = 'void' then receivable.net_minor else p_credit_minor end;
  if reduction > receivable.net_minor - receivable.paid_minor then
    raise exception 'Credit exceeds outstanding receivable' using errcode = '23514';
  end if;

  insert into vayad_private.invoice_corrections as c
    (workspace_id, invoice_id, id, kind, reason, currency, reduction_minor, outstanding_after_minor, actor_id)
    values (p_workspace, p_invoice, p_id, p_kind, p_reason, p_currency, reduction,
            receivable.net_minor - receivable.paid_minor - reduction, p_actor)
    returning c.* into prior;
  if p_kind = 'void' then
    update public.invoices set lifecycle = 'void' where (workspace_id, id) = (p_workspace, p_invoice);
  end if;
  update public.automation_assignments set status = 'stopped', stop_reason = 'invoice correction'
    where (workspace_id, invoice_id) = (p_workspace, p_invoice) and status in ('active', 'paused');
  update public.automation_jobs set state = 'cancelled', lease_owner = null, lease_until = null,
    reason = 'invoice correction'
    where (workspace_id, invoice_id) = (p_workspace, p_invoice)
      and state in ('scheduled', 'retry_scheduled', 'leased');
  update public.portal_links set revoked_at = prior.recorded_at
    where (workspace_id, invoice_id) = (p_workspace, p_invoice) and revoked_at is null;
  insert into public.audit_events(workspace_id, actor, action, at, detail)
    values (p_workspace, p_actor::text, 'invoice.corrected', prior.recorded_at,
      jsonb_build_object('invoice_id', p_invoice, 'correction_id', p_id, 'kind', p_kind,
                         'currency', p_currency, 'reduction_minor', reduction));
  return query select prior.reduction_minor, prior.outstanding_after_minor, prior.recorded_at;
end $$;
revoke all on function vayad_private.record_invoice_correction(uuid,uuid,uuid,uuid,text,uuid,text,text,bigint,text)
  from public, anon, authenticated, vayad_worker;
grant execute on function vayad_private.record_invoice_correction(uuid,uuid,uuid,uuid,text,uuid,text,text,bigint,text)
  to vayad_invoice_issuer;

-- Until receiving integrations consume adjusted balances, admit no new collection
-- or payments on corrected records. Existing refunds/reconciliations can still settle.
create function vayad_private.require_uncorrected_invoice()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_table_name = 'automation_assignments' and to_jsonb(new)->>'status' <> 'active')
     or (tg_table_name = 'portal_links' and to_jsonb(new)->>'revoked_at' is not null) then
    return new;
  end if;
  perform 1 from public.invoices i
    where (i.workspace_id, i.id) = (new.workspace_id, new.invoice_id) for no key update;
  if (tg_table_name = 'payment_allocations' and to_jsonb(new)->>'kind' = 'refund')
     or (tg_table_name = 'payments' and tg_op = 'UPDATE'
         and to_jsonb(new)->>'status' in ('refunded', 'failed')) then
    return new;
  end if;
  if exists (select from vayad_private.invoice_corrections c
      where (c.workspace_id, c.invoice_id) = (new.workspace_id, new.invoice_id)) then
    raise exception 'Invoice corrections require manual reconciliation' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function vayad_private.require_uncorrected_invoice() from public, anon, authenticated;
create trigger payments_correction_gate before insert or update of status, workspace_id, invoice_id on public.payments
  for each row execute function vayad_private.require_uncorrected_invoice();
create trigger allocations_correction_gate before insert on public.payment_allocations
  for each row execute function vayad_private.require_uncorrected_invoice();
create trigger portal_correction_gate before insert or update of revoked_at on public.portal_links
  for each row execute function vayad_private.require_uncorrected_invoice();
create trigger assignment_correction_gate before insert or update of status on public.automation_assignments
  for each row execute function vayad_private.require_uncorrected_invoice();
commit;
