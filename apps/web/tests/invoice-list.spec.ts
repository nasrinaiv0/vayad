import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {editLine, noHorizontalOverflow, setDetails} from './helpers';
import {bookId, clientId, invoices, keepBook, type Kept} from './invoiceBook';
import {identity, prepare} from './sessionFixture';

/** A signed-in Premium account and its saved invoices, on 26 December 2026. */
async function open(page: Page, kept: Kept[], hash = '#invoices') {
  await page.clock.setFixedTime(new Date('2026-12-26T09:30:00'));
  const session = await prepare(page, true, 'Dirk');
  const book = await keepBook(page, kept);
  await session.login();
  await page.getByText('Skip for now').click();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await page.goto('/' + hash);
  return {...session, ...book};
}
const rows = (page: Page) => page.locator('.invoice-list .row-item');
const row = (page: Page, name: RegExp) => page.getByRole('listitem').filter({has: page.getByRole('button', {name})});
async function choose(page: Page, client: RegExp, action: string) {
  await row(page, client).getByRole('button', {name: /^More for/}).click();
  await page.getByRole('menuitem', {name: action}).click();
}
/** Paid, partly paid, late, due today and due tomorrow. */
const mixed = () => invoices(6, n => [
  {due: '2026-12-31'}, {due: '2026-12-23'}, {paid: '300.00'}, {due: '2027-01-20', paid: '150.00'}, {due: '2026-12-26'}, {due: '2026-12-25', number: null, client: 'Dirk', clientId: null},
][n - 1]!);

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('a row says who, which number, when it is due, what is open and one state in words', async ({page}) => {
  await open(page, mixed());
  const said: ReadonlyArray<readonly [RegExp, readonly string[], string]> = [
    [/^Haven Coffee INV-0101/, ['Due in 5 days', '₱100.00'], 'Due'], [/^Amihan Studio INV-0102/, ['3 days late', '₱200.00'], 'Overdue'],
    [/^Northline Supply INV-0103/, ['Dec 18, 2026', '₱300.00'], 'Paid'], [/^Haven Bakery INV-0104/, ['Due in 25 days', '₱250.00 left'], 'Partly paid'],
    [/^Haven Coffee INV-0105/, ['Due today', '₱500.00'], 'Due'], [/^Dirk No number/, ['1 day late', '₱600.00'], 'Overdue'],
  ];
  for (const [name, words, state] of said) {
    for (const text of words) await expect(row(page, name)).toContainText(text);
    await expect(row(page, name).locator('.badge')).toHaveText(state);
  }
  await expect(page.locator('main')).not.toContainText(/draft|estimate/i);
});

test('the choice above the list is kept in the address, and each one asks the service', async ({page}) => {
  const {asked} = await open(page, mixed());
  await expect(rows(page)).toHaveCount(6);
  for (const [name, count, state] of [['Due', 5, 'open'], ['Overdue', 2, 'overdue'], ['Paid', 1, 'paid']] as const) {
    await page.getByRole('radio', {name, exact: true}).click();
    await expect(rows(page)).toHaveCount(count);
    expect(asked.at(-1)!.get('state')).toBe(state);
    expect(asked.at(-1)!.get('today')).toBe('2026-12-26');
  }
  await expect(page).toHaveURL(/#invoices\?status=paid$/);
  await page.reload();
  await expect(page.getByRole('radio', {name: 'Paid'})).toBeChecked();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
  await page.goBack();
  await expect(page.getByRole('radio', {name: 'Paid'})).toBeChecked();
  await page.getByRole('radio', {name: 'All'}).click();
  await expect(page).toHaveURL(/#invoices$/);
});

test('a choice that was read before shows its rows at once', async ({page}) => {
  const {wait} = await open(page, mixed());
  await expect(rows(page)).toHaveCount(6);
  await page.getByRole('radio', {name: 'Paid'}).click();
  await expect(rows(page)).toHaveCount(1);
  let release!: () => void;
  wait(new Promise(resolve => { release = resolve; }));
  await page.getByRole('radio', {name: 'All'}).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('.skel')).toHaveCount(0);
  await page.getByRole('radio', {name: 'Overdue'}).click();
  // Rows of one choice never stand under another one.
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator('.invoice-list .skel-row')).toHaveCount(5);
  release();
  await expect(rows(page)).toHaveCount(2);
});

