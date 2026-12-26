import {useEffect} from 'react';
import {useToast} from '../../components/ui/Toast';
import type {Draft} from '../../lib/draft';
import {loadClient} from '../clients/profile/clientProfile';
import {clientFields} from './startingFields';
import type {InvoiceFields} from './useInvoiceFields';

/**
 * A client can have their own design. It is read after the client is chosen here or in the chat, and used while this is
 * still their invoice with the design it had then. Without an answer the invoice keeps its design, and so does the client.
 */
export function useClientDesign(owner: string | null, {designOf, clientName, cloud}: Draft, edit: InvoiceFields['edit']) {
  const toast = useToast();
  const waiting = cloud ? undefined : designOf;
  useEffect(() => {
    if (!owner || !waiting) return undefined;
    const controller = new AbortController();
    loadClient(owner, waiting, controller.signal).then(({design}) => {
      if (controller.signal.aborted) return;
      edit(now => design ? clientFields(now, {name: clientName, design}) : now, {designOf: undefined});
      if (design) toast(`This invoice uses the design you saved for ${clientName}.`, 'info');
    }).catch(() => { /* `designOf` stays, so saving this invoice can't replace a design nobody has seen. */ });
    return () => controller.abort();
  }, [owner, waiting, clientName, edit, toast]);
}
