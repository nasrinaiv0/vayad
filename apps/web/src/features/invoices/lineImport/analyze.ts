/**
 * NasrinAI sheet analysis. Runs on this device: the sheet itself is never uploaded (only the
 * chosen line items are later sent to the Vayad service for totals). It finds invoice details around the line-item table and checks the data; it
 * does no money arithmetic (totals come from the Vayad service) and never guesses an ambiguous date.
 */
import {decimal, looksLikeHeader, TOTAL_ROW, type ImportedLine} from './table';

export const TERMS_DAYS = [0, 7, 14, 30, 60] as const;
export type TermsDays = typeof TERMS_DAYS[number];

export interface SheetFacts {
  /** Row index of the line-item table's header (0 when the sheet has no title rows). */
  start: number;
  client: string;
  currency: string;
  currencyNote: string;
  issueDate: string;
  termsDays: TermsDays | null;
  notes: string;
  /** Exact decimal strings taken from the sheet's own summary rows. */
  sheetSubtotal: string;
  sheetTotal: string;
  duplicates: string[];
  missingDescriptions: number;
  zeroPrices: number;
}

const KEY = {
  client: /^(bill(ed)? to|invoice (to|for)|prepared for|client|customer|company|client name|customer name|sold to)$/,
  issue: /^(invoice date|date|issue date|issued|date issued)$/,
  due: /^(due date|due|payment due|due on)$/,
  terms: /^(terms|payment terms)$/,
  notes: /^(notes?|memo|remarks|comments?)$/,
  currency: /^(currency|ccy)$/,
} as const;
const keyOf = (cell: string) => cell.toLowerCase().replace(/[:：]\s*$/, '').replace(/\s+/g, ' ').trim();

/** The first row, within the opening rows, that reads like the line-item table's column titles. */
export function findTableStart(rows: readonly string[][]): number {
  const limit = Math.min(rows.length, 25);
  for (let i = 0; i < limit; i++) if (looksLikeHeader(rows[i] ?? [])) return i;
  return 0;
}

/** "Label: value" in one cell, or a label cell followed by a value cell. */
function labelled(row: readonly string[]): [string, string] | null {
  const filled = row.filter(Boolean);
  const [first = '', second = ''] = filled;
  const inline = /^([^:：]{2,30})[:：]\s*(.+)$/.exec(first);
  if (filled.length === 1 && inline?.[1] && inline[2]) return [keyOf(inline[1]), inline[2].trim()];
  if (filled.length >= 2 && filled.length <= 3 && first.length <= 30) return [keyOf(first), second];
  return null;
}

/** An unambiguous calendar date as YYYY-MM-DD, or '' when the cell could mean two dates. */
export function isoDate(cell: string): string {
  const value = cell.trim();
  const valid = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y >= 2000 && y <= 2100
      ? date.toISOString().slice(0, 10) : '';
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(value);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  // Excel stores dates as day counts from 1899-12-30.
  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const days = Math.floor(Number(value));
    if (days > 36500 && days < 73000) return new Date(Date.UTC(1899, 11, 30) + days * 86_400_000).toISOString().slice(0, 10);
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = Number(m[3]);
    if (a > 12 && b <= 12) return valid(y, b, a);
    if (b > 12 && a <= 12) return valid(y, a, b);
    return a === b ? valid(y, a, b) : '';
  }
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(value) ?? null;
  if (m) { const mi = months.indexOf((m[2] ?? '').slice(0, 3).toLowerCase()); return mi >= 0 ? valid(Number(m[3]), mi + 1, Number(m[1])) : ''; }
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(value);
  if (m) { const mi = months.indexOf((m[1] ?? '').slice(0, 3).toLowerCase()); return mi >= 0 ? valid(Number(m[3]), mi + 1, Number(m[2])) : ''; }
  return '';
}

// Dollar prefixes are matched whole ("US$" must not read as S$, "CA$" not as A$).
const SYMBOLS: ReadonlyArray<[RegExp, string]> = [
  [/₱|\bPHP\b/i, 'PHP'], [/€|\bEUR\b/i, 'EUR'], [/£|\bGBP\b/i, 'GBP'], [/¥|\bJPY\b/i, 'JPY'], [/₹|\bINR\b/i, 'INR'],
  [/₩|\bKRW\b/i, 'KRW'], [/\bUSD\b|(?<![A-Z])US\$/i, 'USD'], [/\bSGD\b|(?<![A-Z])SG?\$/i, 'SGD'],
  [/\bAUD\b|(?<![A-Z])AU?\$/i, 'AUD'], [/\bCAD\b|(?<![A-Z])CA?\$/i, 'CAD'],
];

