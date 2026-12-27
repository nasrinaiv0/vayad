import {usePremiumDesigns, useSubscription} from '../../lib/entitlement';
import {lazy, Suspense} from 'react';
import {termsLabel, type Draft} from '../../lib/draft';
import {catalogTemplateFor} from '../../lib/catalogTemplate';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {categorySubtitle, paymentText, useProfile} from '../../lib/profile';
import {InvoicePaper, type PaperProps} from '../invoices/InvoicePaper';
import {useBackgroundUrl} from './background';
import type {PremiumContent} from './PremiumInvoice';
import {printedAmount, printedDay, printedTotal} from './printed';

const PremiumInvoice = lazy(() => import('./PremiumInvoice').then(m => ({default: m.PremiumInvoice})));
const nonZero = (currency: string, value: string | null) => Number(value) ? printedTotal(currency, value) : null;

/** The unit, discount and tax of one line, in the words the PDF prints (`items` in design_pdf.py). */
function lineDetail(line: Draft['lines'][number] | undefined, currency: string): string {
  if (!line) return '';
  const discount = line.discount_amount !== undefined ? 'Fixed discount ' + (printedAmount(currency, line.discount_amount) ?? '')
    : Number(line.discount_percent) ? line.discount_percent + '% discount' : '';
  const tax = Number(line.tax_percent) || line.tax_inclusive ? `${line.tax_percent}% tax ${line.tax_inclusive ? 'included' : 'added'}` : '';
  return [line.unit ? 'per ' + line.unit : '', discount, tax].filter(Boolean).join(', ');
}

/** A draft's explicit catalog choice takes precedence over the default business design. */
export function DesignedPaper({source: draft, branded, ...paper}: PaperProps & {source: Draft; branded: boolean}) {
  const {state} = useProfile();
  const profile = state.status === 'ready' ? state.profile : null;
  const snapshot = draft.snapshot;
  const presentation = snapshot?.presentation;
  const capturedLogo = useDraftLogoUrl((snapshot ? presentation?.logo_png : profile?.logo) ?? '');
  // Premium designs render only on a plan that includes them; otherwise the standard paper is used.
  const premium = usePremiumDesigns();
  const design = premium ? (snapshot ? presentation?.design : profile?.design) : null;
  const background = useBackgroundUrl((design && (snapshot ? presentation?.background : profile?.background)) || '');
  const party = snapshot?.sender;
  const number = snapshot?.draft_number || paper.number;
  // Until a client is chosen the invoice has no copy of its own, and the fields hold the details from the profile.
  const from = snapshot ?? paper.fields;
  const seller = from?.sender?.name || from?.presentation?.sender_label || (snapshot ? 'Your business' : paper.seller);
  const terms = draft.printedTerms ?? termsLabel(draft.termsDays);
  const {template} = catalogTemplateFor(draft, useSubscription());
  if (template) {
    const fields = snapshot ?? paper.fields;
    const sender = fields?.sender?.name || fields?.presentation?.sender_label || (branded && !snapshot && profile?.name) || seller;
    const logo = snapshot ? capturedLogo : (branded ? capturedLogo : null) ?? paper.logo ?? null;
    return <InvoicePaper {...paper} catalogTemplate={template} number={number} seller={sender} logo={logo}
      notes={draft.notes} terms={terms} {...(fields ? {fields} : {})}/>;
  }
  const standard = <InvoicePaper {...paper} number={number} seller={seller} notes={draft.notes} terms={terms}
    {...(snapshot ? {fields: snapshot, logo: capturedLogo} : {})}/>;
  if (!branded || !design) return standard;
  const currentProfile = snapshot ? null : profile;
  const content: PremiumContent = {
    seller: {
      name: party?.name || currentProfile?.name || seller, tagline: presentation?.tagline ?? currentProfile?.tagline ?? '',
      category: currentProfile ? categorySubtitle(currentProfile.category) : '',
      email: party?.email ?? currentProfile?.email ?? '', phone: party?.phone ?? currentProfile?.phone ?? '',
      address: party?.address ?? currentProfile?.address ?? '', website: party?.website ?? currentProfile?.website ?? '',
      taxId: party?.tax_id ?? currentProfile?.taxId ?? '',
      logo: capturedLogo ?? paper.logo ?? null, payment: currentProfile ? paymentText(currentProfile, true) : '', methods: currentProfile?.paymentMethods ?? [],
    },
    // Terms print as soon as the owner has some, before the draft captures its own copy.
    fields: snapshot ?? {...paper.fields, policies: paper.fields?.policies ?? (currentProfile?.policies || null)}, client: paper.client, number,
    issueDate: paper.issueDate ? printedDay(paper.issueDate) : null, dueDate: paper.dueDate ? printedDay(paper.dueDate) : null,
    terms, currency: paper.currency,
    lines: paper.lines.map((line, i) => ({
      description: line.description, detail: lineDetail(draft.lines[i], paper.currency),
      quantity: draft.lines[i]?.quantity ?? '', unitPrice: printedAmount(paper.currency, draft.lines[i]?.unit_price ?? '') ?? '',
      amount: printedAmount(paper.currency, line.amount) ?? '—',
    })),
    subtotal: printedTotal(paper.currency, paper.subtotal), discount: nonZero(paper.currency, paper.discount),
    beforeTax: printedTotal(paper.currency, paper.beforeTax ?? null), tax: nonZero(paper.currency, paper.tax), total: printedTotal(paper.currency, paper.total), notes: draft.notes,
  };
  return <Suspense fallback={standard}><PremiumInvoice design={design} content={content} background={background}/></Suspense>;
}