test('typing asks the service once for a client or a number, and says when nothing matches', async ({page}) => {
  const {asked} = await open(page, invoices());
  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await expect(rows(page)).toHaveCount(4);
  const before = asked.length;
  await search.pressSequentially('haven', {delay: 20});
  await expect(rows(page)).toHaveCount(2);
  expect(asked.slice(before).map(query => query.get('find'))).toEqual(['haven']);
  await search.fill('inv-0102');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Amihan Studio');
  await search.fill('nobody');
  await expect(page.getByText('No invoices match')).toBeVisible();
  // Names of clients stay out of the browser's history, which outlives the session.
  expect(await page.evaluate(() => location.href + JSON.stringify(history.state))).not.toContain('nobody');
  await page.getByRole('button', {name: 'Clear search', exact: true}).click();
  await expect(rows(page)).toHaveCount(4);
});

test('a slow answer to an earlier search never replaces a later one', async ({page}) => {
  const {wait} = await open(page, invoices());
  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await expect(rows(page)).toHaveCount(4);
  let release!: () => void;
  wait(new Promise(resolve => { release = resolve; }));
  await search.fill('haven');
  await expect(page.getByRole('group', {name: 'All invoices'})).toHaveAttribute('aria-busy', 'true');
  await page.waitForTimeout(400);
  wait(null);
  await search.fill('amihan');
  await expect(rows(page)).toHaveCount(1);
  release();
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Amihan Studio');
});

test('50 at a time: Show more adds the next ones under the first', async ({page}) => {
  const {asked, fail} = await open(page, invoices(120));
  await expect(rows(page)).toHaveCount(50);
  const more = page.getByRole('button', {name: 'Show more'});
  await more.click();
  await expect(rows(page)).toHaveCount(100);
  expect(asked.at(-1)!.get('after')).toBe(bookId(50));
  fail(true);
  await more.click();
  await expect(page.getByRole('alert')).toContainText('couldn’t be loaded');
  await expect(rows(page)).toHaveCount(100);
  fail(false);
  await more.click();
  await expect(rows(page)).toHaveCount(120);
  await expect(more).toHaveCount(0);
});

test('Back from an invoice returns to the same place in the list', async ({page}) => {
  await open(page, invoices(120));
  await page.getByRole('button', {name: 'Show more'}).click();
  await expect(rows(page)).toHaveCount(100);
  const wanted = row(page, /INV-0190/);
  await wanted.getByRole('button', {name: /INV-0190 /}).first().click();
  await expect(page.locator('.bill-to')).toBeVisible();
  await page.getByRole('banner').getByRole('button', {name: 'Back to invoices'}).click();
  await expect(rows(page)).toHaveCount(100);
  await expect(wanted.locator('.row')).toBeFocused();
  await expect(wanted).toBeInViewport();
});

test('an invoice is archived from its menu, and Undo brings it back', async ({page}) => {
  const {writes} = await open(page, invoices());
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(page.getByText('Invoice archived. Any planned reminders stop, and a repeating schedule goes on.')).toBeVisible();
  await expect(row(page, /^Amihan Studio/)).toHaveCount(0);
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  await expect(page.getByRole('group', {name: 'All invoices'})).toBeFocused();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  await expect(page.getByText('Invoice restored.')).toBeVisible();
  expect(writes).toEqual(['POST', 'DELETE']);
  await choose(page, /^Amihan Studio/, 'Archive');
  await page.getByRole('radio', {name: 'Archive'}).click();
  await expect(row(page, /^Amihan Studio/).locator('.badge')).toHaveText('Archived');
  await choose(page, /^Amihan Studio/, 'Restore');
  await expect(page.getByText('Nothing in the archive')).toBeVisible();
});

test('the rows stay in place while the list is read again', async ({page}) => {
  const {wait} = await open(page, invoices());
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  let release!: () => void;
  wait(new Promise(resolve => { release = resolve; }));
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(row(page, /^Amihan Studio/)).toHaveCount(0);
  await expect(row(page, /^Haven Coffee/)).toBeVisible();
  await expect(page.locator('.skel')).toHaveCount(0);
  release();
  await expect(page.getByRole('group', {name: 'All invoices'})).not.toHaveAttribute('aria-busy');
});

