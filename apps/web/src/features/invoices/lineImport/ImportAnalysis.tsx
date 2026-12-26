import {useMemo, useState, type ReactNode} from 'react';
import {AlertTriangle, CheckCircle2, Info, ShieldCheck} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {Icon} from '../../../components/ui/primitives';
import {termsLabel, useDraftTotals, type Draft} from '../../../lib/draft';
import {formatDate, formatDecimal} from '../../../lib/format';
import {currencies, isDraftCurrency} from '../../../lib/markets';
import {analyzeSheet, sameAmount, TERMS_DAYS, type TermsDays} from './analyze';
import type {ImportedLine} from './table';

/** What "Create invoice" hands to the editor. */
export interface DraftedInvoice {
  clientName: string; currency: string; issueDate: string; termsDays: TermsDays; notes: string; lines: ImportedLine[];
}

type Tone = 'positive' | 'warning' | 'info';
const TONE_ICON = {positive: CheckCircle2, warning: AlertTriangle, info: Info} as const;

function Finding({tone, children}: {tone: Tone; children: ReactNode}) {
  return <li className={'finding is-' + tone}><Icon as={TONE_ICON[tone]} size={16}/><span>{children}</span></li>;
}

/**
 * NasrinAI reads the chosen sheet on this device: invoice details around the table, data checks,
 * and a totals check against the Vayad service. The person reviews every field before creating.
 */
export function ImportAnalysis({rows, start, lines, skipped, unitPriceColumn, source, current, replacing, back, onClose, onCreate}: {
  rows: readonly string[][]; start: number; lines: readonly ImportedLine[]; skipped: number; unitPriceColumn: number; source: string;
  current: Draft; replacing: boolean; back: ReactNode; onClose: () => void; onCreate: (invoice: DraftedInvoice) => void;
}) {
  const facts = useMemo(() => analyzeSheet(rows, start, lines, unitPriceColumn, isDraftCurrency), [rows, start, lines, unitPriceColumn]);
  const [client, setClient] = useState(facts.client || current.clientName);
  const [currency, setCurrency] = useState(facts.currency || current.currency);
  const [issueDate, setIssueDate] = useState(facts.issueDate || current.issueDate);
  const [termsDays, setTermsDays] = useState<TermsDays>(facts.termsDays ?? (TERMS_DAYS.find(d => d === current.termsDays) ?? 30));
  const [notes, setNotes] = useState(facts.notes || current.notes);

  // Totals come from the Vayad service for exactly the lines that will be created.
  const preview = useMemo<Draft>(() => ({...current, currency, lines: lines.map((line, id) => ({...line, id}))}), [current, currency, lines]);
  const {state: totals} = useDraftTotals(preview);
  const money = (value: string) => formatDecimal(currency, value);

  const totalCheck = (() => {
    if (totals.status === 'loading') return <Finding tone="info">Checking the totals with Vayad…</Finding>;
    if (totals.status !== 'ready') return <Finding tone="warning">Vayad couldn’t total these lines in {currency}. Check the prices after you create the invoice.</Finding>;
    const {total, subtotal} = totals.totals;
    if (facts.sheetTotal) return sameAmount(facts.sheetTotal, total)
      ? <Finding tone="positive">The sheet’s total, {money(facts.sheetTotal)}, matches Vayad’s calculation.</Finding>
      : <Finding tone="warning">The sheet says {money(facts.sheetTotal)}, but these lines total {money(total)}. Check for missing rows or a different tax rate.</Finding>;
    if (facts.sheetSubtotal) return sameAmount(facts.sheetSubtotal, subtotal)
      ? <Finding tone="positive">The sheet’s subtotal, {money(facts.sheetSubtotal)}, matches Vayad’s calculation.</Finding>
      : <Finding tone="warning">The sheet’s subtotal is {money(facts.sheetSubtotal)}, but these lines come to {money(subtotal)}.</Finding>;
    return <Finding tone="info">Vayad totals these lines at {money(total)}. The sheet has no total row to compare.</Finding>;
  })();

  return <Dialog open onClose={onClose} title="NasrinAI analysis" description={source} size="lg"
    footer={<div className="button-row stretch">{back}
      <button type="button" className="button primary" disabled={!lines.length}
        onClick={() => { onCreate({clientName: client.trim(), currency, issueDate, termsDays, notes: notes.trim(), lines: [...lines]}); onClose(); }}>
        Create invoice</button></div>}>
    <div className="form-stack analysis">
      <p className="analysis-privacy"><Icon as={ShieldCheck} size={15}/>Read on this device. Only the line items go to Vayad, to calculate totals; the rest of the sheet stays here.</p>
      <ul className="findings" aria-label="What NasrinAI found">
        <Finding tone="positive">{lines.length} {lines.length === 1 ? 'line item' : 'line items'} ready{skipped ? `, ${skipped} ${skipped === 1 ? 'row' : 'rows'} left out` : ''}.</Finding>
        {totalCheck}
        {facts.client ? <Finding tone="positive">Client found: <strong>{facts.client}</strong>.</Finding>
          : <Finding tone="info">The sheet doesn’t name a client. Add one below.</Finding>}
        {facts.currency && <Finding tone={facts.currencyNote ? 'warning' : 'positive'}>Prices are in {facts.currency}.{facts.currencyNote ? ' ' + facts.currencyNote : ''}</Finding>}
        {!facts.currency && facts.currencyNote && <Finding tone="warning">{facts.currencyNote}</Finding>}
        {facts.issueDate && <Finding tone="positive">Invoice date {formatDate(facts.issueDate)}{facts.termsDays !== null ? ', ' + termsLabel(facts.termsDays).toLowerCase() : ''}.</Finding>}
        {facts.duplicates.map(name => <Finding key={name} tone="warning">“{name}” appears more than once at the same price.</Finding>)}
        {facts.missingDescriptions > 0 && <Finding tone="warning">{facts.missingDescriptions} {facts.missingDescriptions === 1 ? 'line has' : 'lines have'} no description.</Finding>}
        {facts.zeroPrices > 0 && <Finding tone="warning">{facts.zeroPrices} {facts.zeroPrices === 1 ? 'line is' : 'lines are'} priced at zero.</Finding>}
      </ul>

      <div className="analysis-fields">
        <label className="field span-2"><span className="field-label">Bill to</span>
          <input value={client} maxLength={120} placeholder="Client or company name" onChange={e => setClient(e.target.value)}/></label>
        <label className="field"><span className="field-label">Currency</span>
          <select value={currency} onChange={e => setCurrency(e.target.value)}>
            {currencies.filter(c => c.minor_units !== null).map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select></label>
        <label className="field"><span className="field-label">Payment terms</span>
          <select value={termsDays} onChange={e => setTermsDays(TERMS_DAYS.find(d => d === Number(e.target.value)) ?? 30)}>
            {TERMS_DAYS.map(d => <option key={d} value={d}>{termsLabel(d)}</option>)}
          </select></label>
        <label className="field span-2"><span className="field-label">Invoice date</span>
          <input type="date" value={issueDate} required onChange={e => e.target.value && setIssueDate(e.target.value)}/></label>
        <label className="field span-2"><span className="field-label">Notes (optional)</span>
          <textarea rows={2} maxLength={1000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Bank details, thank-you note or terms"/></label>
      </div>
      {totals.status === 'ready' && <p className="analysis-total" role="status">Invoice total <strong>{money(totals.totals.total)}</strong></p>}
      {replacing && <p className="fine-print">Creating the invoice replaces the items and details in your current draft.</p>}
    </div>
  </Dialog>;
}
