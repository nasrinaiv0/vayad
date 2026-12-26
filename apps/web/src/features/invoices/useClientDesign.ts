import {useEffect, useRef} from 'react';
import {useToast} from '../../components/ui/Toast';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {loadClient} from '../clients/profile/clientProfile';
import type {Contact} from '../clients/contacts';
import {clientFields} from './startingFields';

/**
 * A client can have their own design. It is looked up after the client is chosen, and used only while this is still
 * their invoice with the design it had then. Without an answer the invoice simply keeps its design.
 */
export function useClientDesign(owner: string | null, edit: (change: (kept: SnapshotFields) => SnapshotFields) => void) {
  const toast = useToast();
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => () => lookup.current?.abort(), [owner]);
  return async (client: Contact, before: SnapshotFields) => {
    lookup.current?.abort();
    if (!owner) return;
    const controller = lookup.current = new AbortController();
    const profile = await loadClient(owner, client.id, controller.signal).catch(() => null);
    const design = profile?.design;
    if (!design || controller.signal.aborted) return;
    let used = false;
    edit(now => {
      if (now.customer?.name !== client.name || now.presentation?.design !== before.presentation?.design) return now;
      used = true;
      return clientFields(now, {name: client.name, design});
    });
    if (used) toast(`This invoice uses the design you saved for ${client.name}.`, 'info');
  };
}
