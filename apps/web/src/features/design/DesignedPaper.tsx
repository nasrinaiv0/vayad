import {usePremiumDesigns, useSubscription} from '../../lib/entitlement';
import {lazy, Suspense} from 'react';
import {termsLabel, type Draft} from '../../lib/draft';
import {catalogTemplateFor} from '../../lib/catalogTemplate';
import {formatDate, formatDecimal} from '../../lib/format';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {categorySubtitle, useProfile} from '../../lib/profile';
import {InvoicePaper, type PaperProps} from '../invoices/InvoicePaper';
import {useBackgroundUrl} from './background';
import type {PremiumContent} from './PremiumInvoice';

const PremiumInvoice = lazy(() => import('./PremiumInvoice').then(m => ({default: m.PremiumInvoice})));
/** Calendar dates as printed on invoices, e.g. "Dec 7, 2026" (a date, not an instant: no time zone shift). */
const money = (currency: string, value: string | null) => value === null || value === '' ? null : formatDecimal(currency, value);
const nonZero = (currency: string, value: string | null) => value && Number(value) !== 0 ? money(currency, value) : null;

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
  const seller = snapshot ? party?.name || presentation?.sender_label || 'Your business' : paper.seller;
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
      logo: capturedLogo ?? paper.logo ?? null, bankName: currentProfile?.bankName ?? '',
      accountName: currentProfile?.accountName ?? '', accountNumber: currentProfile?.accountNumber ?? '',
    },
    fields: snapshot ?? null, client: paper.client, number,
    issueDate: paper.issueDate ? formatDate(paper.issueDate) : null, dueDate: paper.dueDate ? formatDate(paper.dueDate) : null,
    terms, currency: paper.currency,
    lines: paper.lines.map((line, i) => ({
      description: line.description, detail: [draft.lines[i]?.unit ? `per ${draft.lines[i]?.unit}` : '', draft.lines[i]?.tax_inclusive ? 'Price includes tax' : ''].filter(Boolean).join(' · '),
      quantity: draft.lines[i]?.quantity ?? '', unitPrice: money(paper.currency, draft.lines[i]?.unit_price ?? '') ?? '',
      amount: money(paper.currency, line.amount) ?? '—',
    })),
    subtotal: money(paper.currency, paper.subtotal), discount: nonZero(paper.currency, paper.discount),
    beforeTax: money(paper.currency, paper.beforeTax ?? null), tax: nonZero(paper.currency, paper.tax), total: money(paper.currency, paper.total), notes: draft.notes, draft: paper.draft,
  };
  return <Suspense fallback={standard}><PremiumInvoice design={design} content={content} background={background}/></Suspense>;
}
