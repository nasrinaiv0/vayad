import type {Page, Route} from '@playwright/test';

/** One saved invoice of the stand-in service. `paid` is what the person recorded. */
export interface Kept {id: string; root: string; client: string; clientId: string | null; number: string | null; issue: string; due: string; total: string; paid: string; saved: string; archived: boolean; title?: string}
export const bookId = (n: number) => 'dd000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const clientId = (n: number) => 'cc000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const party = (name: string) => ({name, address: '', email: '', phone: '', tax_id: '', website: ''});
const NAMES = ['Haven Coffee', 'Amihan Studio', 'Northline Supply', 'Haven Bakery'];
export const day = (offset: number, from = '2026-12-20') => new Date(Date.parse(from) + offset * 86_400_000).toISOString().slice(0, 10);

/** Newest first: INV-0101 for Haven Coffee, then the others. Each is due 14 days after its date. */
export const invoices = (count = NAMES.length, change: (n: number) => Partial<Kept> = () => ({})): Kept[] => Array.from({length: count}, (_, i) => ({
  id: bookId(i + 1), root: bookId(i + 1), client: NAMES[i % NAMES.length]!, clientId: clientId(i % NAMES.length + 1), number: 'INV-' + String(101 + i).padStart(4, '0'),
  issue: day(-i % 20), due: day(14 - i % 20), total: `${(i + 1) * 100}.00`, paid: '0.00', saved: new Date(Date.parse('2026-12-20T01:00:00Z') - i * 3_600_000).toISOString(), archived: false, ...change(i + 1)}));

const cents = (amount: string) => Math.round(Number(amount) * 100);
function stateOf({archived, total, paid, due}: Kept, today: string) {
  if (archived) return 'archived';
  if (cents(total) <= 0) return 'nothing_to_pay';
  if (cents(paid) >= cents(total)) return 'paid';
  if (today > due) return 'overdue';
  return cents(paid) > 0 ? 'partly_paid' : 'due';
}
const WANTED: Record<string, (state: string) => boolean> = {all: state => state !== 'archived', open: state => ['due', 'partly_paid', 'overdue'].includes(state),
  overdue: state => state === 'overdue', paid: state => state === 'paid', archived: state => state === 'archived'};
const listed = (kept: Kept, today: string) => ({id: kept.id, root_id: kept.root, number: kept.number, client_id: kept.clientId, client_name: kept.client, issue_date: kept.issue, due_date: kept.due,
  currency: 'PHP', total: kept.total, balance: (Math.max(0, cents(kept.total) - cents(kept.paid)) / 100).toFixed(2), state: stateOf(kept, today), saved_at: kept.saved});

/** The next number the way the service counts: one more than the highest one that is written like the newest. */
export function nextNumber(book: readonly Kept[]): string {
  const parts = (number: string | null) => /^(.*[^0-9])?([0-9]+)([^0-9]*)$/.exec(number ?? '');
  const newest = book.map(({number}) => parts(number)).find(found => found);
  if (!newest) return 'INV-0001';
  const digits = book.flatMap(({number}) => { const found = parts(number); return found && found[1] === newest[1] && found[3] === newest[3] ? [found[2]!] : []; })
    .reduce((most, next) => BigInt(next) > BigInt(most) ? next : most);
  return (newest[1] ?? '') + String(BigInt(digits) + 1n).padStart(digits.length, '0') + newest[3];
}

