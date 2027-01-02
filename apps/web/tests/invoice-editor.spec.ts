import {expect, test, type Page} from '@playwright/test';
import {answerSender, editLine, noHorizontalOverflow, reviewPage, settled} from './helpers';
import {identity, prepare} from './sessionFixture';

const CLIENTS = [{id: 'aa000000-0000-4000-8000-000000000001', name: 'Amihan Studio', email: 'studio@amihan.example'},
  {id: 'aa000000-0000-4000-8000-000000000002', name: 'Haven Coffee', email: ''}];
const GCASH = {name: 'GCash', details: 'NasrinAI Software Development', code: null}, BANK = {name: 'Harbor Bank', details: 'Account 0012 3456', code: null};
const PROFILE = {use: 'business', name: 'NasrinAI Software Development', paymentMethods: [GCASH, BANK]};
const draft = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null') as {snapshot: Record<string, unknown>} | null, 'vayad.draft.' + identity(1));
const row = (page: Page, name: string) => page.getByRole('list', {name: 'More details'}).getByRole('button', {name});
const done = (page: Page) => page.getByRole('dialog').last().getByRole('button', {name: 'Done'}).click();

async function open(page: Page, {paid = true, profile = PROFILE as object | null, stored = null as object | null, clients = CLIENTS as object[] | 'down'} = {}) {
  const session = await prepare(page, paid, 'Dirk');
  await page.route('**/rest/v1/workspace_clients*', route => {
    if (clients === 'down') return route.fulfill({status: 403, json: {}});
    const name = new URL(route.request().url()).searchParams.get('name')?.replace(/^ilike\.%|%$/g, '').toLowerCase() ?? '';
    return route.fulfill({json: clients.filter(client => String((client as {name: string}).name).toLowerCase().includes(name))});
  });
  await page.route('**/rest/v1/business_profiles*', route => route.fulfill({json: route.request().method() === 'GET' && profile ? [{profile}] : []}));
  await page.route('**/api/v1/personal/clients/**', route => route.fulfill({status: 404, json: {detail: 'Not here'}}));
  await session.login();
  await expect(page.getByText('Skip for now').or(page.getByRole('navigation', {name: 'Primary'}))).toBeVisible();
  if (await page.getByText('Skip for now').isVisible()) await page.getByText('Skip for now').click();
  if (stored) await page.evaluate(({key, value}) => localStorage.setItem(key, JSON.stringify(value)), {key: 'vayad.draft.' + identity(1), value: stored});
  await page.goto('/#invoices/new');
  if (stored) await page.reload();
  await expect(page.locator('.bill-to')).toBeVisible();
  return session;
}
const written = (extra: object) => ({currency: 'PHP', clientName: 'Haven Coffee', issueDate: '2026-12-20', termsDays: 14, notes: '',
  lines: [{id: 0, description: 'Website', quantity: '1', unit: '', unit_price: '100.00', discount_percent: '0', tax_percent: '0'}], ...extra});

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('a client from the list fills in their name and email', async ({page}) => {
  await open(page);
  await page.locator('.bill-to').click();
  await page.getByRole('searchbox', {name: 'Find or add a client'}).fill('ami');
  await expect(page.getByRole('button', {name: /Haven Coffee/})).toHaveCount(0);
  await page.getByRole('button', {name: /^Amihan Studio/}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.bill-to')).toContainText('Amihan Studio');
  await expect(page.locator('.bill-to')).toContainText('studio@amihan.example');
  await expect.poll(async () => (await draft(page))?.snapshot.customer).toMatchObject({name: 'Amihan Studio', email: 'studio@amihan.example'});
});

test('a half-typed client name waits while the sheet is closed, and works when the list cannot load', async ({page}) => {
  await open(page, {clients: 'down'});
  await page.locator('.bill-to').click();
  const search = page.getByRole('searchbox', {name: 'Find or add a client'});
  await search.fill('Blue Reef');
  await expect(page.getByRole('alert')).toContainText('You can still type a name');
  await page.getByRole('dialog', {name: 'Bill to'}).getByRole('button', {name: 'Close'}).click();
  await page.locator('.bill-to').click();
  await expect(search).toHaveValue('Blue Reef');
  await search.press('Enter');
  await page.getByLabel('Email', {exact: true}).fill('hello@bluereef.example');
  await done(page);
  await expect(page.locator('.bill-to')).toContainText('hello@bluereef.example');
  // Another client brings their own details, never the last one's.
  await page.locator('.bill-to').click();
  await page.getByRole('button', {name: 'Choose another client'}).click();
  await search.fill('Harbor House');
  await search.press('Enter');
  await expect(page.getByLabel('Email', {exact: true})).toHaveValue('');
});

test('payment methods go on and off for one invoice and the printed words follow', async ({page}) => {
  await open(page);
  await expect(row(page, 'How to pay')).toContainText('GCash, Harbor Bank');
  await row(page, 'How to pay').click();
  await page.getByRole('switch', {name: 'GCash'}).click();
  await page.getByLabel('Anything else about paying').fill('Use your invoice number');
  await done(page);
  await expect(row(page, 'How to pay')).toContainText('Harbor Bank, Use your invoice number');
  await expect.poll(async () => (await draft(page))?.snapshot.payment_methods).toEqual([BANK]);
  // The Standard page prints words only, so the method has to be in them.
  expect((await draft(page))?.snapshot.payment_instructions).toBe('Harbor Bank\nAccount 0012 3456\n\nUse your invoice number');
  await page.reload();
  await row(page, 'How to pay').click();
  await expect(page.getByRole('switch', {name: 'GCash'})).not.toBeChecked();
  await expect(page.getByLabel('Anything else about paying')).toHaveValue('Use your invoice number');
});

test('editing a free invoice keeps the payment methods and design it was saved with', async ({page}) => {
  await open(page, {paid: false, profile: null, stored: written({snapshot: {payment_methods: [GCASH], payment_instructions: 'GCash\nNasrinAI Software Development', presentation: {sender_label: 'Sender', tagline: ''}}})});
  await row(page, 'How to pay').click();
  await expect(page.getByText('They print again with Premium.')).toBeVisible();
  await done(page);
  await row(page, 'Sender and references').click();
  await page.getByRole('textbox', {name: 'Reference'}).fill('PO-7');
  await done(page);
  await expect.poll(async () => (await draft(page))?.snapshot.reference).toBe('PO-7');
  expect((await draft(page))?.snapshot.payment_methods).toEqual([GCASH]);
});

test('ready-made terms replace typed terms only with a way back', async ({page}) => {
  await open(page);
  await row(page, 'Notes and terms').click();
  const terms = page.getByRole('textbox', {name: 'Terms and policies'});
  await terms.fill('Half now, half on delivery.');
  await page.getByRole('button', {name: 'Choose ready-made terms'}).click();
  await page.getByRole('dialog', {name: 'Terms & policies'}).getByRole('button', {name: /Use this/}).first().click();
  await expect(terms).not.toHaveValue('Half now, half on delivery.');
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(terms).toHaveValue('Half now, half on delivery.');
});

test('a removed item comes back and an empty one never stays', async ({page}) => {
  await open(page);
  await editLine(page, 1, {description: 'Website', unit_price: '100'});
  await page.getByRole('button', {name: 'Add line item'}).click();
  await page.getByLabel('Description 2').fill('Hosting');
  await page.getByRole('button', {name: 'Add another'}).click();
  await expect(page.getByRole('dialog', {name: 'Line item 3'})).toBeVisible();
  await done(page);
  await expect(page.locator('.lines .row-item')).toHaveCount(2);
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  await page.getByRole('button', {name: 'Remove line 1'}).click();
  await expect(page.locator('.lines .row-item')).toHaveCount(1);
  await expect(page.getByText('Removed “Website”.')).toBeVisible();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(page.locator('.lines .row-item').first()).toContainText('Website');
  await expect(page.getByTestId('quote-total')).toHaveText('₱100.00');
});

test('everything typed survives Back and a reload, also without a connection', async ({page, context}) => {
  await open(page);
  await context.setOffline(true);
  await editLine(page, 1, {description: 'Website', quantity: '2', unit_price: '150'});
  await row(page, 'Notes and terms').click();
  await page.getByRole('textbox', {name: 'Notes'}).fill('Thank you');
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', {name: /^Back/}).click();
  await context.setOffline(false);
  await page.goto('/#invoices/new');
  await page.reload();
  await expect(page.locator('.lines .row-item')).toContainText('Website');
  await expect(row(page, 'Notes and terms')).toContainText('Thank you');
  await expect(page.getByTestId('quote-total')).toHaveText('₱300.00');
});

for (const {width, height} of [{width: 320, height: 640}, {width: 390, height: 844}, {width: 1440, height: 900}]) {
  test(`the total and Review stay in sight at ${width}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await open(page, {stored: written({lines: Array.from({length: 9}, (_, id) => ({id, description: 'Item ' + id, quantity: '1', unit: '', unit_price: '10.00', discount_percent: '0', tax_percent: '0'}))})});
    const review = page.getByRole('button', {name: 'Review', exact: true});
    await expect(page.getByTestId('quote-total')).toHaveText('₱90.00');
    await expect(review).toBeInViewport({ratio: 1});
    await expect(page.getByTestId('quote-total')).toBeInViewport({ratio: 1});
    await row(page, 'Sender and references').scrollIntoViewIfNeeded();
    await expect(review).toBeInViewport({ratio: 1});
    expect(await noHorizontalOverflow(page)).toBe(true);
    const box = (await review.boundingBox())!, dock = (await page.locator('.bottom').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1);
  });
}

for (const [width, height] of [[320, 568], [1440, 900]] as const) test(`the bar with the total never covers what the keyboard is on, ${width}×${height}`, async ({page}) => {
  await page.setViewportSize({width, height});
  await open(page, {stored: written({notes: 'Thank you'})});
  const covered = new Set<string>();
  for (const key of ['Tab', 'Shift+Tab']) for (let step = 0; step < 30; step++) {
    await page.keyboard.press(key);
    const problem = await page.evaluate(async () => {
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const at = document.activeElement, bar = document.querySelector('.editor-bar')?.getBoundingClientRect();
      if (!at?.closest('.editor') || at.closest('.editor-bar') || !bar) return '';
      const under = at.getBoundingClientRect().bottom - bar.top;
      return under > 1 && at.getBoundingClientRect().top < bar.bottom ? `${at.getAttribute('aria-label') ?? at.textContent}: ${Math.round(under)}px` : '';
    });
    if (problem) covered.add(key + ' ' + problem);
  }
  expect([...covered]).toEqual([]);
});

async function reviewThreeItems(page: Page, paid: boolean) {
  const lines = ['Web design', 'Landing page', 'Website care'].map((description, id) => ({
    id, description, quantity: '1', unit: 'set', unit_price: '1500.00', discount_percent: '0', tax_percent: '0',
  }));
  await open(page, {paid, stored: written({lines, notes: 'Thank you for your business.'})});
  await expect(page.getByTestId('quote-total')).toHaveText('₱4,500.00');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  const review = reviewPage(page), name = page.getByRole('dialog', {name: 'Who is this invoice from?'});
  await expect(review.or(name)).toBeVisible();
  if (await name.isVisible()) await answerSender(page);
  await expect(review.locator('.paper-grand')).toContainText('4,500.00');
  return review;
}

for (const paid of [false, true]) test(`invoice review actions leave the paper clear on a tablet and foldable, ${paid ? 'Premium' : 'Free'}`, async ({page}, info) => {
  await page.setViewportSize({width: 1280, height: 720});
  const review = await reviewThreeItems(page, paid);
  const action = review.getByRole('button', {name: paid ? 'Send' : 'Download PDF', exact: true});
  for (const [width, height] of [[1280, 720], [840, 840], [1024, 768]] as const) {
    await page.setViewportSize({width, height});
    await settled(page);
    await expect(action).toBeInViewport({ratio: .98});
    const paper = (await review.locator('.paper').boundingBox())!, controls = (await action.boundingBox())!;
    expect(controls.x).toBeGreaterThanOrEqual(paper.x + paper.width);
    await expect(review.locator('.review-bar')).toContainText('₱4,500.00');
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.screenshot({path: info.outputPath(`review-${width}.png`), animations: 'disabled'});
  }
  await page.setViewportSize({width: 360, height: 640});
  await expect(action).toBeInViewport({ratio: .98});
  expect(await noHorizontalOverflow(page)).toBe(true);
  await page.emulateMedia({media: 'print'});
  // Print hides the app landmarks but exposes the invoice itself.
  await expect(page.locator('.review-page .review-controls')).toBeHidden();
  await expect(page.locator('.review-page .paper-grand')).toBeVisible();
});

test('invoice review gives no download instruction if the file picker is absent', async ({page}) => {
  await page.addInitScript(() => Object.assign(window, {Capacitor: {Plugins: {}}}));
  const review = await reviewThreeItems(page, false);
  await expect(review.getByRole('button', {name: 'Download PDF'})).toHaveCount(0);
  await expect(review).not.toContainText('Download the PDF');
  await expect(review).toContainText('PDF download is unavailable');
});
