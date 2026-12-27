/**
 * Pure helpers that turn spreadsheet text into draft line items. Nothing here calculates money:
 * values stay decimal strings and the Vayad service still validates and totals every line.
 */
import {isBetweenThousands} from '../../../lib/amount';
import type {DraftLine} from '../../../lib/draft';
import {isDraftCurrency} from '../../../lib/markets';
import {displayLocale} from '../../../lib/preferences';

export type ImportedLine = Omit<DraftLine, 'id'>;
export type Field = 'description' | 'quantity' | 'unit' | 'unit_price' | 'discount_percent' | 'tax_percent';
/** Column index for each field, or -1 when the file has no such column. */
export type Mapping = Record<Field, number>;
export interface Skipped {row: number; reason: string}
/** One source row and what became of it, in sheet order, for the table preview. */
export type RowOutcome =
  | {row: number; status: 'ready'; line: ImportedLine}
  | {row: number; status: 'skipped'; reason: string; cells: readonly string[]}
  | {row: number; status: 'over-limit'; line: ImportedLine};
export interface ImportResult {lines: ImportedLine[]; skipped: Skipped[]; truncated: number; rows: RowOutcome[]}

export const FIELDS: ReadonlyArray<{field: Field; label: string; required: boolean}> = [
  {field: 'description', label: 'Description', required: false},
  {field: 'quantity', label: 'Quantity', required: false},
  {field: 'unit', label: 'Unit', required: false},
  {field: 'unit_price', label: 'Unit price', required: true},
  {field: 'discount_percent', label: 'Discount %', required: false},
  {field: 'tax_percent', label: 'Tax %', required: false},
];

export const MAX_SOURCE_ROWS = 1000;
/** Summary rows ("Total", "Subtotal", "VAT", "Amount due") report results rather than billed items. */
export const TOTAL_ROW = /^(sub[\s-]?total|(grand |net )?total( amount)?( due| payable)?|balance( due)?|amount (due|payable)|vat|tax|sales tax|gst)\s*(\([^)]*\))?\s*([A-Z]{3})?\s*[:：]?$/i;
/** Labelled invoice details ("Client: Haven Coffee", "Notes"), which belong to the invoice, not a line.
 *  Only a whole label cell matches, so an item such as "Date night package" is still an item. */
export const DETAIL_ROW = /^(bill(ed)? to|invoice (to|for)|prepared for|client|customer|company|invoice date|issue date|date|due date|due|payment terms|terms|notes?|memo|remarks|currency)\s*([:：].*)?$/i;
const MAX_CELL = 400;

/** RFC 4180 parsing with the delimiter guessed from the first line (tab, comma or semicolon). */
export function parseDelimited(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = (['\t', ';', ','] as const)
    .map(d => ({d, count: firstLine.split(d).length}))
    .sort((a, b) => b.count - a.count)[0]?.d ?? ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
      if (rows.length >= MAX_SOURCE_ROWS) return tidy(rows);
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return tidy(rows);
}

/** Trim cells, cap their length, strip control characters and drop rows with nothing in them. */
export function tidy(rows: string[][]): string[][] {
  return rows.slice(0, MAX_SOURCE_ROWS)
    .map(cells => cells.map(cell => cell.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, MAX_CELL)))
    .filter(cells => cells.some(Boolean));
}

const SYNONYMS: Record<Field, RegExp> = {
  description: /^(description|desc|item|items|item name|name|product|service|details|particulars|line item)$/,
  quantity: /^(qty|quantity|quantities|hours|hrs|units|count|no\.? of units|pcs|days)$/,
  unit: /^(unit|units of measure|uom|unit of measure|measure)$/,
  unit_price: /^(unit price|price|rate|unit cost|cost|price each|each|amount|unit rate|price per unit)$/,
  discount_percent: /^(discount|discount %|discount percent|disc|disc %|discount \(%\))$/,
  tax_percent: /^(tax|tax %|tax rate|vat|vat %|gst|gst %|sales tax|tax \(%\))$/,
};

const normalHeader = (cell: string) => cell.toLowerCase().replace(/[_\s]+/g, ' ').replace(/\s*\(.*?\)\s*$/, '').trim();

/** True when the first row reads like column titles rather than a line item. */
export function looksLikeHeader(row: readonly string[]): boolean {
  return row.some(cell => Object.values(SYNONYMS).some(pattern => pattern.test(normalHeader(cell)))) &&
    !row.some(cell => decimal(cell) !== null && cell !== '');
}

