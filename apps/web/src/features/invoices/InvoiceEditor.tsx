import {backLabel, goBack, navigate} from '../../lib/router';
import {BackButton} from '../../components/ui/PageBar';
import type {SendNumber} from './useDraftEmail';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {catalogTemplateFor} from '../../lib/catalogTemplate';
import {InvoiceSchedule} from '../automation/InvoiceSchedule';
import {lazy, Suspense, useEffect, useId, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Check, CloudUpload, FileSpreadsheet, FileText, Pencil, Plus, Printer, Share2, Trash} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, PageHeader, SwitchRow} from '../../components/ui/primitives';
import {addDays, draftNumber, exceedsSavedPriceLimit, importRoom, isBlankDraftLine, priceAtCurrencyPrecision, termsLabel, useDraft, useDraftTotals, type Draft, type DraftLine, type TotalsState} from '../../lib/draft';
import {formatDate, formatDecimal, symbolFor} from '../../lib/format';
import {currencies, currencyDigits, isDraftCurrency, isLegacyCurrency} from '../../lib/markets';
import {ApiError} from '../../lib/api';
import {commitCompleteDraft, deleteCompleteDraft, draftFailure, loadLatestDraft, planCompleteDraft} from '../../lib/cloudDrafts';
import {useProfile} from '../../lib/profile';
import {emptyParty, type SnapshotFields} from '../../lib/snapshotFields';
import {keepDesignFor} from '../clients/profile/clientProfile';
import {startingFields} from './startingFields';
import './review.css';
import {useWorkspaceData} from '../../lib/workspace';
import {DraftFields} from './DraftFields';
import {DraftPdfDownload} from './DraftPdfDownload';
import {privateStorageConfigured, saveDraft} from '../account/privateWorkspace';
import {useDocumentPrint, ShareDialog} from '../share/ShareDialog';
import {useShareAccess} from '../share/shareAccess';
import {useToast} from '../../components/ui/Toast';
import {type PaperLine} from './InvoicePaper';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {usePremiumDesigns,useSubscription} from '../../lib/entitlement';
import {DesignedPaper} from '../design/DesignedPaper';
import {invoiceMark} from './invoiceMark';
import {SenderDialog} from './SenderDialog';

const TERMS = [0, 7, 14, 30, 60] as const;
const EmailDialog = lazy(() => import('./EmailDialog').then(m => ({default: m.EmailDialog})));
const LineImportDialog = lazy(() => import('./lineImport/LineImportDialog').then(m => ({default: m.LineImportDialog})));

export function lineDetail(line: DraftLine, currency: string): string {
  const price = /^\d+(\.\d{1,4})?$/.test(line.unit_price) ? formatDecimal(currency, line.unit_price) : symbolFor(currency) + (line.unit_price || '0');
  return `${line.quantity || '0'}${line.unit ? ' ' + line.unit : ''} × ${price}${line.tax_inclusive ? ' · price includes tax' : ''}`;
}

export function estimateText(draft: Draft, totals: TotalsState): string {
  const ready = totals.status === 'ready' ? totals.totals : null;
  return ['Vayad draft estimate', draft.clientName ? 'Bill to: ' + draft.clientName : '',
    draft.snapshot?.sender?.name ? 'From: ' + draft.snapshot.sender.name : '',
    draft.snapshot?.reference ? 'Reference: ' + draft.snapshot.reference : '',
    ...draft.lines.map((line, i) => {
      const result = ready?.lines[i];
      const quantity = line.quantity + (line.unit ? ' ' + line.unit : '');
      const detail = ['Item ' + (i + 1) + (line.description ? ' · ' + line.description : ''),
        quantity + ' × ' + draft.currency + ' ' + line.unit_price];
      if (result) {
        if (!/^0(\.0+)?$/.test(result.discount)) detail.push('Discount ' + draft.currency + ' ' + result.discount);
        detail.push((line.tax_inclusive ? 'Included tax ' : 'Tax ') + draft.currency + ' ' + result.tax);
        detail.push('Line total ' + draft.currency + ' ' + result.total);
      }
      return detail.join(' · ');
    }),
    draft.notes,
    ...(draft.snapshot?.custom_fields ? Object.entries(draft.snapshot.custom_fields).map(([name, value]) => name + ': ' + value) : []),
    ready ? `Draft total: ${draft.currency} ${ready.total}` : 'Total not calculated',
    'Draft estimate — not a tax invoice. No payment obligation is created.'].filter(Boolean).join('\n');
}