function detectCurrency(cells: readonly string[], supported: (code: string) => boolean): {code: string; note: string} {
  const counts = new Map<string, number>();
  for (const cell of cells) {
    const hit = SYMBOLS.find(([pattern]) => pattern.test(cell));
    if (hit) counts.set(hit[1], (counts.get(hit[1]) ?? 0) + 1);
    else if (/\$/.test(cell)) counts.set('$', (counts.get('$') ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0]?.[0];
  if (!top) return {code: '', note: ''};
  if (top === '$') return supported('USD') ? {code: 'USD', note: 'The sheet uses “$” without a country, so US dollars is a guess. Check it.'} : {code: '', note: ''};
  if (!supported(top)) return {code: '', note: `The sheet is in ${top}, which Vayad drafts don’t support yet.`};
  return {code: top, note: ranked.length > 1 ? 'The sheet mixes currencies; the most common one is suggested.' : ''};
}

const TAX_OR_BALANCE = /^(vat|tax|sales tax|gst|balance)/i;
const lastNumber = (row: readonly string[]) => [...row].reverse().map(cell => decimal(cell)).find(value => value !== null) ?? '';

export function analyzeSheet(rows: readonly string[][], start: number, lines: readonly ImportedLine[], unitPriceColumn: number,
  supported: (code: string) => boolean): SheetFacts {
  const facts: SheetFacts = {start, client: '', currency: '', currencyNote: '', issueDate: '', termsDays: null, notes: '',
    sheetSubtotal: '', sheetTotal: '', duplicates: [], missingDescriptions: 0, zeroPrices: 0};
  let dueDate = '';
  const tableRows = new Set<number>();
  rows.forEach((row, index) => {
    if (index > start) {
      const label = (row.find(Boolean) ?? '').toLowerCase();
      if (TOTAL_ROW.test(label)) {
        tableRows.add(index);
        const value = lastNumber(row);
        // Tax rows are not totals, and a balance can already net off payments: only true totals count.
        if (!value || TAX_OR_BALANCE.test(label)) return;
        if (/^sub/.test(label)) facts.sheetSubtotal ||= value;
        else facts.sheetTotal = value; // the last total row (usually the grand total) wins
      }
    }
  });
  rows.forEach((row, index) => {
    if (index === start || tableRows.has(index)) return;
    const pair = labelled(row);
    if (!pair) return;
    const [key, value] = pair;
    if (KEY.client.test(key) && !facts.client) facts.client = value.slice(0, 120);
    else if (KEY.issue.test(key) && !facts.issueDate) facts.issueDate = isoDate(value);
    else if (KEY.due.test(key) && !dueDate) dueDate = isoDate(value);
    else if (KEY.terms.test(key) && facts.termsDays === null) {
      const days = /due on receipt|immediate/i.test(value) ? 0 : Number(/(\d{1,3})/.exec(value)?.[1] ?? NaN);
      facts.termsDays = TERMS_DAYS.find(d => d === days) ?? null;
    } else if (KEY.notes.test(key) && !facts.notes) facts.notes = value.slice(0, 1000);
    else if (KEY.currency.test(key) && !facts.currency) {
      const code = value.trim().toUpperCase();
      if (/^[A-Z]{3}$/.test(code)) {
        if (supported(code)) facts.currency = code;
        else facts.currencyNote = `The sheet is in ${code}, which Vayad drafts don’t support yet.`;
      }
    }
  });
  if (facts.termsDays === null && facts.issueDate && dueDate) {
    const days = Math.round((Date.parse(dueDate) - Date.parse(facts.issueDate)) / 86_400_000);
    facts.termsDays = TERMS_DAYS.find(d => d === days) ?? null;
  }
  if (!facts.currency && !facts.currencyNote) {
    const priceCells = rows.slice(start + 1).map(row => unitPriceColumn >= 0 ? row[unitPriceColumn] ?? '' : row.join(' '));
    const found = detectCurrency(priceCells, supported);
    facts.currency = found.code;
    facts.currencyNote = found.note;
  }
  const seen = new Map<string, number>();
  for (const line of lines) {
    if (!line.description) facts.missingDescriptions++;
    if (/^0(\.0+)?$/.test(line.unit_price)) facts.zeroPrices++;
    const key = (line.description.toLowerCase() + '|' + line.unit_price).trim();
    if (line.description) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  facts.duplicates = [...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key.split('|')[0] ?? '').filter(Boolean);
  return facts;
}

/** Same exact decimal value, written either way ("15500" and "15500.00"). No arithmetic. */
export function sameAmount(a: string, b: string): boolean {
  const left = decimal(a), right = decimal(b);
  return left !== null && left === right;
}
