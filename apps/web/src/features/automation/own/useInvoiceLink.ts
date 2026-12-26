import {useCallback, useEffect, useRef, useState} from 'react';
import {useToast} from '../../../components/ui/Toast';
import {draftFailure, loadLatestDraft} from '../../../lib/cloudDrafts';
import type {Draft} from '../../../lib/draft';
import type {Route} from '../../../lib/router';
import type {MessagePlan} from '../../send/plans';

/** Opens the newest save of the invoice behind a reminder plan. */
export function useInvoiceLink(owner: string, onOpenInvoice: ((invoice: Draft) => void) | undefined, onOpen: (route: Route) => void) {
  const toast = useToast();
  const [opening, setOpening] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const open = useCallback(async (plan: MessagePlan) => {
    if (!onOpenInvoice) { if (plan.client) onOpen({view: 'client', id: plan.client.id}); return; }
    request.current?.abort();
    const controller = new AbortController(), {signal} = controller;
    request.current = controller;
    setOpening(plan.id);
    try {
      const invoice = await loadLatestDraft(owner, plan.estimate_id, signal);
      if (signal.aborted) return;
      if (invoice) onOpenInvoice(invoice);
      else onOpen({view: 'invoices'});
    } catch (error) {
      if (!signal.aborted) toast(draftFailure(error), 'error');
    } finally {
      if (!signal.aborted) setOpening('');
    }
  }, [owner, onOpenInvoice, onOpen, toast]);
  return {opening, open};
}