test('a move the server refused leaves the row and says so', async ({page}) => {
  const {refuse} = await open(page, invoices());
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  refuse(true);
  await choose(page, /^Amihan Studio/, 'Archive');
  await expect(page.getByRole('alert')).toContainText('couldn’t confirm the move');
  await expect(row(page, /^Amihan Studio/)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Undo'})).toHaveCount(0);
});

test('Delete asks once and names the invoice', async ({page}) => {
  const {writes} = await open(page, invoices());
  // Deleting is offered only where the service can carry it out.
  await row(page, /^Amihan Studio/).getByRole('button', {name: /^More for/}).click();
  await expect(page.getByRole('menuitem', {name: 'Duplicate'})).toBeVisible();
  await expect(page.getByRole('menuitem', {name: 'Delete'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, complete_drafts_configured: true, draft_privacy_configured: true}});
  });
  await page.reload();
  await choose(page, /^Amihan Studio/, 'Delete');
  const ask = page.getByRole('dialog', {name: 'Delete invoice INV-0102?'});
  await ask.getByRole('button', {name: 'Keep invoice'}).click();
  await expect(row(page, /^Amihan Studio/).getByRole('button', {name: /^More for/})).toBeFocused();
  await choose(page, /^Amihan Studio/, 'Delete');
  await ask.getByRole('button', {name: 'Delete'}).click();
  await expect(page.getByText('Invoice deleted')).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  expect(writes).toEqual(['DELETE ' + bookId(2)]);
});

test('Record payment from the menu changes the state of the row', async ({page}) => {
  const {book} = await open(page, invoices());
  const paid: unknown[] = [];
  await page.route('**/api/v1/personal/clients/*/payments?*', route => {
    paid.push(route.request().postDataJSON());
    book[1]!.paid = book[1]!.total;
    return route.fulfill({json: {id: clientId(2), name: 'Amihan Studio', email: '', design: null, estimate_count: 0, money: [], estimates: [], activity: []}});
  });
  await choose(page, /^Amihan Studio/, 'Record payment');
  await expect(page.getByLabel(/^Amount received/)).toHaveValue('200.00');
  await page.getByRole('dialog').getByRole('button', {name: 'Record payment'}).click();
  await expect(row(page, /^Amihan Studio/).locator('.badge')).toHaveText('Paid');
  expect(paid).toMatchObject([{estimate_id: bookId(2), amount: '200.00', paid_on: '2026-12-26'}]);
  // Nothing is left to pay, so the menu stops offering it.
  await row(page, /^Amihan Studio/).getByRole('button', {name: /^More for/}).click();
  await expect(page.getByRole('menuitem', {name: 'Record payment'})).toHaveCount(0);
});

test('Start reminders opens with the client’s own apps, and an unknown client can be added first', async ({page}) => {
  await page.route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => route.fulfill({json: [
    {id: clientId(1), name: 'Haven Coffee', email: 'hello@haven.example', phone: '', messenger: '', instagram: '', telegram: '', channel: 'email', opted_out: false}]}));
  await open(page, mixed());
  await choose(page, /^Haven Coffee INV-0101/, 'Start reminders');
  const sheet = page.getByRole('dialog', {name: 'Start reminders'});
  await expect(sheet).toContainText('INV-0101 · ₱100.00 · due Dec 31, 2026');
  await page.keyboard.press('Escape');
  await row(page, /^Dirk/).getByRole('button', {name: /^More for/}).click();
  await expect(page.getByRole('menuitem', {name: 'Start reminders'})).toHaveCount(0);
  await page.getByRole('menuitem', {name: 'Add to clients'}).click();
  await expect(page.getByRole('dialog', {name: 'Add client'}).getByLabel('Client name')).toHaveValue('Dirk');
});

test('Duplicate opens a new invoice with the same client and items, and no old number', async ({page}) => {
  await open(page, invoices());
  await choose(page, /^Amihan Studio/, 'Duplicate');
  await expect(page.locator('.bill-to')).toContainText('Amihan Studio');
  await expect(page.getByRole('button', {name: /^Edit line 1: Website/})).toBeVisible();
  const draft = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>, 'vayad.draft.' + identity(1));
  await expect.poll(draft).toMatchObject({issueDate: '2026-12-26', snapshot: {draft_number: null}});
  expect(await draft()).not.toHaveProperty('cloud');
});

test('an account without invoices gets one clear way to begin', async ({page}) => {
  await open(page, []);
  await expect(page.getByRole('heading', {name: 'No invoices yet'})).toBeVisible();
  await expect(page.locator('.empty')).toHaveCount(1);
  await expect(page.getByRole('searchbox', {name: 'Search invoices'})).toHaveCount(0);
  await page.getByRole('radio', {name: 'Overdue'}).click();
  await expect(page.getByText('Nothing is late')).toBeVisible();
  await page.getByRole('radio', {name: 'All'}).click();
  await page.locator('.invoices').getByRole('button', {name: 'New invoice'}).click();
  await expect(page.locator('.bill-to')).toBeVisible();
});