export function draftPaperLines(draft: Draft, totals: TotalsState): PaperLine[] {
  return draft.lines.map((line, i) => ({
    description: line.description || 'Item ' + (i + 1),
    detail: lineDetail(line, draft.currency),
    amount: totals.status === 'ready' ? totals.totals.lines[i]?.total ?? '' : '',
  }));
}

export function InvoiceEditor({user, clientNames, sellerName, personalBranding, onRecurring}: {
  user: User | null; clientNames: readonly string[]; sellerName: string; personalBranding: boolean; onRecurring: (id: string) => void;
}) {
  const {draft, update, addLine, importLines, replace, saveState, draftLogo, saveDraftSender, assertDraftCurrent} = useDraft();
  const premium = usePremiumDesigns();
  const paid = useSubscription();
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const {capabilities} = useWorkspaceData();
  const {state: profileState} = useProfile();
  const profile = personalBranding && profileState.status === 'ready' ? profileState.profile : null;
  const {template,locked} = catalogTemplateFor(draft,paid);
  const baseFields = draft.snapshot ?? startingFields({profile, sellerName, premium, logo: personalBranding ? profile?.logo || draftLogo || null : null});
  // Apply the current plan to this review and download. Keep the original
  // snapshot intact so a later upgrade can recover its design.
  const presentation = baseFields.presentation;
  const sourceFields: SnapshotFields = presentation && (locked || (!premium && presentation.design))
    ? {...baseFields, presentation: {...presentation, design: null, background: null, catalog_template: null}} : baseFields;
  const fields: SnapshotFields = template ? {...sourceFields, presentation: {
    sender_label: sellerName, tagline: '', ...sourceFields.presentation, design: null, background: null,
    catalog_template: {id: template.id, orientation: template.orientation},
  }} : sourceFields;
  const savedSource = paid && user && capabilities?.complete_drafts_configured && !draft.pendingSave ? draft.cloud?.id : undefined;
  const sellerLogo = useDraftLogoUrl(draft.snapshot ? draft.snapshot.presentation?.logo_png ?? '' : personalBranding ? draftLogo : '');
  const {state: totals, retry} = useDraftTotals(draft);
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const [share, setShare] = useState(false);
  const [emailing, setEmailing] = useState(false);
  // Kept when the sheet closes, so trying again after an unknown result cannot send the same email twice.
  const [sendNumber] = useState<SendNumber>(() => {
    const number = {current: crypto.randomUUID() as string, next: () => (number.current = crypto.randomUUID())};
    return number;
  });
  const [naming, setNaming] = useState(false);
  const due = addDays(draft.issueDate, draft.termsDays);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const money = (value: string | undefined) => value === undefined ? '—' : formatDecimal(draft.currency, value);
  const editingIndex = draft.lines.findIndex(l => l.id === editing);
  const inclusive = draft.lines.some(line => line.tax_inclusive);

  const canEmail = Boolean(paid && user && ready && !draft.legacy && !exceedsSavedPriceLimit(draft) &&
    (capabilities?.invoice_email_configured || capabilities?.mailboxes_configured));

  function finalize() {
    if (invoiceMark(fields)) setReview(true); else setNaming(true);
  }
  /** Kept for later invoices too. A draft that already has its own sender details gets the name there. */
  function nameSender(name: string) {
    saveDraftSender(name);
    const {snapshot} = draft;
    if (snapshot) update({snapshot: {...snapshot, sender: {...(snapshot.sender ?? emptyParty), name},
      ...(snapshot.presentation ? {presentation: {...snapshot.presentation, sender_label: name}} : {})}});
    setNaming(false);
    setReview(true);
  }

  function add() {
    setEditing(addLine());
  }

  return <section className="editor" aria-labelledby="editor-title">
    <div className="page-back"><BackButton label={backLabel({view: 'invoices'})} onClick={() => goBack({view: 'invoices'})}/></div>
    <PageHeader title={draft.cloud ? "Saved draft" : "New invoice"} subtitle={<span role="status" className="draft-save-state">
      {saveState === 'saved' ? <DispatchMark mode="fold"/> : saveState === 'saving' ? <DispatchMark mode="plane"/> : null}
      Draft · {saveState === 'saving' ? 'Saving…' : saveState === 'unavailable' ? 'Not saved on this device' : 'Changes saved locally'}</span>}/>
    <h2 id="editor-title" className="visually-hidden">Invoice draft</h2>
    {draft.legacy && <p className="card panel-card">This older record contains only the currency, quantities and prices. Review and complete its missing details before saving a new draft.</p>}
    <div className="editor-grid">
      <div className="editor-form">
        {locked && <p className="field-hint">Standard replaces the previous design for this Free download. Your original draft stays intact.</p>}
        {template && <p className="field-hint">{template.name} · {template.orientation === 'portrait' ? 'Portrait' : 'Landscape'}</p>}
        <button type="button" className="card bill-to" onClick={() => setDetails(true)}>
          {/* The accessible name is the visible text (WCAG 2.5.3), introduced as "Invoice details". */}
          <span className="bill-to-text">
            <span className="visually-hidden">Invoice details: bill to </span>
            <small aria-hidden="true">BILL TO</small>
            <strong>{draft.clientName || 'Add a client'}</strong>
            <span>{draft.currency} · {termsLabel(draft.termsDays)} · Due {formatDate(due, 'short')}</span>
          </span>
          <Icon as={Pencil} size={17}/>
        </button>

        <section aria-labelledby="lines-title" className="lines-block">
          <h2 id="lines-title" className="block-title">Line items</h2>
          <ul className="card list-card lines">
            {draft.lines.map((line, index) => <li key={line.id} className="row-item">
              <button type="button" className="row" onClick={() => setEditing(line.id)}>
                <span className="row-icon"><Icon as={FileText} size={17}/></span>
                {/* Accessible name = "Edit line N:" + the visible text (WCAG 2.5.3). */}
                <span className="row-main"><span className="visually-hidden">Edit line {index + 1}: </span><strong>{line.description || 'Item ' + (index + 1)}</strong><small>{lineDetail(line, draft.currency)}{line.discount_percent !== '0' ? ` · −${line.discount_percent}%` : ''}{line.tax_percent !== '0' ? ` · tax ${line.tax_percent}%` : ''}</small></span>
                <span className="row-end"><strong className="amount">{ready ? money(ready.lines[index]?.total) : '—'}</strong></span>
              </button>
            </li>)}
          </ul>
          <div className="line-actions">
            <button type="button" className="button dashed" onClick={add} disabled={draft.lines.length >= 50}><Icon as={Plus} size={18}/>Add line item</button>
            <button type="button" className="button secondary import" onClick={() => setImporting(true)} disabled={importRoom(draft.lines) <= 0}
              aria-haspopup="dialog" aria-label="Import line items from a spreadsheet"><Icon as={FileSpreadsheet} size={18}/><span>Import</span></button>
          </div>
          {importing && <Suspense fallback={null}><LineImportDialog currency={draft.currency} room={importRoom(draft.lines)} onClose={() => setImporting(false)}
            current={draft} replacing={!isBlankDraftLine(draft.lines) || !!draft.clientName.trim()}
            onCreate={invoice => {
              if (!isDraftCurrency(invoice.currency)) return;
              // NasrinAI drafts the whole invoice from the sheet; the person reviewed every field first.
              // A new invoice from the sheet: the previous client's details and the saved cloud draft it
              // was editing must not carry over (the earlier cloud draft stays saved as it was).
              const {cloud: _cloud, pendingSave: _pending, draftOrigin: _origin, legacy: _legacy, snapshot, ...kept} = draft;
              replace({...kept, ...(snapshot ? {snapshot: {...snapshot, customer: null, draft_number: null, reference: null}} : {}), clientName: invoice.clientName, currency: invoice.currency, issueDate: invoice.issueDate,
                termsDays: invoice.termsDays, printedTerms: termsLabel(invoice.termsDays), notes: invoice.notes,
                lines: invoice.lines.map((line, id) => ({...line, id, unit_price: priceAtCurrencyPrecision(line.unit_price, invoice.currency)}))});
              toast(`Invoice drafted with ${invoice.lines.length} ${invoice.lines.length === 1 ? 'item' : 'items'}`, 'success');
            }}
            onImport={lines => { const added = Math.min(lines.length, importRoom(draft.lines)); importLines(lines); toast(`Added ${added} ${added === 1 ? 'line item' : 'line items'}`, 'success'); }}/></Suspense>}
        </section>

        <div className="card summary">
          <dl>
            <div><dt>{inclusive ? 'Quoted subtotal' : 'Subtotal'}</dt><dd>{money(ready?.subtotal)}</dd></div>
            {ready && !/^0(\.0+)?$/.test(ready.discount_total) && <div><dt>Discounts</dt><dd>−{money(ready.discount_total)}</dd></div>}
            {inclusive && <div><dt>Subtotal before tax</dt><dd>{money(ready?.taxable_total)}</dd></div>}
            <div><dt>{inclusive ? 'Tax (included where marked)' : 'Tax'}</dt><dd>{ready ? money(ready.tax_total) : '—'}</dd></div>
            <div className="summary-total"><dt>Draft total</dt><dd data-testid="quote-total" aria-live="polite">{ready ? money(ready.total) : totals.status === 'loading' ? 'Calculating…' : 'Not calculated'}</dd></div>
          </dl>
          {totals.status === 'invalid' && <p role="alert" className="inline-error">{totals.message}</p>}
          {totals.status === 'error' && <p role="alert" className="inline-error">{totals.message} <button type="button" className="link-button" onClick={retry}>Retry</button></p>}
        </div>
        {/* Follow-up scheduling works for every draft; the label names the design the invoice uses. */}
        {paid && <InvoiceSchedule draft={draft} due={due} templateName={template?.name ?? fields.presentation?.design?.name ?? 'Standard design'}
          {...(savedSource ? {onRecurring: () => onRecurring(savedSource)} : {})}/>}
        <button type="button" className="button primary block" disabled={!ready} onClick={finalize}>Review &amp; finalize</button>
        {paid && user && draft.cloud && capabilities?.draft_privacy_configured === true && !ready &&
          <button type="button" className="button secondary block" onClick={() => setReview(true)}>Manage saved draft</button>}
        <p className="fine-print">Draft estimate only. Vayad calculates totals online.</p>
      </div>

      <aside className="editor-preview desk-only-block" aria-label="Live preview">
        <div className="card preview-card">
          <p className="block-title">Live preview</p>
          <DesignedPaper source={draft} fields={fields} branded={personalBranding} number="DRAFT" status="" seller={sellerName} logo={sellerLogo} client={draft.clientName} currency={draft.currency}
            issueDate={draft.issueDate} dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null}
            discount={ready?.discount_total ?? null} beforeTax={inclusive ? ready?.taxable_total ?? null : null} tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
        </div>
      </aside>
    </div>

    <DetailsDialog open={details} onClose={() => setDetails(false)} clientNames={clientNames} due={due} fields={fields} extended={!!template || capabilities?.complete_drafts_configured === true || Boolean(draft.snapshot)}/>
    {editingIndex >= 0 && <LineDialog index={editingIndex} onClose={() => setEditing(null)} total={ready?.lines[editingIndex]?.total} totals={totals}/>}
    {naming && <SenderDialog onClose={() => setNaming(false)} onName={nameSender} {...(personalBranding ? {onLogo: () => navigate({view: 'welcome'})} : {})}/>}
    <ReviewDialog open={review} onClose={() => setReview(false)} draft={draft} totals={totals} user={user} sellerName={sellerName} sellerLogo={sellerLogo} branded={personalBranding} due={due}
      fields={fields} completeEnabled={paid && capabilities?.complete_drafts_configured === true}
      legacyEnabled={paid && capabilities !== null && capabilities.complete_drafts_configured !== true}
      privacyEnabled={paid && capabilities?.draft_privacy_configured === true}
      onShare={() => { setReview(false); setShare(true); }}/>
    {paid && <ShareDialog documentVersion={draft} assertDocument={assertDraftCurrent} open={share} onClose={() => setShare(false)} fileName="draft-estimate" subtitle={(draft.clientName || 'No client') + ' · Draft estimate'}
      subject="Draft estimate" text={estimateText(draft, totals)}
      draftDownload={user && ready && !draft.legacy && <DraftPdfDownload owner={user.id} draft={draft} fields={fields}/>}
      {...(canEmail ? {onEmail: () => { setShare(false); setEmailing(true); }} : {})}/>}
    {canEmail && emailing && <Suspense fallback={null}><EmailDialog draft={draft} fields={fields} number={sendNumber} assertDocument={assertDraftCurrent}
      onClose={() => setEmailing(false)} onSent={() => { setEmailing(false); sendNumber.next(); }}
      onConnect={() => { setEmailing(false); navigate({view: 'settings', section: 'connected'}); }}/></Suspense>}
  </section>;
}

