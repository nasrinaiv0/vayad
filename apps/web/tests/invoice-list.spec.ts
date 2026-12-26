import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';
import {identity, prepare} from './sessionFixture';

const party = (name: string) => ({name, address: '', email: '', phone: '', tax_id: '', website: ''});
const uuid = (n: number) => 'dd000000-0000-4000-8000-' + String(n).padStart(12, '0');
const NAMES = ['Haven Coffee', 'Amihan Studio', 'Northline Supply', 'Haven Bakery'];
interface Saved {id: string; client: string; number: string; total: string; archived: boolean; created: string}
const samples = (count = NAMES.length): Saved[] => Array.from({length: count}, (_, i) => ({id: uuid(i + 1), client: NAMES[i % NAMES.length]!, number: 'EST-' + (i + 1),
  total: String((i + 1) * 100) + '.00', archived: false, created: `2026-12-${String(20 - i).padStart(2, '0')}T01:00:00Z`}));

/** A signed-in Premium account and its saved drafts, kept by a small stand-in for the database. */
async function open(page: Page, drafts: Saved[], hash = '#invoices') {
  const session = await prepare(page, true, 'Dirk');
  const writes: string[] = [];
  let hold: Promise<void> | null = null;
  let refuse = false;
  await page.route('**/rest/v1/invoice_drafts*', async route => {
    if (hold) await hold;
    const params = new URL(route.request().url()).searchParams;
    const archived = params.get('archive') === 'not.is.null';
    return route.fulfill({json: params.has('archive') ? drafts.filter(draft => draft.archived === archived)
      .map(({id, created}) => ({id, currency: 'PHP', created_at: created, items: [{quantity: '1', unit_price: '100.00'}]})) : []});
  });
  await page.route('**/rest/v1/invoice_draft_snapshots*', route => {
    const ids = new URL(route.request().url()).searchParams.get('draft_id') ?? '';
    return route.fulfill({json: drafts.filter(draft => ids.includes(draft.id)).map(({id, client, number, total}) => ({draft_id: id, client, number, total}))});
  });
  await page.route('**/rest/v1/invoice_draft_archive*', route => {
    const request = route.request(), away = request.method() === 'POST';
    const id = away ? request.postDataJSON().draft_id as string : new URL(request.url()).searchParams.get('draft_id')!.slice(3);
    writes.push(request.method());
    if (refuse) return route.fulfill({status: 403, json: {message: 'No'}});
    drafts.find(draft => draft.id === id)!.archived = away;
    return route.fulfill({json: [{draft_id: id}]});
  });
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const draft = drafts.find(({id}) => route.request().url().includes(id))!;
    const invoice = {currency: 'PHP', issue_date: '2026-12-10', due_date: '2026-12-24', notes: '', terms: 'Net 14 days', items: [{description: 'Website', quantity: '1', unit: '', unit_price: draft.total, discount_percent: '0', tax_percent: '0', tax_inclusive: false}]};
    const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: invoice})).json();
    return route.fulfill({json: {status: 'complete', next_draft_id: null, snapshot: {version: 1, totals, content: {invoice, client_name: draft.client,
      payment_terms_days: 14, previous_draft_id: null, draft_number: draft.number, customer: party(draft.client)}}}});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await page.goto('/' + hash);
  return {...session, writes, refuse: (on: boolean) => { refuse = on; }, wait: (until: Promise<void> | null) => { hold = until; }};
}
const row = (page: Page, name: RegExp) => page.getByRole('listitem').filter({has: page.getByRole('button', {name})});
async function choose(page: Page, client: RegExp, action: string) {
  await row(page, client).getByRole('button', {name: /^More for/}).click();
  await page.getByRole('menuitem', {name: action}).click();
}

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('a row says who, how much, when and one status', async ({page}) => {
  await open(page, samples(2));
  const haven = row(page, /^Haven Coffee/);
  for (const text of ['Haven Coffee', '₱100.00', 'EST-1 · Dec 20, 2026']) await expect(haven).toContainText(text);
  await expect(haven.locator('.badge')).toHaveText('Draft');
});

test('typing finds a client, a number or an amount, and says when nothing matches', async ({page}) => {
  await open(page, samples());
  const search = page.getByRole('searchbox', {name: 'Search drafts'}), rows = page.locator('.draft-folders .row-item');
  await expect(rows).toHaveCount(4);
  await search.fill('haven');
  await expect(rows).toHaveCount(2);
  await search.fill('est-2');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Amihan Studio');
  await search.fill('300.00');
  await expect(rows).toContainText('Northline Supply');
  await search.fill('nobody');
  await expect(page.getByText('No drafts match')).toBeVisible();
  // Names of clients stay out of the browser's history, which outlives the session.
  expect(await page.evaluate(() => location.href + JSON.stringify(history.state))).not.toContain('nobody');
  await page.getByRole('button', {name: 'Clear search', exact: true}).click();
  await expect(rows).toHaveCount(4);
});

test('a draft is archived from its menu, and Undo brings it back', async ({page}) => {
  const {writes} = await open(page, samples());
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(page.getByText('Draft archived. Schedules stay unchanged.')).toBeVisible();
  await expect(row(page, /^Amihan Studio/)).toHaveCount(0);
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  await expect(page.getByRole('group', {name: 'Active drafts'})).toBeFocused();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  await expect(page.getByText('Draft restored.')).toBeVisible();
  expect(writes).toEqual(['POST', 'DELETE']);
});

