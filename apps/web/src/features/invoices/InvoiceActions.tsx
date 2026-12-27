import {useCallback, useState} from 'react';
import {Archive, ArchiveRestore, BellRing, Copy, Trash, UserPlus, UserRound, Wallet} from 'lucide-react';
import type {MenuItem} from '../../components/ui/MenuButton';
import {useToast} from '../../components/ui/Toast';
import {ApiError} from '../../lib/api';
import {deleteCompleteDraft} from '../../lib/cloudDrafts';
import {useDraft} from '../../lib/draft';
import {readCard} from '../clients/clientCards';
import {ContactDialog} from '../clients/ContactDialog';
import type {ClientCard} from '../clients/contacts';
import {PaymentDialog} from '../clients/profile/PaymentDialog';
import {PlanSheet} from '../send/PlanSheet';
import {usePlans} from '../send/usePlans';
import {DeleteInvoice} from './DeleteInvoice';
import {isOpen} from './invoiceWords';
import type {ListedInvoice} from './personalInvoices';

const TIMEOUT_MS = 15_000;
type Sheet = {kind: 'pay'; client: string} | {kind: 'plan'; card: ClientCard} | {kind: 'client'; id: string} | {kind: 'delete'; error: string};

/** What a row offers besides opening it, and the sheets behind those choices. One at a time. */
export function useInvoiceActions({owner, archived, canDelete, onDuplicate, onMove, onClient, onChanged, onGone}: {
  owner: string; archived: boolean; canDelete: boolean;
  onDuplicate: (invoice: ListedInvoice) => void; onMove: (invoice: ListedInvoice) => void; onClient: (id: string) => void;
  /** Something about the money or the list is different now. */
  onChanged: () => void; onGone: (invoice: ListedInvoice) => void;
}) {
  const {plans, reload: checkPlans} = usePlans(owner);
  const {draft, forgetCurrentDraft} = useDraft();
  const toast = useToast();
  const [open, setOpen] = useState<{invoice: ListedInvoice; sheet: Sheet} | null>(null);
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => setOpen(null), []);
  const planned = new Set(plans.status === 'ready' ? plans.plans.filter(plan => plan.state !== 'finished').map(plan => plan.estimate_id) : []);

  /** The days and apps to choose from depend on how the client can be reached, so that is read first. */
  async function plan(invoice: ListedInvoice, client: string) {
    if (busy) return;
    setBusy(true);
    try {
      const card = await readCard({owner, paid: true}, client, AbortSignal.timeout(TIMEOUT_MS));
      if (!card) toast('This client is no longer in your list.', 'error');
      else if (card.opted_out) toast(`${card.name} doesn’t want reminders, so Vayad prepares none.`);
      else setOpen({invoice, sheet: {kind: 'plan', card}});
    } catch {
      toast('Vayad couldn’t read how to reach this client. Try again.', 'error');
    } finally { setBusy(false); }
  }

  async function remove(invoice: ListedInvoice) {
    if (busy) return;
    setBusy(true);
    try {
      await deleteCompleteDraft(owner, invoice.id, AbortSignal.timeout(TIMEOUT_MS));
      // The editor may still hold this invoice. Saving it from there would only fail.
      if (draft.cloud?.id === invoice.id) forgetCurrentDraft();
      close();
      onGone(invoice);
      toast('Invoice deleted', 'success');
    } catch (reason) {
      const gone = reason instanceof ApiError && (reason.status === 404 || reason.status === 409);
      setOpen({invoice, sheet: {kind: 'delete', error: gone ? 'This invoice was changed or deleted somewhere else. Close this and look at the list again.'
        : 'Vayad couldn’t delete this invoice. Try again.'}});
      if (gone) onChanged();
    } finally { setBusy(false); }
  }

  function items(invoice: ListedInvoice): MenuItem[] {
    const {client_id: client} = invoice, waiting = isOpen(invoice.state) && !archived;
    return [
      ...(waiting && client ? [{label: 'Record payment', icon: Wallet, act: () => setOpen({invoice, sheet: {kind: 'pay', client}})}] : []),
      ...(waiting && client && plans.status === 'ready' && !planned.has(invoice.root_id) ? [{label: 'Start reminders', icon: BellRing, act: () => void plan(invoice, client)}] : []),
      ...(client ? [{label: 'Open client', icon: UserRound, act: () => onClient(client)}]
        // Payments and reminders belong to a client, so an unknown one can be added from here.
        : invoice.client_name ? [{label: 'Add to clients', icon: UserPlus, act: () => setOpen({invoice, sheet: {kind: 'client', id: crypto.randomUUID()}})}] : []),
      {label: 'Duplicate', icon: Copy, act: () => onDuplicate(invoice)},
      archived ? {label: 'Restore', icon: ArchiveRestore, act: () => onMove(invoice)} : {label: 'Archive', icon: Archive, act: () => onMove(invoice)},
      ...(canDelete ? [{label: 'Delete', icon: Trash, danger: true, act: () => setOpen({invoice, sheet: {kind: 'delete', error: ''}})}] : []),
    ];
  }

  function sheet() {
    if (!open) return null;
    const {invoice, sheet: now} = open;
    switch (now.kind) {
      case 'pay': return <PaymentDialog owner={owner} clientId={now.client} estimate={invoice} onClose={close}
        onSaved={() => { close(); toast('Payment recorded', 'success'); onChanged(); void checkPlans().catch(() => { /* the plans say so themselves */ }); }}/>;
      case 'plan': return <PlanSheet owner={owner} estimates={[invoice]} client={now.card.name} to={now.card} preferred={now.card.channel} onClose={close}/>;
      case 'client': return <ContactDialog owner={owner} paid contact={{id: now.id, name: invoice.client_name, email: ''}} isNew onClose={close}
        onSaved={() => { close(); toast('Client saved', 'success'); onChanged(); }}/>;
      case 'delete': return <DeleteInvoice number={invoice.number} busy={busy} error={now.error} onClose={close} onDelete={() => void remove(invoice)}/>;
    }
  }
  return {items, sheet: sheet(), busy};
}