test('a list that could not be read says so and tries again', async ({page}) => {
  const {fail} = await open(page, invoices(), '#clients');
  fail(true);
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Invoices'}).click();
  await expect(page.getByRole('alert')).toContainText('Your invoices couldn’t be loaded.');
  fail(false);
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(rows(page)).toHaveCount(4);
});

test('another account never sees these invoices, not for a moment', async ({page}) => {
  const {login, book, wait} = await open(page, invoices());
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole('button', {name: /account/i}).first().click();
  await page.getByRole('button', {name: 'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  book.splice(0);
  await login(2);
  await page.getByText('Skip for now').click();
  let release!: () => void;
  wait(new Promise(resolve => { release = resolve; }));
  await page.goto('/#invoices');
  await expect(page.locator('.invoice-list .skel-row').first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Haven Coffee');
  release();
  await expect(page.getByRole('heading', {name: 'No invoices yet'})).toBeVisible();
});

test('records from before whole invoices were kept stay within reach', async ({page}) => {
  const asked: string[] = [];
  await page.route('https://vayad-fixture.supabase.co/rest/v1/invoice_drafts*', route => {
    asked.push(new URL(route.request().url()).searchParams.get('document') ?? '');
    return route.fulfill({json: [{id: bookId(900), created_at: '2026-12-01T08:00:00Z', currency: 'PHP', items: [{quantity: '2', unit_price: '750.00'}]}]});
  });
  await open(page, invoices());
  await expect(page.getByRole('heading', {name: 'Older records'})).toBeVisible();
  expect(asked.at(-1)).toBe('is.null');
  await page.getByRole('button', {name: '1 item in PHP Saved Dec 1, 2026'}).click();
  await expect(page.locator('.editor')).toContainText('₱1,500.00');
});

test('a Free account sees its one invoice in the same kind of list', async ({page}) => {
  const {login} = await prepare(page, false);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices');
  await expect(page.getByRole('heading', {name: 'Your first invoice'})).toBeVisible();
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await setDetails(page, {client: 'Haven Coffee'});
  await editLine(page, 1, {description: 'Website', unit_price: '1250.00'});
  await page.getByRole('banner').getByRole('button', {name: 'Back to invoices'}).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText('Due in 30 days');
  await expect(rows(page)).toContainText('₱1,250.00');
  await expect(rows(page).locator('.badge')).toHaveText('Due');
  await expect(page.locator('main')).not.toContainText(/draft|estimate/i);
  await page.getByRole('button', {name: /^Haven Coffee/}).click();
  await expect(page.getByRole('button', {name: /^Bill to Haven Coffee/})).toBeVisible();
});

test('the row menu works from the keyboard and returns to its button', async ({page}) => {
  await open(page, invoices());
  const more = row(page, /^Haven Coffee/).getByRole('button', {name: 'More for invoice INV-0101'});
  await more.press('Enter');
  await expect(page.getByRole('menuitem', {name: 'Record payment'})).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', {name: 'Start reminders'})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

for (const [width, height] of [[320, 640], [390, 844], [834, 1112], [1440, 900]] as const) {
  test(`placeholders are as tall as the rows, and everything fits at ${width}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({reducedMotion: 'reduce'});
    const {wait} = await open(page, mixed(), '#clients');
    let release!: () => void;
    wait(new Promise(resolve => { release = resolve; }));
    await page.goto('/#invoices');
    const size = (selector: string) => page.locator(selector).first().evaluate(el => ({top: Math.round(el.getBoundingClientRect().top), height: Math.round(el.getBoundingClientRect().height)}));
    await expect(page.locator('.invoice-list .skel-row')).toHaveCount(5);
    const before = await size('.invoice-list .skel-row');
    release();
    await expect(rows(page)).toHaveCount(6);
    const after = await size('.invoice-list .row-item');
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(2);
    expect(await noHorizontalOverflow(page)).toBe(true);
    // Each word of the choice stays on one line and inside its own part.
    expect(await page.locator('.invoice-tools [role=radio]').evaluateAll(all => all.every(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height < 60))).toBe(true);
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
