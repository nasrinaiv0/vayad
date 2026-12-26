import {useCallback, useLayoutEffect, useRef} from 'react';
import {catalogTemplateFor} from '../../lib/catalogTemplate';
import {useDraft, type Draft} from '../../lib/draft';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {usePremiumDesigns, useSubscription} from '../../lib/entitlement';
import {useProfile} from '../../lib/profile';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {startingFields} from './startingFields';

/** What the current plan can print. The invoice keeps the rest, so a later upgrade brings it back. */
function printable(kept: SnapshotFields, premium: boolean, locked: boolean): SnapshotFields {
  const fields: SnapshotFields = !premium && kept.payment_methods ? {...kept, payment_methods: null} : kept;
  const {presentation} = fields;
  return presentation && (locked || (!premium && presentation.design))
    ? {...fields, presentation: {...presentation, design: null, background: null, catalog_template: null}} : fields;
}

/**
 * The open invoice's own copy of the sender, the client, the design and the payment details.
 * `fields` is what is shown and sent. `kept` is everything the invoice holds, and every edit is made on that.
 */
export function useInvoiceFields({sellerName, branded, next}: {
  sellerName: string; branded: boolean;
  /** The number a new invoice gets by itself. It shows on the page but isn't an edit, so it stays the next free one until the invoice is saved. */
  next: string | null;
}) {
  const {draft, update, draftLogo, invoiceTitle} = useDraft();
  const premium = usePremiumDesigns();
  const paid = useSubscription();
  const {state} = useProfile();
  const profile = branded && state.status === 'ready' ? state.profile : null;
  const {template, locked} = catalogTemplateFor(draft, paid);
  const kept = draft.snapshot ?? startingFields({profile, sellerName, premium, title: invoiceTitle, logo: branded ? profile?.logo || draftLogo || null : null});
  // An invoice that was saved without a number never gets one silently.
  const number = kept.draft_number ?? (draft.cloud || draft.pendingSave ? null : next);
  const shown = {...printable(kept, premium, locked), draft_number: number};
  const fields: SnapshotFields = template ? {...shown, presentation: {
    sender_label: sellerName, tagline: '', ...shown.presentation, design: null, background: null,
    catalog_template: {id: template.id, orientation: template.orientation},
  }} : shown;
  const logo = useDraftLogoUrl(draft.snapshot ? draft.snapshot.presentation?.logo_png ?? '' : branded ? draftLogo : '');

  // Two edits can follow each other before the page is drawn again, and an answer from the server can arrive later.
  const latest = useRef(kept);
  useLayoutEffect(() => { latest.current = kept; });
  const edit = useCallback((change: (kept: SnapshotFields) => SnapshotFields, patch?: Partial<Omit<Draft, 'lines'>>) => {
    const next = change(latest.current);
    // An edit that changes nothing must not turn an untouched invoice into a started one.
    if (next === latest.current && !patch) return;
    latest.current = next;
    update({...patch, snapshot: next});
  }, [update]);

  return {fields, kept, edit, template, locked, premium, paid, profile, logo};
}
export type InvoiceFields = ReturnType<typeof useInvoiceFields>;