/** A small stand-in for the service and the table behind it. It keeps the same rules about pages, states and numbers. */
export async function keepBook(page: Page, book: Kept[]) {
  const asked: URLSearchParams[] = [], writes: string[] = [], saved: Array<Record<string, unknown>> = [];
  let hold: Promise<void> | null = null, failing = false, refusing = false;
  const later = async (route: Route, json: unknown, status = 200) => { if (hold) await hold; await route.fulfill({status, json}).catch(() => { /* the page has stopped asking */ }); };
  await page.route('**/api/v1/personal/invoices?*', route => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query);
    if (failing) return later(route, {detail: 'Unavailable'}, 503);
    const today = query.get('today')!, find = (query.get('find') ?? '').toLowerCase(), after = query.get('after');
    const rows = book.map(kept => listed(kept, today)).filter(row => WANTED[query.get('state') ?? 'all']!(row.state) && (!find || (row.client_name + '\n' + (row.number ?? '')).toLowerCase().includes(find)));
    const from = after ? rows.findIndex(row => row.id === after) + 1 : 0;
    const shown = rows.slice(from, from + 50);
    return later(route, {invoices: shown, next: rows.length > from + 50 ? shown.at(-1)!.id : null});
  });
  await page.route('**/api/v1/personal/invoices/next-number', route => later(route, failing ? {detail: 'Unavailable'} : {number: nextNumber(book)}, failing ? 503 : 200));
  await page.route('**/rest/v1/invoice_draft_archive*', route => {
    const request = route.request(), away = request.method() === 'POST';
    const id = away ? String(request.postDataJSON().draft_id) : new URL(request.url()).searchParams.get('draft_id')!.slice(3);
    writes.push(request.method());
    if (refusing) return route.fulfill({status: 403, json: {message: 'No'}});
    book.find(kept => kept.id === id)!.archived = away;
    return route.fulfill({json: [{draft_id: id}]});
  });
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const request = route.request(), id = new URL(request.url()).pathname.split('/').at(-1)!;
    if (request.method() === 'POST') {
      const content = request.postDataJSON() as {client_name: string; draft_number?: string | null; previous_draft_id?: string; invoice: {issue_date: string; due_date: string; currency: string; items: unknown[]}} & Record<string, unknown>;
      saved.push(content);
      if (failing) return later(route, {detail: 'Unavailable'}, 503);
      const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json() as {total: string};
      const answer = {status: 'complete', next_draft_id: null, snapshot: {version: 1, totals, content}};
      // The same request again is the same invoice.
      if (book.some(kept => kept.id === id)) return later(route, answer);
      const before = book.find(kept => kept.id === content.previous_draft_id), number = content.draft_number?.trim() || null;
      if (number && number.toLowerCase() !== before?.number?.toLowerCase() && book.some(kept => kept !== before && kept.number?.toLowerCase() === number.toLowerCase()))
        return later(route, {detail: 'This invoice number is already used. Choose another one.'}, 422);
      if (before && cents(before.paid) > 0 && content.invoice.currency !== 'PHP')
        return later(route, {detail: 'This invoice has recorded payments. Keep its currency, or remove the payments first.'}, 422);
      if (before) book.splice(book.indexOf(before), 1);
      book.unshift({id, root: before?.root ?? id, client: content.client_name, clientId: before?.clientId ?? null, number, issue: content.invoice.issue_date, due: content.invoice.due_date,
        total: totals.total, paid: before?.paid ?? '0.00', saved: new Date().toISOString(), archived: before?.archived ?? false});
      return later(route, answer);
    }
    const kept = book.find(row => row.id === id);
    if (request.method() === 'DELETE') {
      writes.push('DELETE ' + id);
      if (!kept) return route.fulfill({status: 404, json: {detail: 'Complete draft not found'}});
      book.splice(book.indexOf(kept), 1);
      return route.fulfill({status: 204, body: ''});
    }
    if (!kept) return route.fulfill({status: 404, json: {detail: 'Draft not found'}});
    const terms = Math.round((Date.parse(kept.due) - Date.parse(kept.issue)) / 86_400_000);
    const invoice = {currency: 'PHP', issue_date: kept.issue, due_date: kept.due, notes: '', terms: `Net ${terms} days`,
      items: [{description: 'Website', quantity: '1', unit: '', unit_price: kept.total, discount_percent: '0', tax_percent: '0', tax_inclusive: false}]};
    const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: invoice})).json();
    return route.fulfill({json: {status: 'complete', next_draft_id: null, snapshot: {version: 1, totals, content: {invoice, client_name: kept.client,
      payment_terms_days: terms, previous_draft_id: null, draft_number: kept.number, customer: party(kept.client), ...(kept.title && {document_title: kept.title})}}}});
  });
  return {book, asked, writes, saved, fail: (on: boolean) => { failing = on; }, refuse: (on: boolean) => { refusing = on; }, wait: (until: Promise<void> | null) => { hold = until; }};
}
