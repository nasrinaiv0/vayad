import {execFileSync} from 'node:child_process';
import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from '../../apps/web/tests/sessionFixture';

/** The Android app shows these same pages. Every client and amount is made up, and nothing leaves this computer. */
const world = JSON.parse(execFileSync('python3', ['store/world.py'], {encoding: 'utf8'})) as Record<string, unknown>;
const designs = (world['/api/v1/designs/collection'] as {designs: {name: string}[]}).designs;
const SELLER = 'NasrinAI Software Development';
const RIVER = 'cc000000-0000-4000-8000-000000000001';
const DEVICES = {
  phone: {viewport: {width: 412, height: 892}, deviceScaleFactor: 3},
  tablet: {viewport: {width: 1280, height: 800}, deviceScaleFactor: 2},
} as const;

/** Some addresses are asked about one column or one state, and have a reply for each. */
function replyTo(url: URL): unknown {
  const about = ['select', 'state'].flatMap(name => url.searchParams.get(name) === null ? [] : [`${url.pathname}?${name}=${url.searchParams.get(name)}`]);
  return about.map(name => world[name]).find(Boolean) ?? world[url.pathname];
}

async function open(page: Page) {
  // The pictures can be made on a computer without a network, where the page would say that it is offline.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', {get: () => true}));
  const session = await prepare(page, true, SELLER);
  await page.context().route('**/api/v1/personal/**', route => {
    const reply = replyTo(new URL(route.request().url()));
    return reply ? route.fulfill({json: reply}) : route.fulfill({status: 404, json: {detail: 'Not in the made-up business'}});
  });
  // These tables are only read here.
  await page.context().route(/\/rest\/v1\/(?:workspace_clients|invoice_drafts|invoice_draft_snapshots)\?/, route =>
    route.fulfill({json: replyTo(new URL(route.request().url()))}));
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#home');
}

for (const [device, use] of Object.entries(DEVICES)) test.describe(device, () => {
  test.use({baseURL: 'http://127.0.0.1:4174', ...use, hasTouch: true, contextOptions: {reducedMotion: 'reduce'}});
  const save = async (page: Page, name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    await page.screenshot({path: `store/build/android/${device}-${name}.png`});
  };

  test('home, notices and a client', async ({page}) => {
    await open(page);
    await expect(page.getByRole('heading', {level: 1}).first()).toBeVisible();
    await save(page, 'home');
    await page.getByRole('banner').getByRole('button', {name: /^Notifications/}).click();
    await expect(page.getByRole('main').getByRole('region', {name: 'Notifications', exact: true})).toContainText('River Lane Studio');
    await save(page, 'notices');
    await page.goto('/#clients/' + RIVER);
    await expect(page.getByRole('heading', {level: 1, name: 'River Lane Studio'})).toBeVisible();
    await save(page, 'client');
    await page.goto('/#templates');
    await page.getByRole('button', {name: 'See all'}).click();
    await expect(page.getByRole('list', {name: 'All designs'}).getByRole('listitem').nth(4)).toBeVisible();
    await save(page, 'designs');
    await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'});
    await page.goto('/#clients/' + RIVER);
    await expect(page.getByRole('heading', {level: 1, name: 'River Lane Studio'})).toBeVisible();
    await save(page, 'client-dark');
  });

  test('an invoice wears a premium design', async ({page}) => {
    await open(page);
    await page.evaluate(([owner, seller, design]) => {
      const sender = {name: seller, address: '', email: '', phone: '', tax_id: '', website: ''};
      localStorage.setItem('vayad.profile.' + owner, JSON.stringify({use: 'business', name: seller, category: 'technology', design}));
      localStorage.setItem('vayad.draft.' + owner, JSON.stringify({currency: 'PHP', clientName: 'Dirk', issueDate: new Date().toISOString().slice(0, 10), termsDays: 14,
        snapshot: {draft_number: 'INV-0104', sender, presentation: {sender_label: seller, tagline: 'Websites and apps', logo_png: null, design}}, notes: 'Thank you for working with us.', lines: [
          {description: 'Web design', quantity: '3', unit: 'hr', unit_price: '1500.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false},
          {description: 'Landing page', quantity: '1', unit: 'set', unit_price: '3500.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false},
          {description: 'Website care', quantity: '2', unit: 'mo', unit_price: '1000.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false}]}));
    }, [identity(1), SELLER, designs.find(design => design.name === 'Imperial Navy')] as const);
    await page.goto('/#invoices/new');
    await page.reload();
    await expect(page.getByTestId('quote-total')).toHaveText('₱10,000.00');
    await save(page, 'invoice');
    await page.getByRole('button', {name: 'Review', exact: true}).click();
    await expect(page.getByRole('region', {name: 'Review', exact: true}).locator('article.pi')).toBeVisible();
    await save(page, 'preview');
  });

  test('the reminder plan', async ({page}) => {
    await open(page);
    await page.goto('/#automation');
    await expect(page.getByRole('group', {name: 'Reminder plan'})).toBeVisible();
    await expect(page.getByRole('region', {name: 'Running reminders'})).toContainText('INV-0100');
    await save(page, 'automation');
  });

  test('a sentence becomes an invoice', async ({page}) => {
    await open(page);
    const composer = page.locator('#composer-input');
    await composer.click();
    await composer.fill('Invoice Dirk for web design, 3 hours x 1500');
    await page.getByRole('button', {name: 'Send'}).click();
    const chat = page.getByRole('dialog', {name: 'Chat with Aries'});
    await expect(chat.getByRole('region', {name: /^Invoice/})).toContainText('4,500.00');
    await save(page, 'chat');
  });
});
