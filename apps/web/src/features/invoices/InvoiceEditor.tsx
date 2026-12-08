import {useId, useRef, useState, type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronRight, CloudUpload, FileText, Plus, Printer, Share2, Trash} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, PageHeader, Segmented, Toggle} from '../../components/ui/primitives';
import {addDays, CURRENCIES, termsLabel, useDraft, useDraftTotals, type Draft, type DraftLine, type TotalsState} from '../../lib/draft';
import {priceable, useSettingsCatalog} from '../../lib/catalog';
import {SearchPicker, type PickerOption} from '../../components/ui/SearchPicker';
import {CloudNotice, CloudSaveButton} from '../drafts/CloudStatus';
import {useCloudDraft} from '../drafts/useCloudDraft';
import {formatDate, formatDecimal, symbolFor} from '../../lib/format';
import {privateStorageConfigured, saveDraft} from '../account/privateWorkspace';
import {ShareDialog} from '../share/ShareDialog';
import {useToast} from '../../components/ui/Toast';
import {type PaperLine} from './InvoicePaper';
import {useDraftLogoUrl} from '../../lib/draftLogo';
import {DesignedPaper} from '../design/DesignedPaper';

const TERMS = [0, 7, 14, 30, 60] as const;

export function lineDetail(line: DraftLine, currency: string): string {
  const price = /^\d+(\.\d{1,4})?$/.test(line.unit_price) ? formatDecimal(currency, line.unit_price) : symbolFor(currency) + (line.unit_price || '0');
  return `${line.quantity || '0'}${line.unit ? ' ' + line.unit : ''} × ${price}${line.tax_inclusive ? ' incl. tax' : ''}`;
}

const hasValue = (value: string) => value.trim() !== '' && !/^0*(\.0*)?$/.test(value.trim());
/** Discount and tax as typed, for the line summary (the amounts themselves come from the service). */
function lineAdjustments(line: DraftLine, currency: string): string {
  const discount = hasValue(line.discount_amount) ? ` · −${formatDecimal(currency, line.discount_amount)}`
    : hasValue(line.discount_percent) ? ` · −${line.discount_percent}%` : '';
  return discount + (hasValue(line.tax_percent) ? ` · tax ${line.tax_percent}%` : '');
}