function DetailsDialog({open, onClose, clientNames, due, fields, extended}: {
  open: boolean; onClose: () => void; clientNames: readonly string[]; due: string; fields: SnapshotFields; extended: boolean;
}) {
  const {draft, update, remember} = useDraft();
  function changeCurrency(currency: string) {
    if (!isDraftCurrency(currency)) return;
    const digits = currencyDigits(currency) ?? 2;
    const zero = digits ? '0.' + '0'.repeat(digits) : '0';
    remember({...draft, currency, lines: draft.lines.map(line => ({
      ...line, unit_price: /^0(?:\.0+)?$/.test(line.unit_price) ? zero : priceAtCurrencyPrecision(line.unit_price, currency),
    }))});
  }
  const listId = useId();
  return <Dialog open={open} onClose={onClose} title="Invoice details" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Bill to</span>
        <input value={draft.clientName} onChange={e => update({clientName: e.target.value.slice(0, 120)})} list={listId} placeholder="Client or company name" autoComplete="organization"/>
        <datalist id={listId}>{clientNames.map(name => <option key={name} value={name}/>)}</datalist>
      </label>
      <div className="field-row two">
        <label className="field"><span className="field-label">Currency</span>
          <select value={draft.currency} onChange={e => changeCurrency(e.target.value)}>
            {currencies.filter(c => c.minor_units !== null).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">Payment terms</span>
          <select value={draft.termsDays} onChange={e => {
            const days = TERMS.find(t => t === Number(e.target.value));
            if (days !== undefined) update({termsDays: days, printedTerms: termsLabel(days)});
          }}>{TERMS.map(t => <option key={t} value={t}>{termsLabel(t)}</option>)}</select>
        </label>
      </div>
      <label className="field"><span className="field-label">Issue date</span>
        <input type="date" value={draft.issueDate} required onChange={e => e.target.value && update({issueDate: e.target.value})}/>
      </label>
      <p className="field-hint">Due {formatDate(due)}</p>
      <label className="field"><span className="field-label">Notes and terms (optional)</span>
        <textarea rows={3} value={draft.notes} maxLength={1000} onChange={e => update({notes: e.target.value})} placeholder="Bank details, thank-you note or terms"/>
      </label>
      {extended && <DraftFields fields={fields} onChange={snapshot => update({snapshot})}/>}
    </div>
  </Dialog>;
}

function LineDialog({index, onClose, total, totals}: {index: number; onClose: () => void; total: string | undefined; totals: TotalsState}) {
  const {draft, updateLine, removeLine} = useDraft();
  const line = draft.lines[index];
  if (!line) return null;
  const n = index + 1;
  const change = (patch: Partial<Omit<DraftLine, 'id'>>) => updateLine(line.id, patch);
  return <Dialog open onClose={onClose} title={'Line item ' + n} size="sm"
    footer={<div className="button-row stretch">
      {draft.lines.length > 1 && <button type="button" className="button danger" aria-label={'Remove line ' + n} onClick={() => { removeLine(line.id); onClose(); }}><Icon as={Trash} size={17}/>Remove</button>}
      <button type="button" className="button primary" onClick={onClose}>Done</button>
    </div>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Description</span><input aria-label={'Description ' + n} value={line.description} maxLength={200} placeholder="What did you provide?" onChange={e => change({description: e.target.value})}/></label>
      <div className="field-row two">
        <label className="field"><span className="field-label">Quantity</span><input aria-label={'Quantity ' + n} inputMode="decimal" value={line.quantity} onChange={e => change({quantity: draftNumber(e.target.value)})}/></label>
        <label className="field"><span className="field-label">Unit</span><input aria-label={'Unit ' + n} maxLength={16} placeholder="hr, pc, day" value={line.unit} onChange={e => change({unit: e.target.value})}/></label>
      </div>
      <label className="field"><span className="field-label">Unit price ({draft.currency})</span><input aria-label={'Unit price ' + n} inputMode="decimal" value={line.unit_price} onChange={e => change({unit_price: draftNumber(e.target.value)})}/></label>
      <div className="field-row two">
        <label className="field"><span className="field-label">Discount %</span><input aria-label={'Discount % ' + n} inputMode="decimal" value={line.discount_percent} onChange={e => change({discount_percent: draftNumber(e.target.value)})}/></label>
        <label className="field"><span className="field-label">Tax %</span><input aria-label={'Tax % ' + n} inputMode="decimal" value={line.tax_percent} onChange={e => change({tax_percent: draftNumber(e.target.value)})}/></label>
      </div>
      <details className="draft-extra">
        <summary>Fixed discount and inclusive tax</summary>
        <div className="form-stack">
          <label className="field"><span className="field-label">Fixed discount ({draft.currency})</span>
            <input inputMode="decimal" value={line.discount_amount ?? ''} onChange={e => change({discount_amount: draftNumber(e.target.value)})}/>
          </label>
          <SwitchRow label="Price includes tax" checked={line.tax_inclusive === true} onChange={tax_inclusive => change({tax_inclusive})}/>
        </div>
      </details>
      {[line.quantity, line.unit_price, line.discount_percent, line.tax_percent, line.discount_amount].includes('…') &&
        <p className="field-hint" role="alert">Number too long. Replace the … with a shorter number.</p>}
      <div className="line-total-row" aria-live="polite"><span>Line total</span><strong className="amount">{total !== undefined ? formatDecimal(draft.currency, total) : totals.status === 'loading' ? 'Calculating…' : '—'}</strong></div>
      {totals.status === 'invalid' && <p role="alert" className="inline-error">{totals.message}</p>}
    </div>
  </Dialog>;
}

/** Preview a competing revision without writing over the account's only device copy. */
function RevisionChoice({latest, choose}: {latest: Draft; choose: (source: 'local' | 'latest') => void}) {
  const {state: totals, retry} = useDraftTotals(latest);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return <>
    <h3 ref={heading} tabIndex={-1}>Latest workspace revision</h3>
    <p className="field-hint">Restore your edits to review them before saving a new revision. Replacing them discards your local changes.</p>
    <DesignedPaper source={latest} branded number="DRAFT" status="" seller="Your business" client={latest.clientName}
      currency={latest.currency} issueDate={latest.issueDate} dueDate={addDays(latest.issueDate, latest.termsDays)}
      lines={draftPaperLines(latest, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
      beforeTax={latest.lines.some(line => line.tax_inclusive) ? ready?.taxable_total ?? null : null}
      tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
    {totals.status === 'loading' && <p role="status">Checking totals…</p>}
    {(totals.status === 'error' || totals.status === 'invalid') && <p role="alert" className="inline-error">{totals.message}
      {totals.status === 'error' && <button type="button" className="link-button" onClick={retry}>Retry</button>}</p>}
    <div className="button-row stretch">
      <button type="button" className="button primary" onClick={() => choose('local')}>Restore my edits</button>
      <button type="button" className="button secondary" onClick={() => choose('latest')}>Replace with latest revision</button>
    </div>
  </>;
}

function ReviewDialog({open, onClose, draft, totals, user, sellerName, sellerLogo, branded, due, onShare, fields, completeEnabled, legacyEnabled, privacyEnabled}: {
  open: boolean; onClose: () => void; draft: Draft; totals: TotalsState; user: User | null; sellerName: string;
  sellerLogo: string | null; branded: boolean; due: string; onShare: () => void;
  fields: SnapshotFields; completeEnabled: boolean; legacyEnabled: boolean; privacyEnabled: boolean;
}) {
  const {remember, replace, forgetCurrentDraft, assertDraftCurrent} = useDraft();
  const printDocument = useDocumentPrint(draft);
  const paid = useSubscription();
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [revisionNotice, setRevisionNotice] = useState('');
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (revisionNotice) notice.current?.focus(); }, [revisionNotice]);
  const [comparison, setComparison] = useState<{owner: string; original: Draft; latest: Draft} | null>(null);
  const [saved, setSaved] = useState(false);
  const toast = useToast();
  const id = useRef(crypto.randomUUID());
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), [user?.id]);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const aboveLimit = exceedsSavedPriceLimit(draft);
  const legacySave = legacyEnabled && !draft.cloud && !draft.pendingSave && isLegacyCurrency(draft.currency);
  const inclusive = draft.lines.some(line => line.tax_inclusive);
  const designFor = completeEnabled && !fields.presentation?.catalog_template ? draft.clientName.trim() : '';
  const cancelConfirmation = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirmDelete) cancelConfirmation.current?.focus(); }, [confirmDelete]);
  const close = () => { setStatus(''); setRevisionNotice(''); setConfirmDelete(false); setComparison(null); setConflict(false); setSaved(false); print.clearMessage(); onClose(); };
  const print = useShareAccess({open, version: draft, assertDocument: assertDraftCurrent, onStale: () => close()});

  function chooseRevision(source: 'local' | 'latest') {
    if (!comparison || comparison.owner !== user?.id || comparison.original !== draft || !comparison.latest.cloud) return;
    const {latest} = comparison;
    if (source === 'local') {
      // A rejected request belongs to the old predecessor. Only an explicit new save
      // may create a successor to the revision the person just reviewed.
      const {pendingSave: _pending, ...edits} = draft;
      const stored = remember({...edits, cloud: comparison.latest.cloud});
      setRevisionNotice(stored ? 'Edits restored on this device. Review them before saving a new revision.'
        : 'Edits restored in this tab only. Device storage is unavailable.');
    } else {
      replace(latest);
      setRevisionNotice('Latest saved revision opened. Review it before making changes.');
    }
    setStatus('');
    setComparison(null);
    setConflict(false);
  }

  /** Saving also makes this design the client's default (owner direction). The draft is safe either way. */
  async function keepForClient(owner: string, signal: AbortSignal): Promise<string> {
    if (!designFor) return '';
    const {design = null, background = null} = fields.presentation ?? {};
    try {
      const {name} = await keepDesignFor(owner, {client_name: designFor, client_email: fields.customer?.email ?? '', design: {design, background}}, signal);
      return `New invoices for ${name} start with this design.`;
    } catch {
      return `The design could not be set as the default for ${designFor}.`;
    }
  }

  async function run(action: 'save' | 'delete' | 'reload') {
    if (!user || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setSaved(false);
    setRevisionNotice('');
    setStatus(action === 'delete' ? 'Deleting…' : action === 'reload' ? 'Opening latest revision…' : 'Saving…');
    let working = draft;
    try {
      if (action === 'delete' && draft.cloud) {
        await deleteCompleteDraft(user.id, draft.cloud.id, controller.signal);
        if (controller.signal.aborted) return;
        const removed = forgetCurrentDraft();
        close();
        toast(removed ? 'Cloud draft deleted' : 'Cloud draft deleted. This browser could not erase the device copy.', removed ? 'success' : 'error');
      } else if (action === 'reload' && draft.cloud) {
        const latest = await loadLatestDraft(user.id, draft.cloud.id, controller.signal);
        if (!latest?.cloud) throw new ApiError('Draft unavailable.', 404);
        if (controller.signal.aborted) return;
        setComparison({owner: user.id, original: draft, latest});
      } else if (action === 'save' && completeEnabled) {
        working = {...draft, draftOrigin: draft.draftOrigin ?? crypto.randomUUID(), snapshot: fields};
        if (working.pendingSave) {
          if (!remember(working)) throw new ApiError('Device storage is unavailable. A cloud save cannot safely be retried.', 507);
          working = await commitCompleteDraft(user.id, working, working.pendingSave, controller.signal);
          if (controller.signal.aborted) return;
          remember(working);
        }
        const pendingSave = await planCompleteDraft(user.id, working, fields);
        if (controller.signal.aborted) return;
        if (pendingSave) {
          working = {...working, pendingSave};
          if (!remember(working)) throw new ApiError('Device storage is unavailable. A cloud save cannot safely be retried.', 507);
          working = await commitCompleteDraft(user.id, working, pendingSave, controller.signal);
          if (controller.signal.aborted) return;
          remember(working);
        }
        setSaved(true);
        setStatus('Draft saved to your workspace. ' + await keepForClient(user.id, controller.signal));
      } else if (action === 'save' && legacySave) {
        await saveDraft(user.id, id.current, draft, controller.signal);
        if (controller.signal.aborted) return;
        setStatus('Draft saved to your workspace');
        id.current = crypto.randomUUID();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (action === 'save' && error instanceof ApiError && [413, 422].includes(error.status) && working.pendingSave) {
        const {pendingSave: _pending, ...editable} = working;
        remember(editable);
      }
      if (action !== 'reload') setConflict(error instanceof ApiError && error.status === 409 && Boolean(working.cloud));
      setConfirmDelete(false);
      setStatus(error instanceof ApiError && error.status === 507 ? error.message
        : completeEnabled ? draftFailure(error) : 'Save failed. Try again.');
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  if (comparison && comparison.owner === user?.id && comparison.original === draft) {
    return <Dialog open={open} onClose={close} title="Review draft" size="lg">
      <RevisionChoice latest={comparison.latest} choose={chooseRevision}/>
    </Dialog>;
  }
  const canSave = Boolean(user && privateStorageConfigured && (completeEnabled || legacySave));
  const note = !paid ? 'Draft only. Numbered invoice issuance is unavailable.'
    : user && legacySave ? 'This workspace saves only currency, quantities and prices. Your other details stay on this device.'
    : user && !completeEnabled ? 'Complete cloud storage is unavailable. Keep working on this device or export a draft backup in Settings.'
    : canSave && designFor && !saved ? `Saving also makes this design the default for ${designFor}.`
    : 'Draft estimate. Numbered invoice issuance is unavailable.';
  const result = print.message || (revisionNotice ? '' : status);
  // Everything fits one screen: the page takes the room that is left, and only a long page scrolls inside its frame.
  return <Dialog open={open} onClose={close} title="Review draft" busy={saving} size="lg">
    <div className="review">
      {revisionNotice && <p tabIndex={-1} ref={notice} role="status" className="field-hint">{revisionNotice}</p>}
      <div className="review-paper" role="group" aria-label="Estimate preview" tabIndex={0}>
        <DesignedPaper source={draft} fields={fields} branded={branded} number="DRAFT" status="" seller={sellerName} logo={sellerLogo} client={draft.clientName} currency={draft.currency} issueDate={draft.issueDate}
          dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
          beforeTax={inclusive ? ready?.taxable_total ?? null : null} tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
      </div>
      {aboveLimit && <p role="status" className="field-hint">Cloud saves and draft PDFs require unit prices below 10,000,000. Your estimate still shows the full amount.</p>}
      {confirmDelete ? <div className="review-confirm">
        <p>Delete this draft and its earlier revisions? This also cancels their schedules. Separate copies stay available.</p>
        <div className="button-row stretch">
          <button type="button" ref={cancelConfirmation} className="button secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>Keep current draft</button>
          <button type="button" className="button danger" disabled={saving} onClick={() => void run('delete')}>Confirm deletion</button>
        </div>
      </div> : <div className="review-actions">
        {!paid && user && ready && <DraftPdfDownload primary owner={user.id} draft={draft} fields={fields}/>}
        {canSave && <button type="button" className="button secondary" aria-label={saved ? 'Saved to workspace' : 'Save private draft'}
          disabled={saving || saved || !ready || aboveLimit || conflict} onClick={() => void run('save')}>
          <Icon as={saved ? Check : CloudUpload} size={18}/>{saved ? 'Saved' : 'Save'}</button>}
        {paid && <button type="button" className="button secondary review-print" aria-label="Print estimate" title="Print" disabled={saving || !ready} aria-disabled={print.checking}
          onClick={() => void print.printWith(() => printDocument(draft.snapshot?.draft_number?.trim() || 'draft-estimate', close))}><Icon as={Printer} size={19}/></button>}
        {paid && <button type="button" className="button primary" aria-label="Share estimate" disabled={saving || !ready} onClick={onShare}><Icon as={Share2} size={18}/>Share</button>}
      </div>}
      {conflict && <button type="button" className="button secondary block" disabled={saving} onClick={() => void run('reload')}>Review latest revision</button>}
      <div role="status" className="review-status" data-saved={saved || undefined}>{result}</div>
      {!result && !confirmDelete && <p className="fine-print">{note}</p>}
      {user && draft.cloud && privacyEnabled && !conflict && !confirmDelete && <button type="button" className="link-button danger review-delete"
        disabled={saving} onClick={() => setConfirmDelete(true)}>Delete cloud draft</button>}
    </div>
  </Dialog>;
}
