import {lazy, Suspense, useState} from 'react';
import {planCompleteDraft} from '../../lib/cloudDrafts';
import {useDeviceRecords} from '../../lib/deviceRecords';
import {addDays, useDraftTotals, type Draft} from '../../lib/draft';
import {invoiceName} from '../../lib/invoiceName';
import {assertPersonalSession} from '../../lib/personalRecords';
import {usePreferences} from '../../lib/preferences';
import {navigate} from '../../lib/router';
import type {SnapshotFields} from '../../lib/snapshotFields';
import {useWorkspaceData} from '../../lib/workspace';
import {readPhone, homeCountry} from '../clients/reach';
import {useCard} from '../clients/useCard';
import {canMakePdf, makePdf, pdfFailure, pdfName, sharesFiles} from '../invoices/draftPdf';
import type {SendNumber} from '../invoices/useDraftEmail';
import type {Reach} from './links';
import {PlanOffer} from './PlanOffer';
import type {PlannedEstimate} from './PlanSheet';
import {SendFlow} from './SendFlow';
import type {PdfSource} from './ShareStep';
import {usePlans} from './usePlans';

const EmailDialog = lazy(() => import('../invoices/EmailDialog').then(m => ({default: m.EmailDialog})));

export interface SendSheetProps {
  draft: Draft; fields: SnapshotFields; number: SendNumber;
  /** Throws when the invoice changed since this sheet opened. */
  assertDocument: () => void; onClose: () => void; onSent: () => void;
}
const canSharePdf = () => typeof navigator.share === 'function' && sharesFiles(new File([''], 'a.pdf', {type: 'application/pdf'}));

/** Where the invoice goes. Vayad opens the app with the words ready, and the person presses send there. */
export function SendSheet({draft, fields, number, assertDocument, onClose, onSent}: SendSheetProps) {
  const {owner, capabilities} = useWorkspaceData();
  const {assertCurrent} = useDeviceRecords();
  const [{country}] = usePreferences();
  const [emailing, setEmailing] = useState(false);
  const [offering, setOffering] = useState<PlannedEstimate | null>(null);
  const plansFor = draft.cloud && capabilities?.complete_drafts_configured === true ? owner : null;
  const {plans} = usePlans(plansFor);
  const {state: totals, retry} = useDraftTotals(draft);
  const name = (fields.customer?.name || draft.clientName).trim();
  const {card, several, known, keep} = useCard(owner, {name, email: fields.customer?.email ?? ''});

  // What this invoice says about the client goes before what the client list knows.
  const to: Reach = {email: fields.customer?.email || card?.email || '', phone: readPhone(fields.customer?.phone ?? '', homeCountry(country)) || card?.phone || '',
    messenger: card?.messenger ?? '', instagram: card?.instagram ?? '', telegram: card?.telegram ?? ''};
  const business = fields.sender?.name ?? '';
  const label = fields.draft_number?.trim() || 'Invoice';
  const title = fields.document_title ? [fields.document_title, fields.draft_number?.trim()].filter(Boolean).join(' ') : invoiceName(label);
  const payments = fields.payment_methods?.length ? fields.payment_methods
    : fields.payment_instructions?.trim() ? [{name: '', details: fields.payment_instructions, code: null}] : [];
  const facts = totals.status === 'ready' ? {business, label, currency: draft.currency, balance: totals.totals.total, dueDate: addDays(draft.issueDate, draft.termsDays), payments} : null;

  const pdf: PdfSource | undefined = owner && canMakePdf(draft, fields) && canSharePdf() ? {name: pdfName(fields), failure: pdfFailure,
    make: signal => makePdf(draft, fields, signal, async () => { const token = await assertPersonalSession(owner, signal); assertCurrent(); return token; })} : undefined;
  const byEmail = capabilities?.invoice_email_configured === true || capabilities?.mailboxes_configured === true;

  /** Only an invoice that is saved, unpaid and without a plan can get reminders, and only for a client who is known and wants them. */
  const open = plansFor && draft.cloud && facts && Number(facts.balance) > 0 && !several && !card?.opted_out && plans.status === 'ready'
    && !plans.plans.some(plan => plan.state !== 'finished' && (plan.estimate_id === draft.cloud?.id || (plan.number === fields.draft_number?.trim() && plan.client?.id === card?.id)))
    ? {id: draft.cloud.id, number: fields.draft_number?.trim() || null, due_date: facts.dueDate, currency: facts.currency, balance: facts.balance} : null;
  const sent = async () => {
    // Reminders follow the saved invoice, so changes that aren't saved would tell the client another amount.
    const changed = !open || !owner || await planCompleteDraft(owner, draft, fields).then(pending => pending !== null, () => true);
    if (changed) onSent(); else setOffering(open);
  };

  if (offering && owner) return <PlanOffer owner={owner} estimate={offering} client={name} to={to} preferred={card?.channel ?? ''} onClose={onSent}/>;
  if (emailing) return <Suspense fallback={null}><EmailDialog draft={draft} fields={fields} number={number} assertDocument={assertDocument}
    onBack={() => setEmailing(false)} onClose={onClose} onSent={() => void sent()} onConnect={() => { onClose(); navigate({view: 'settings', section: 'connected'}); }}/></Suspense>;
  return <SendFlow client={name} to={to} preferred={card?.channel ?? ''} known={known} facts={facts} subject={business ? `${title} from ${business}` : title}
    words={name ? `Hi ${name},\n\nHere is your invoice. Let me know if you have any questions.` : 'Hello,\n\nHere is your invoice. Let me know if you have any questions.'}
    onEmail={byEmail ? () => setEmailing(true) : undefined} pdf={pdf} version={draft} assertDocument={assertDocument}
    note={byEmail && pdf ? 'This sends the text. Email and Another app take the PDF.' : byEmail ? 'This sends the text. Email takes the PDF.' : pdf ? 'This sends the text. Another app takes the PDF.' : ''}
    problem={totals.status === 'error' || totals.status === 'invalid' ? <><p role="alert" className="inline-error">{totals.message}</p>
      <button type="button" className="button secondary block" onClick={retry}>Try again</button></> : undefined}
    onKeep={keep} onClose={onClose} onSent={sent}/>;
}
