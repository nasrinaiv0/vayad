import {lazy, Suspense} from 'react';
import {termsLabel, type Draft} from '../../lib/draft';
import {formatDecimal} from '../../lib/format';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {categorySubtitle, useProfile} from '../../lib/profile';
import {InvoicePaper, type PaperProps} from '../invoices/InvoicePaper';
import type {PremiumContent} from './PremiumInvoice';

const PremiumInvoice = lazy(() => import('./PremiumInvoice').then(m => ({default: m.PremiumInvoice})));
/** Calendar dates as printed on invoices, e.g. "Dec 7, 2026" (a date, not an instant: no time zone shift). */
const DATE = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'});
const invoiceDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? DATE.format(new Date(iso + 'T00:00:00Z')) : iso;
const money = (currency: string, value: string | null) => value === null || value === '' ? null : formatDecimal(currency, value);
const nonZero = (currency: string, value: string | null) => value && !/^-?0*(\.0*)?$/.test(value) ? money(currency, value) : null;

/**
 * The premium design for the signed-in owner's own invoices; the standard paper otherwise. A draft
 * opened from a cloud snapshot keeps the branding captured with it, not the current profile's.
 */
export function DesignedPaper({source: draft, branded, ...paper}: PaperProps & {source: Draft; branded: boolean}) {
  const {state} = useProfile();
  const profile = state.status === 'ready' ? state.profile : null;
  const captured = draft.carried.presentation?.design ? draft.carried : null;
  // blob: URLs for stored logos: the production CSP does not allow data: images. Released on unmount.
  const profileLogo = useDraftLogoUrl(captured ? '' : profile?.logo ?? '');
  const capturedLogo = useDraftLogoUrl(captured?.presentation?.logo_png ?? '');
  const design = captured?.presentation?.design ?? profile?.design;
  if (!branded || !design) return <InvoicePaper {...paper}/>;
  const sender = captured?.sender ?? {};
  const seller: PremiumContent['seller'] = captured || !profile ? {
    name: captured?.presentation?.sender_label || sender.name || paper.seller, tagline: captured?.presentation?.tagline ?? '', category: '',
    email: sender.email ?? '', phone: sender.phone ?? '', address: sender.address ?? '', website: sender.website ?? '', taxId: sender.tax_id ?? '',
    logo: capturedLogo ?? null, bankName: '', accountName: '', accountNumber: '',
  } : {
    name: profile.name || paper.seller, tagline: profile.tagline, category: categorySubtitle(profile.category), email: profile.email,
    phone: profile.phone, address: profile.address, website: profile.website, taxId: profile.taxId,
    logo: profileLogo ?? paper.logo ?? null, bankName: profile.bankName, accountName: profile.accountName, accountNumber: profile.accountNumber,
  };
  const content: PremiumContent = {
    seller,
    client: paper.client, number: paper.number,
    issueDate: paper.issueDate ? invoiceDate(paper.issueDate) : null, dueDate: paper.dueDate ? invoiceDate(paper.dueDate) : null,
    terms: termsLabel(draft.termsDays), currency: paper.currency,
    lines: paper.lines.map((line, i) => ({
      description: line.description, detail: draft.lines[i]?.unit ? `per ${draft.lines[i]?.unit}` : '',
      quantity: draft.lines[i]?.quantity ?? '', unitPrice: money(paper.currency, draft.lines[i]?.unit_price ?? '') ?? '',
      amount: money(paper.currency, line.amount) ?? '—',
    })),
    subtotal: money(paper.currency, paper.subtotal), discount: nonZero(paper.currency, paper.discount),
    tax: nonZero(paper.currency, paper.tax), total: money(paper.currency, paper.total),
    notes: [draft.notes, draft.paymentInstructions].filter(text => text.trim()).join('\n\n'), draft: paper.draft,
  };
  return <Suspense fallback={<InvoicePaper {...paper}/>}><PremiumInvoice design={design} content={content}/></Suspense>;
}