test('the rows stay in place while the folder is read again', async ({page}) => {
  const {wait} = await open(page, samples());
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  let release!: () => void;
  wait(new Promise(resolve => { release = resolve; }));
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(row(page, /^Amihan Studio/)).toHaveCount(0);
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  await expect(page.locator('.skel')).toHaveCount(0);
  release();
  await expect(page.getByRole('group', {name: 'Active drafts'})).toHaveAttribute('aria-busy', 'false');
});

test('a move the server refused leaves the row and says so', async ({page}) => {
  const {refuse} = await open(page, samples());
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  refuse(true);
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm the move');
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Undo'})).toHaveCount(0);
});

test('Duplicate opens a new invoice with the same client and items, and no old number', async ({page}) => {
  await open(page, samples());
  await choose(page, /^Amihan Studio/, 'Duplicate');
  await expect(page.locator('.bill-to')).toContainText('Amihan Studio');
  await expect(page.getByRole('button', {name: /^Edit line 1: Website/})).toBeVisible();
  const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  const draft = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>, 'vayad.draft.' + identity(1));
  await expect.poll(draft).toMatchObject({issueDate: today, snapshot: {draft_number: null}});
  expect(await draft()).not.toHaveProperty('cloud');
});

test('the folder is part of the address: a reload and Back keep it', async ({page}) => {
  const drafts = samples();
  drafts[1]!.archived = true;
  await open(page, drafts);
  await page.getByRole('radio', {name: 'Archived'}).click();
  await expect(page).toHaveURL(/#invoices\?folder=archived$/);
  await expect(row(page, /^Amihan Studio/).locator('.badge')).toHaveText('Archived');
  await page.reload();
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
  await page.goBack();
  await expect(page.getByRole('radio', {name: 'Archived'})).toBeChecked();
  await choose(page, /^Amihan Studio/, 'Restore');
  await expect(page.getByText('No archived drafts')).toBeVisible();
});

test('an account without drafts gets one clear way to begin', async ({page}) => {
  await open(page, []);
  await expect(page.getByRole('heading', {name: 'No drafts yet'})).toBeVisible();
  await expect(page.locator('.empty')).toHaveCount(1);
  await expect(page.getByRole('searchbox', {name: 'Search drafts'})).toHaveCount(0);
  await page.locator('.invoices').getByRole('button', {name: 'New invoice'}).click();
  await expect(page.locator('.bill-to')).toBeVisible();
});

test('the row menu works from the keyboard and returns to its button', async ({page}) => {
  await open(page, samples());
  const more = row(page, /^Haven Coffee/).getByRole('button', {name: /^More for Haven Coffee, saved/});
  await more.press('Enter');
  await expect(page.getByRole('menuitem', {name: 'Duplicate'})).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', {name: 'Archive'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

for (const [width, height] of [[320, 640], [390, 844], [1440, 900]] as const) {
  test(`placeholders are as tall as the rows, and everything fits at ${width}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({reducedMotion: 'reduce'});
    const {wait} = await open(page, samples(), '#home');
    let release!: () => void;
    wait(new Promise(resolve => { release = resolve; }));
    await page.goto('/#invoices');
    const size = (selector: string) => page.locator(selector).first().evaluate(el => ({top: Math.round(el.getBoundingClientRect().top), height: Math.round(el.getBoundingClientRect().height)}));
    await expect(page.locator('.draft-folders .skel-row')).toHaveCount(4);
    const before = await size('.draft-folders .skel-row');
    release();
    await expect(page.locator('.draft-folders .row-item')).toHaveCount(4);
    const after = await size('.draft-folders .row-item');
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
    expect(await noHorizontalOverflow(page)).toBe(true);
    await row(page, /^Haven Bakery/).getByRole('button', {name: /^More for/}).click();
    await expect(page.getByRole('menuitem', {name: 'Archive'})).toBeVisible();
    expect(await noHorizontalOverflow(page)).toBe(true);
    expect((await new AxeBuilder({page}).include('.invoices').analyze()).violations).toEqual([]);
  });
}

test('the sample list keeps its status, period and order in the address', async ({page}) => {
  await page.goto('http://127.0.0.1:4173/#invoices');
  await page.getByLabel('Invoice status').selectOption('overdue');
  await page.getByLabel('Invoice date range').selectOption('90');
  await page.getByLabel('Order of the invoices').selectOption('amount');
  await expect(page).toHaveURL(/#invoices\?status=overdue&range=90&sort=amount$/);
  await page.reload();
  await expect(page.getByLabel('Invoice status')).toHaveValue('overdue');
  await expect(page.getByLabel('Invoice date range')).toHaveValue('90');
  await expect(page.getByLabel('Order of the invoices')).toHaveValue('amount');
});

test('Back is there while an invoice loads and after it could not be loaded', async ({page}) => {
  let answer!: () => void;
  const held = new Promise<void>(resolve => { answer = resolve; });
  await page.route('**/api/v1/demo/workspace', async route => { await held; await route.fulfill({status: 503, json: {detail: 'Unavailable'}}); });
  await page.goto('http://127.0.0.1:4173/#invoices/i45');
  const back = page.getByRole('banner').getByRole('button', {name: 'Back to invoices'});
  await expect(page.getByText('Loading invoice')).toBeAttached();
  await expect(back).toBeVisible();
  answer();
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/#invoices$/);
});