/** Guess which column holds each field, from headers when present, else from typical column order. */
export function guessMapping(rows: readonly string[][], hasHeader: boolean): Mapping {
  const mapping: Mapping = {description: -1, quantity: -1, unit: -1, unit_price: -1, discount_percent: -1, tax_percent: -1};
  const width = Math.max(0, ...rows.map(r => r.length));
  if (hasHeader && rows[0]) {
    const used = new Set<number>();
    for (const {field} of FIELDS) {
      const index = rows[0].findIndex((cell, i) => !used.has(i) && SYNONYMS[field].test(normalHeader(cell)));
      if (index >= 0) { mapping[field] = index; used.add(index); }
    }
    return mapping;
  }
  // No headers: the common "Description, Quantity, Price" layout, using the first text and numeric columns.
  const sample = rows.slice(0, 20);
  // A column is numeric when most of its filled cells are numbers; one typo should not hide it.
  const numeric = (i: number) => {
    const filled = sample.filter(r => r[i]);
    return filled.length > 0 && filled.filter(r => decimal(r[i] ?? '') !== null).length / filled.length >= .6;
  };
  const numbers = Array.from({length: width}, (_, i) => i).filter(i => sample.some(r => r[i]) && numeric(i));
  const text = Array.from({length: width}, (_, i) => i).filter(i => !numbers.includes(i));
  mapping.description = text[0] ?? -1;
  if (numbers.length >= 2) { mapping.quantity = numbers[0] ?? -1; mapping.unit_price = numbers[1] ?? -1; }
  else mapping.unit_price = numbers[0] ?? -1;
  return mapping;
}

/**
 * Read a spreadsheet number as an exact, non-negative decimal string, or null. Accepts currency
 * symbols or codes, %, spaces and either thousands style ("1,234.50" and "1.234,50"). Another word beside it,
 * as in "5 mil", is no number.
 */
export function decimal(raw: string, locale = displayLocale()): string | null {
  let value = raw.replace(/[\s  ]/g, '').replace(/^[A-Za-z]{3}(?=[\d.,])|[A-Za-z]{3}$/, word => isDraftCurrency(word.toUpperCase()) ? '' : word).replace(/[%$€£¥₱₹₩₦₫฿₺₴₽¢]/g, '');
  if (value.startsWith('(') || value.startsWith('-')) return null;
  if (!/^[\d.,]+$/.test(value)) return null;
  const lastDot = value.lastIndexOf('.'), lastComma = value.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalMark = lastDot > lastComma ? '.' : ',';
    value = value.split(decimalMark === '.' ? ',' : '.').join('').replace(',', '.');
  } else if (lastComma >= 0) {
    // "1,234" or "1,234,567" are thousands; a single comma with 1-2 digits after it is a decimal mark.
    value = /^\d{1,3}(,\d{3})+$/.test(value) ? value.replace(/,/g, '') : value.split(',').length === 2 && /,\d{1,4}$/.test(value) ? value.replace(',', '.') : '';
  // "15.000" is fifteen thousand where the person's own numbers have a dot between thousands, and 15 anywhere else.
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(value) || (/^[1-9]\d{0,2}\.\d{3}$/.test(value) && isBetweenThousands('.', locale))) value = value.replace(/\./g, '');
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return (whole.replace(/^0+(?=\d)/, '') || '0') + (trimmed ? '.' + trimmed : '');
}

const cellAt = (row: readonly string[], index: number) => index >= 0 ? row[index] ?? '' : '';

/** Build draft lines; rows that cannot become a valid line are listed, never silently guessed. */
export function toLines(rows: readonly string[][], mapping: Mapping, hasHeader: boolean, room: number, firstRow = 1): ImportResult {
  const lines: ImportedLine[] = [];
  const skipped: Skipped[] = [];
  const outcomes: RowOutcome[] = [];
  let truncated = 0;
  rows.slice(hasHeader ? 1 : 0).forEach((row, i) => {
    const rowNumber = i + (hasHeader ? 1 : 0) + firstRow;
    const skip = (reason: string) => { skipped.push({row: rowNumber, reason}); outcomes.push({row: rowNumber, status: 'skipped', reason, cells: row}); };
    const description = cellAt(row, mapping.description).slice(0, 200);
    // Sheets often end with summary rows; those are results, not things being billed.
    if (TOTAL_ROW.test(description || (row.find(Boolean) ?? ''))) {
      skip('summary row (total or tax)');
      return;
    }
    if (DETAIL_ROW.test(description || (row.find(Boolean) ?? ''))) {
      skip('invoice detail, not an item');
      return;
    }
    const priceCell = cellAt(row, mapping.unit_price);
    const price = decimal(priceCell);
    if (price === null) {
      // A total or subtotal row with no description is not a line item; say so plainly.
      skip(priceCell ? `“${priceCell.slice(0, 24)}” is not a price` : 'no unit price');
      return;
    }
    const quantityCell = cellAt(row, mapping.quantity);
    const quantity = quantityCell ? decimal(quantityCell) : '1';
    if (quantity === null || quantity === '0') { skip('quantity must be more than 0'); return; }
    const percent = (field: 'discount_percent' | 'tax_percent', label: string): string | null => {
      const cell = cellAt(row, mapping[field]);
      if (!cell) return '0';
      const value = decimal(cell);
      if (value === null || Number(value) > 100) { skip(`${label} must be 0–100`); return null; }
      return value;
    };
    const discount = percent('discount_percent', 'discount');
    if (discount === null) return;
    const tax = percent('tax_percent', 'tax');
    if (tax === null) return;
    const line: ImportedLine = {description, quantity, unit: cellAt(row, mapping.unit).slice(0, 16), unit_price: price, discount_percent: discount, tax_percent: tax};
    if (lines.length >= room) { truncated++; outcomes.push({row: rowNumber, status: 'over-limit', line}); return; }
    lines.push(line);
    outcomes.push({row: rowNumber, status: 'ready', line});
  });
  return {lines, skipped, truncated, rows: outcomes};
}
