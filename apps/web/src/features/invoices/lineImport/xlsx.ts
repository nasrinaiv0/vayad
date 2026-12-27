/**
 * Reads the first worksheet of an Excel .xlsx file in the browser, with no third-party code.
 * An .xlsx file is a ZIP of XML parts; entries are inflated with the platform DecompressionStream
 * and parsed with DOMParser (which never fetches external entities). Limits on entry count and
 * inflated size stop a crafted file from exhausting memory.
 */
import {MAX_SOURCE_ROWS, tidy} from './table';

const MAX_ENTRIES = 2000;
const MAX_INFLATED = 24 * 1024 * 1024;

/** A problem the person can act on; its message is shown as written. */
export class SpreadsheetError extends Error {
  override name = 'SpreadsheetError';
}

interface Entry {name: string; method: number; offset: number; compressed: number; size: number}

function entries(view: DataView): Map<string, Entry> {
  // The end-of-central-directory record sits in the last 22 bytes plus an optional comment.
  let eocd = -1;
  for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new SpreadsheetError('This is not an Excel workbook (.xlsx).');
  const count = view.getUint16(eocd + 10, true);
  if (count > MAX_ENTRIES) throw new SpreadsheetError('This workbook has too many parts to read.');
  let at = view.getUint32(eocd + 16, true);
  const found = new Map<string, Entry>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (at + 46 > view.byteLength || view.getUint32(at, true) !== 0x02014b50) throw new SpreadsheetError('This workbook is damaged.');
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + at + 46, nameLength));
    found.set(name, {name, method, offset: local, compressed, size});
    at += 46 + nameLength + extra + comment;
  }
  return found;
}

async function read(view: DataView, entry: Entry, budget: {left: number}): Promise<string> {
  if (entry.size > budget.left) throw new SpreadsheetError('This workbook is too large to import here.');
  const local = entry.offset;
  if (view.getUint32(local, true) !== 0x04034b50) throw new SpreadsheetError('This workbook is damaged.');
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const bytes = new Uint8Array(view.buffer, view.byteOffset + start, entry.compressed);
  let data: Uint8Array;
  if (entry.method === 0) data = bytes;
  else if (entry.method === 8) {
    const stream = new Blob([bytes.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      // Do not trust the declared size: stop as soon as the real output passes the budget.
      if (total > budget.left) { await reader.cancel(); throw new SpreadsheetError('This workbook is too large to import here.'); }
      chunks.push(value);
    }
    data = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
  } else throw new SpreadsheetError('This workbook uses compression Vayad cannot read.');
  budget.left -= data.byteLength;
  return new TextDecoder().decode(data);
}

const xml = (text: string) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new SpreadsheetError('This workbook is damaged.');
  return doc;
};
const byTag = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag));
const textOf = (node: Element) => byTag(node, 't').map(t => t.textContent ?? '').join('');

/** Column letters ("C" in "C7") to a zero-based index. */
function columnIndex(reference: string): number {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? '';
  return [...letters].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** Excel stores binary floats; show them the way Excel does (15 significant digits). */
function numberText(raw: string): string {
  const value = Number(raw);
  if (!Number.isFinite(value)) return raw;
  const text = String(Number(value.toPrecision(15)));
  // A number of a workbook is exact. With a fourth decimal, 2.125 is not taken for two thousand where a dot stands between thousands.
  return /^\d{1,3}\.\d{3}$/.test(text) ? text + '0' : text;
}

export async function readFirstSheet(buffer: ArrayBuffer): Promise<{rows: string[][]; sheet: string}> {
  if (typeof DecompressionStream === 'undefined') throw new SpreadsheetError('This browser cannot open Excel files. Save the sheet as CSV instead.');
  const view = new DataView(buffer);
  const parts = entries(view);
  const budget = {left: MAX_INFLATED};
  const part = (name: string) => parts.get(name);
  const workbookEntry = part('xl/workbook.xml');
  if (!workbookEntry) throw new SpreadsheetError('This is not an Excel workbook (.xlsx).');
  const workbook = xml(await read(view, workbookEntry, budget));
  const firstSheet = byTag(workbook, 'sheet')[0];
  const sheetName = firstSheet?.getAttribute('name') ?? 'Sheet1';
  const relationId = firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? firstSheet?.getAttribute('r:id');
  let target = 'xl/worksheets/sheet1.xml';
  const relsEntry = part('xl/_rels/workbook.xml.rels');
  if (relsEntry && relationId) {
    const rel = byTag(xml(await read(view, relsEntry, budget)), 'Relationship').find(r => r.getAttribute('Id') === relationId);
    const path = rel?.getAttribute('Target');
    if (path) target = path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.\//, '');
  }
  const sheetEntry = part(target);
  if (!sheetEntry) throw new SpreadsheetError('The first sheet of this workbook is empty.');
  const sharedEntry = part('xl/sharedStrings.xml');
  const shared = sharedEntry ? byTag(xml(await read(view, sharedEntry, budget)), 'si').map(textOf) : [];
  const sheet = xml(await read(view, sheetEntry, budget));

  const rows: string[][] = [];
  for (const rowNode of byTag(sheet, 'row')) {
    if (rows.length >= MAX_SOURCE_ROWS) break;
    const cells: string[] = [];
    let next = 0;
    for (const cell of byTag(rowNode, 'c')) {
      const ref = cell.getAttribute('r');
      const index = ref ? columnIndex(ref) : next;
      if (index < 0 || index > 200) continue;
      next = index + 1;
      const type = cell.getAttribute('t');
      const value = byTag(cell, 'v')[0]?.textContent ?? '';
      cells[index] = type === 's' ? shared[Number(value)] ?? ''
        : type === 'inlineStr' ? textOf(cell)
        : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
        : type === 'str' || type === 'e' ? value
        : value ? numberText(value) : '';
    }
    rows.push(Array.from(cells, cell => cell ?? ''));
  }
  return {rows: tidy(rows), sheet: sheetName};
}