export function estimateText(draft: Draft, totals: TotalsState): string {
  const ready = totals.status === 'ready' ? totals.totals : null;
  return ['Vayad draft estimate', draft.clientName ? 'Bill to: ' + draft.clientName : '',
    ...draft.lines.map((line, i) => `Item ${i + 1}: ${line.description || 'Item ' + (i + 1)} — ${line.quantity} × ${draft.currency} ${line.unit_price}` +
      (ready ? ` = ${draft.currency} ${ready.lines[i]?.total ?? ''}` : '')),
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

export function InvoiceEditor({user, clientNames, sellerName, personalBranding, onSignIn}: {
  user: User | null; clientNames: readonly string[]; sellerName: string; personalBranding: boolean; onSignIn: () => void;
}) {
  const {draft, addLine, saveState, draftLogo} = useDraft();
  const cloud = useCloudDraft(user?.id ?? null, personalBranding);
  const cloudEnabled = cloud.view.kind !== 'off';
  const number = draft.draftNumber.trim() || 'DRAFT';
  const sellerLogo = useDraftLogoUrl(personalBranding ? draftLogo : '');
  const {state: totals, retry} = useDraftTotals(draft);
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const [share, setShare] = useState(false);
  const due = addDays(draft.issueDate, draft.termsDays);
  const ready = totals.status === 'ready' ? totals.totals : null;
  const money = (value: string | undefined) => value === undefined ? '—' : formatDecimal(draft.currency, value);
  const editingIndex = draft.lines.findIndex(l => l.id === editing);
  const zeroTax = ready ? /^0(\.0+)?$/.test(ready.tax_total) : false;

  function add() {
    setEditing(addLine());
  }

  return <section className="editor" aria-labelledby="editor-title">
    <PageHeader title={draft.cloud ? 'Invoice draft' : 'New invoice'} action={<CloudSaveButton cloud={cloud}/>}
      subtitle={<span role="status">Draft · {saveState === 'saving' ? 'Saving…' : saveState === 'unavailable' ? 'Not saved on this device' : 'Changes saved on this device'}</span>}/>
    <h2 id="editor-title" className="visually-hidden">Invoice draft</h2>
    <CloudNotice cloud={cloud} onSignIn={onSignIn}/>
    <div className="editor-grid">
      <div className="editor-form">
        <button type="button" className="card bill-to" onClick={() => setDetails(true)} aria-label={`Invoice details: bill to ${draft.clientName || 'no client'}, ${draft.currency}, ${termsLabel(draft.termsDays)}`}>
          <span className="bill-to-text">
            <small>BILL TO</small>
            <strong>{draft.clientName || 'Add a client'}</strong>
            <span>{draft.currency} · {termsLabel(draft.termsDays)} · Due {formatDate(due, 'short')}{draft.reference ? ' · Ref ' + draft.reference : ''}</span>
          </span>
          <Icon as={ChevronRight} size={18}/>
        </button>

        <section aria-labelledby="lines-title" className="lines-block">
          <h2 id="lines-title" className="block-title">Line items</h2>
          <ul className="card list-card lines">
            {draft.lines.map((line, index) => <li key={line.id} className="row-item">
              <button type="button" className="row" onClick={() => setEditing(line.id)} aria-label={`Edit line ${index + 1}: ${line.description || 'Item ' + (index + 1)}, ${lineDetail(line, draft.currency)}`}>
                <span className="row-icon"><Icon as={FileText} size={17}/></span>
                <span className="row-main"><strong>{line.description || 'Item ' + (index + 1)}</strong><small>{lineDetail(line, draft.currency)}{lineAdjustments(line, draft.currency)}</small></span>
                <span className="row-end"><strong className="amount">{ready ? money(ready.lines[index]?.total) : '—'}</strong></span>
              </button>
            </li>)}
          </ul>
          <button type="button" className="button dashed" onClick={add} disabled={draft.lines.length >= 50}><Icon as={Plus} size={18}/>Add line item</button>
        </section>

        <div className="card summary">
          <dl>
            <div><dt>Subtotal</dt><dd>{money(ready?.subtotal)}</dd></div>
            {ready && !/^0(\.0+)?$/.test(ready.discount_total) && <div><dt>Discounts</dt><dd>−{money(ready.discount_total)}</dd></div>}
            <div><dt>Tax</dt><dd className={zeroTax ? 'tone-warning' : undefined}>{ready ? (zeroTax ? 'Not configured' : money(ready.tax_total)) : '—'}</dd></div>
            <div className="summary-total"><dt>Draft total</dt><dd data-testid="quote-total" aria-live="polite">{ready ? money(ready.total) : totals.status === 'loading' ? 'Calculating…' : 'Not calculated'}</dd></div>
          </dl>
          {totals.status === 'invalid' && <p role="alert" className="inline-error">{totals.message}</p>}
          {totals.status === 'error' && <p role="alert" className="inline-error">{totals.message} <button type="button" className="link-button" onClick={retry}>Retry</button></p>}
        </div>
        <button type="button" className="button primary block" disabled={!ready} onClick={() => setReview(true)}>Review &amp; finalize</button>
        <p className="fine-print">Totals are calculated by the Vayad service. This is a draft estimate, not an issued invoice.</p>
      </div>

      <aside className="editor-preview desk-only-block" aria-label="Live preview">
        <div className="card preview-card">
          <p className="block-title">Live preview</p>
          <DesignedPaper source={draft} branded={personalBranding} number={number} status="" seller={sellerName} logo={sellerLogo} client={draft.clientName} currency={draft.currency}
            issueDate={draft.issueDate} dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null}
            discount={ready?.discount_total ?? null} tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
        </div>
      </aside>
    </div>

    <DetailsDialog open={details} onClose={() => setDetails(false)} clientNames={clientNames} due={due} cloudEnabled={cloudEnabled}/>
    {editingIndex >= 0 && <LineDialog index={editingIndex} onClose={() => setEditing(null)} total={ready?.lines[editingIndex]?.total} totals={totals}/>}
    <ReviewDialog open={review} onClose={() => setReview(false)} draft={draft} totals={totals} user={user} sellerName={sellerName} sellerLogo={sellerLogo} branded={personalBranding} due={due}
      number={number} cloudSave={cloudEnabled ? <CloudSaveButton cloud={cloud}/> : null} onShare={() => { setReview(false); setShare(true); }}/>
    <ShareDialog open={share} onClose={() => setShare(false)} fileName="draft-estimate" subtitle={(draft.clientName || 'No client') + ' · Draft estimate'}
      subject="Draft estimate" text={estimateText(draft, totals)}/>
  </section>;
}

/** Currencies a draft can use: every priceable catalog currency with complete cloud drafts, PHP/USD/EUR otherwise. */
function useDraftCurrencies(cloudEnabled: boolean, current: string): readonly PickerOption[] | null {
  const {state} = useSettingsCatalog();
  if (!cloudEnabled || state.status !== 'ready') return null;
  return state.catalog.currencies.map(c => ({code: c.code, name: c.name,
    ...(priceable(c) && c.complete_draft_storage ? {} : {disabled: c.code !== current, note: 'Not available for pricing'})}));
}

function DetailsDialog({open, onClose, clientNames, due, cloudEnabled}: {open: boolean; onClose: () => void; clientNames: readonly string[]; due: string; cloudEnabled: boolean}) {
  const {draft, update} = useDraft();
  const listId = useId();
  const currencies = useDraftCurrencies(cloudEnabled && open, draft.currency);
  const custom = Object.entries(draft.carried.custom_fields ?? {});
  return <Dialog open={open} onClose={onClose} title="Invoice details" size="sm" footer={<button type="button" className="button primary block" onClick={onClose}>Done</button>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Bill to</span>
        <input value={draft.clientName} onChange={e => update({clientName: e.target.value.slice(0, 120)})} list={listId} placeholder="Client or company name" autoComplete="organization"/>
        <datalist id={listId}>{clientNames.map(name => <option key={name} value={name}/>)}</datalist>
      </label>
      <label className="field"><span className="field-label">Client email (optional)</span>
        <input type="email" value={draft.customerEmail} maxLength={254} onChange={e => update({customerEmail: e.target.value})} placeholder="billing@client.com" autoComplete="off" inputMode="email"/>
      </label>
      <div className="field-row two">
        {currencies ? <SearchPicker label="Currency" value={draft.currency} options={currencies} placeholder="Search code or name" onChange={currency => update({currency})}/> :
        <label className="field"><span className="field-label">Currency</span>
          <select value={draft.currency} onChange={e => update({currency: CURRENCIES.find(c => c === e.target.value) ?? draft.currency})}>
            {(CURRENCIES.includes(draft.currency) ? CURRENCIES : [draft.currency, ...CURRENCIES]).map(c => <option key={c}>{c}</option>)}</select>
        </label>}
        <label className="field"><span className="field-label">Payment terms</span>
          <select value={draft.termsDays} onChange={e => update({termsDays: TERMS.find(t => t === Number(e.target.value)) ?? draft.termsDays})}>{TERMS.map(t => <option key={t} value={t}>{termsLabel(t)}</option>)}</select>
        </label>
      </div>
      <label className="field"><span className="field-label">Issue date</span>
        <input type="date" value={draft.issueDate} required onChange={e => e.target.value && update({issueDate: e.target.value})}/>
      </label>
      <p className="field-hint">Due {formatDate(due)}</p>
      <div className="field-row two">
        <label className="field"><span className="field-label">Draft number (optional)</span>
          <input value={draft.draftNumber} maxLength={80} onChange={e => update({draftNumber: e.target.value})} placeholder="DRAFT-041" autoComplete="off"/>
        </label>
        <label className="field"><span className="field-label">Reference / PO (optional)</span>
          <input value={draft.reference} maxLength={80} onChange={e => update({reference: e.target.value})} placeholder="PO-1042" autoComplete="off"/>
        </label>
      </div>
      <label className="field"><span className="field-label">Payment instructions (optional)</span>
        <textarea rows={2} value={draft.paymentInstructions} maxLength={1000} onChange={e => update({paymentInstructions: e.target.value})} placeholder="How your client can pay you"/>
      </label>
      <label className="field"><span className="field-label">Notes (optional)</span>
        <textarea rows={3} value={draft.notes} maxLength={1000} onChange={e => update({notes: e.target.value})} placeholder="Thank-you note or terms"/>
      </label>
      {custom.length > 0 && <dl className="facts custom-facts" aria-label="Additional fields">{custom.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
      <p className="fine-print">Draft numbers and references are your own labels. Issued invoice numbers are assigned by Vayad.</p>
    </div>
  </Dialog>;
}

function LineDialog({index, onClose, total, totals}: {index: number; onClose: () => void; total: string | undefined; totals: TotalsState}) {
  const {draft, updateLine, removeLine} = useDraft();
  const line = draft.lines[index];
  if (!line) return null;
  const n = index + 1;
  const change = (patch: Partial<Omit<DraftLine, 'id'>>) => updateLine(line.id, patch);
  const fixed = line.discount_amount !== '';
  return <Dialog open onClose={onClose} title={'Line item ' + n} size="sm"
    footer={<div className="button-row stretch">
      {draft.lines.length > 1 && <button type="button" className="button danger" aria-label={'Remove line ' + n} onClick={() => { removeLine(line.id); onClose(); }}><Icon as={Trash} size={17}/>Remove</button>}
      <button type="button" className="button primary" onClick={onClose}>Done</button>
    </div>}>
    <div className="form-stack">
      <label className="field"><span className="field-label">Description</span><input aria-label={'Description ' + n} value={line.description} maxLength={200} placeholder="What did you provide?" onChange={e => change({description: e.target.value})}/></label>
      <div className="field-row two">
        <label className="field"><span className="field-label">Quantity</span><input aria-label={'Quantity ' + n} inputMode="decimal" maxLength={10} value={line.quantity} onChange={e => change({quantity: e.target.value})}/></label>
        <label className="field"><span className="field-label">Unit</span><input aria-label={'Unit ' + n} maxLength={16} placeholder="hr, pc, day" value={line.unit} onChange={e => change({unit: e.target.value})}/></label>
      </div>
      <label className="field"><span className="field-label">Unit price ({draft.currency})</span><input aria-label={'Unit price ' + n} inputMode="decimal" maxLength={14} value={line.unit_price} onChange={e => change({unit_price: e.target.value})}/></label>
      <div className="field-row two">
        <div className="field">
          <span className="field-label">Discount</span>
          <Segmented label={'Discount type ' + n} value={fixed ? 'amount' : 'percent'}
            options={[{value: 'percent', label: 'Percent'}, {value: 'amount', label: 'Amount'}]}
            onChange={mode => change(mode === 'amount' ? {discount_amount: line.discount_amount || '0', discount_percent: '0'} : {discount_amount: ''})}/>
          {fixed
            ? <input aria-label={'Discount amount ' + n} inputMode="decimal" maxLength={13} value={line.discount_amount} onChange={e => change({discount_amount: e.target.value})}/>
            : <input aria-label={'Discount % ' + n} inputMode="decimal" maxLength={6} value={line.discount_percent} onChange={e => change({discount_percent: e.target.value})}/>}
        </div>
        <label className="field"><span className="field-label">Tax %</span><input aria-label={'Tax % ' + n} inputMode="decimal" maxLength={6} value={line.tax_percent} onChange={e => change({tax_percent: e.target.value})}/></label>
      </div>
      <div className="switch-row">
        <span><strong>Price includes tax</strong><small>The unit price already contains the tax rate above.</small></span>
        <Toggle label={'Price includes tax ' + n} checked={line.tax_inclusive} onChange={tax_inclusive => change({tax_inclusive})}/>
      </div>
      <div className="line-total-row" aria-live="polite"><span>Line total</span><strong className="amount">{total !== undefined ? formatDecimal(draft.currency, total) : totals.status === 'loading' ? 'Calculating…' : '—'}</strong></div>
      {totals.status === 'invalid' && <p role="alert" className="inline-error">{totals.message}</p>}
    </div>
  </Dialog>;
}

function ReviewDialog({open, onClose, draft, totals, user, sellerName, sellerLogo, branded, due, number, cloudSave, onShare}: {
  open: boolean; onClose: () => void; draft: Draft; totals: TotalsState; user: User | null; sellerName: string;
  sellerLogo: string | null; branded: boolean; due: string; number: string; cloudSave: ReactNode; onShare: () => void;
}) {
  // The older partial save keeps only PHP, USD and EUR amounts.
  const legacySave = !cloudSave && user && privateStorageConfigured && CURRENCIES.includes(draft.currency);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const id = useRef(crypto.randomUUID());
  const ready = totals.status === 'ready' ? totals.totals : null;
  async function save() {
    setSaving(true);
    setStatus('Saving…');
    try {
      await saveDraft(id.current, draft);
      setStatus('');
      toast('Draft saved to your workspace');
      id.current = crypto.randomUUID();
    } catch {
      setStatus('Save failed. Try again.');
    } finally {
      setSaving(false);
    }
  }
  return <Dialog open={open} onClose={() => { setStatus(''); onClose(); }} title="Review draft" busy={saving} size="lg"
    description="Check the details below. Issuing numbered invoices isn't enabled yet, so this stays a draft estimate.">
    <DesignedPaper source={draft} branded={branded} number={number} status="" seller={sellerName} logo={sellerLogo} client={draft.clientName} currency={draft.currency} issueDate={draft.issueDate}
      dueDate={due} lines={draftPaperLines(draft, totals)} subtotal={ready?.subtotal ?? null} discount={ready?.discount_total ?? null}
      tax={ready?.tax_total ?? null} total={ready?.total ?? null} draft/>
    <div className="button-row stretch">
      <button type="button" className="button primary" onClick={onShare}><Icon as={Share2} size={18}/>Share estimate</button>
      <button type="button" className="button secondary" onClick={() => { onClose(); window.setTimeout(() => window.print(), 50); }}><Icon as={Printer} size={18}/>Print estimate</button>
      {cloudSave}
      {legacySave && <button type="button" className="button secondary" disabled={saving} onClick={() => void save()}><Icon as={CloudUpload} size={18}/>Save private draft</button>}
    </div>
    {legacySave && <p className="fine-print">Saved drafts keep currency, quantities and prices. Descriptions and notes stay on this device.</p>}
    {cloudSave && <p className="fine-print">Cloud drafts keep every detail, including your branding as it looks now.</p>}
    <p role="status" className="field-hint">{status}</p>
  </Dialog>;
}
