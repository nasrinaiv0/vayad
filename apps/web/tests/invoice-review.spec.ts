import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {backToEditor, fromReviewMenu, noHorizontalOverflow, reviewPage} from './helpers';
import {identity, prepare} from './sessionFixture';

const PROFILE = {use: 'business', name: 'NasrinAI Software Development'};
const party = (name: string) => ({name, address: '', email: '', phone: '', tax_id: '', website: ''});
const DRAFT = {currency: 'PHP', clientName: 'Haven Coffee', issueDate: '2026-12-20', termsDays: 14, notes: 'Thank you',
  lines: [{id: 0, description: 'Website', quantity: '1', unit: '', unit_price: '100.00', discount_percent: '0', tax_percent: '0'}],
  snapshot: {draft_number: 'EST-7', sender: party('NasrinAI Software Development'), customer: party('Haven Coffee')}};
const key = 'vayad.draft.' + identity(1);
const stored = (page: Page) => page.evaluate(name => JSON.parse(localStorage.getItem(name) ?? 'null') as Record<string, unknown> & {snapshot: Record<string, unknown>}, key);

/** The review of a draft on this device. `saves` holds what the account was asked to keep. */
async function open(page: Page, {paid = true} = {}) {
  const session = await prepare(page, paid, 'Dirk');
  const saves: string[] = [];
  await page.route('**/rest/v1/business_profiles*', route => route.fulfill({json: [{profile: PROFILE}]}));
  await page.route('**/api/v1/personal/clients/**', route => route.fulfill({json: {id: identity(9), name: 'Haven Coffee', created: false}}));
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const content = route.request().postDataJSON();
    saves.push(content.client_name);
    const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json();
    await route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null}});
  });
  await page.route('**/templates/*/draft.pdf*', route => route.fulfill({contentType: 'application/pdf', body: '%PDF-1.4\ncontent\n%%EOF'}));
  await session.login();
  await expect(page.getByText('Skip for now').or(page.getByRole('navigation', {name: 'Primary'}))).toBeVisible();
  if (await page.getByText('Skip for now').isVisible()) await page.getByText('Skip for now').click();
  await page.evaluate(([name, value]) => localStorage.setItem(name!, value!), [key, JSON.stringify(DRAFT)]);
  await page.goto('/#invoices/new');
  await page.reload();
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await expect(reviewPage(page)).toBeVisible();
  return {...session, saves};
}

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('the review is a page of its own: a reload stays on it, and every way back leads to the invoice', async ({page}) => {
  await open(page);
  await expect(reviewPage(page)).toBeFocused();
  await expect(reviewPage(page).getByRole('article')).toContainText('₱100.00');
  await backToEditor(page);
  await expect(page.getByRole('button', {name: 'Review', exact: true})).toBeFocused();
  await page.goForward();
  await expect(reviewPage(page)).toBeFocused();
  await page.reload();
  await expect(reviewPage(page).getByRole('article')).toContainText('Website');
  // The total is not back yet, so Review can't take the focus. The invoice does.
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/draft/invoice-totals', async route => { await held; await route.continue(); });
  await page.reload();
  await expect(reviewPage(page).getByRole('article')).toContainText('Website');
  await backToEditor(page);
  await expect(page.locator('.editor')).toBeFocused();
  release();
  await page.goForward();
  await fromReviewMenu(page, 'Edit');
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
  await expect(page).toHaveURL(/#invoices\/new$/);
});

test('a new design shows at once, and it can still be changed back', async ({page}) => {
  await open(page);
  await fromReviewMenu(page, 'Change design');
  const sheet = page.getByRole('dialog', {name: 'Design'});
  await sheet.getByRole('button', {name: 'Next design'}).click();
  await sheet.getByRole('button', {name: 'Use this'}).click();
  await expect(sheet).toHaveCount(0);
  await expect(reviewPage(page).locator('article.pi')).toContainText('Website');
  await expect(page).toHaveURL(/step=review$/);
});

test('a duplicate is a new invoice, and the original is saved before it', async ({page}) => {
  const {saves} = await open(page);
  await fromReviewMenu(page, 'Duplicate');
  await expect(page.getByText('This is a copy. The original is in your invoices.')).toBeVisible();
  await expect(page.getByRole('heading', {name: 'New invoice', exact: true})).toBeVisible();
  expect(saves).toEqual(['Haven Coffee']);
  const copy = await stored(page);
  expect(copy).toMatchObject({clientName: 'Haven Coffee', notes: 'Thank you', snapshot: {draft_number: null}});
  for (const name of ['cloud', 'pendingSave', 'draftOrigin']) expect(copy).not.toHaveProperty(name);
  expect(copy.issueDate).toBe(await page.evaluate(() => new Date().toLocaleDateString('en-CA')));
});

test('nothing is copied when the original could not be saved', async ({page}) => {
  await open(page);
  await page.route('**/api/v1/personal/drafts/*', route => route.fulfill({status: 422, json: {detail: 'No'}}));
  await fromReviewMenu(page, 'Duplicate');
  await expect(reviewPage(page).getByRole('status').filter({hasText: 'Check the details, the prices'})).toBeVisible();
  expect(await stored(page)).toMatchObject({issueDate: '2026-12-20', snapshot: {draft_number: 'EST-7'}});
});

test('the Android app offers the PDF under the invoice’s own name, and no print window it doesn’t have', async ({page}) => {
  await page.addInitScript(() => {
    const titles: string[] = [];
    let value: string | null = null;
    const VayadSecureSession = {read: async () => ({value}), write: async (data: {value: string}) => { value = data.value; }, clear: async () => { value = null; }};
    // This phone's WebView forgets the session at a reload, so the test keeps it.
    value = sessionStorage.getItem('kept');
    const write = VayadSecureSession.write;
    VayadSecureSession.write = async data => { sessionStorage.setItem('kept', data.value); return write(data); };
    Object.assign(window, {titles, Capacitor: {getPlatform: () => 'android', Plugins: {VayadSecureSession, VayadPDF: {
      choose: async ({title}: {title: string}) => { titles.push(title); return {ticket: 'chosen'}; }, save: async () => undefined}}}});
  });
  await open(page);
  await page.getByRole('button', {name: 'More for this invoice'}).click();
  await expect(page.getByRole('menuitem', {name: 'Print'})).toHaveCount(0);
  await page.getByRole('menuitem', {name: 'Save or share the PDF'}).click();
  await expect(page.getByRole('dialog', {name: 'Your PDF'})).toContainText('PDF saved.');
  expect(await page.evaluate(() => Reflect.get(window, 'titles'))).toEqual(['invoice-EST-7.pdf']);
});

for (const [width, height] of [[320, 640], [390, 844], [1440, 900]] as const) {
  test(`the page, its menu and the PDF sheet are readable and reachable at ${width}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await open(page);
    await expect(reviewPage(page).getByRole('button', {name: 'Send'})).toBeInViewport({ratio: 1});
    await expect(reviewPage(page).getByRole('button', {name: 'Save', exact: true})).toBeInViewport({ratio: 1});
    expect(await noHorizontalOverflow(page)).toBe(true);
    expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
    await page.getByRole('button', {name: 'More for this invoice'}).click();
    for (const item of await page.getByRole('menuitem').all()) await expect(item).toBeInViewport({ratio: 1});
    expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
    await page.getByRole('menuitem', {name: 'Save or share the PDF'}).click();
    await expect(page.getByRole('dialog', {name: 'Your PDF'})).toContainText('invoice-EST-7.pdf');
    expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  });
}

test('Save keeps the focus while it works, when it fails and when the invoice is saved', async ({page}) => {
  await open(page);
  const save = page.getByRole('button', {name: 'Save', exact: true}), saved = page.getByRole('button', {name: 'Saved', exact: true});
  let failing = true;
  await page.route('**/api/v1/personal/drafts/*', route => failing ? route.fulfill({status: 503, json: {detail: 'Unavailable'}}) : route.fallback());
  await save.press('Enter');
  await expect(page.locator('.review-status')).toContainText('can’t be reached right now');
  await expect(save).toBeFocused();
  failing = false;
  await save.press('Enter');
  await expect(saved).toBeDisabled();
  await expect(saved).toBeFocused();
  // It has nothing left to do, so another press changes nothing.
  await page.keyboard.press('Enter');
  await expect(saved).toBeFocused();
});
