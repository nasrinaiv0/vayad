import {execFileSync} from 'node:child_process';
import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from '../../apps/web/tests/sessionFixture';

/** The Android app shows these same pages. Every client and amount is made up, and nothing leaves this computer. */
const world = JSON.parse(execFileSync('python3', ['store/world.py'], {encoding: 'utf8'})) as Record<string, unknown>;
const designs = (world['/api/v1/designs/collection'] as {designs: {name: string}[]}).designs;
const RIVER = 'cc000000-0000-4000-8000-000000000001';
const DEVICES = {
  phone: {viewport: {width: 412, height: 892}, deviceScaleFactor: 3},
  tablet: {viewport: {width: 1280, height: 800}, deviceScaleFactor: 2},
} as const;

async function open(page: Page) {
  const session = await prepare(page, true, 'NasrinAI Software Development');
  await page.context().route('**/api/v1/personal/**', route => {
    const reply = world[new URL(route.request().url()).pathname];
    return reply ? route.fulfill({json: reply}) : route.fulfill({status: 404, json: {detail: 'Not in the made-up business'}});
  });
  // These tables are only read here. A question about one column has its own reply.
  await page.context().route(/\/rest\/v1\/(?:workspace_clients|invoice_drafts|invoice_draft_snapshots)\?/, route => {
    const {pathname, searchParams} = new URL(route.request().url());
    return route.fulfill({json: world[`${pathname}?select=${searchParams.get('select')}`] ?? world[pathname]});
  });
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
    await expect(page.getByRole('dialog', {name: 'Notifications'})).toContainText('River Lane Studio');
    await save(page, 'notices');
    await page.keyboard.press('Escape');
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
    await page.evaluate(([owner, design]) => {
      localStorage.setItem('vayad.profile.' + owner, JSON.stringify({use: 'business', name: 'NasrinAI Software Development', category: 'technology', design}));
      localStorage.setItem('vayad.draft.' + owner, JSON.stringify({currency: 'PHP', clientName: 'Dirk', issueDate: new Date().toISOString().slice(0, 10), termsDays: 14,
        notes: 'Thank you for working with us.', lines: [
          {description: 'Web design', quantity: '3', unit: 'hr', unit_price: '1500.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false},
          {description: 'Landing page', quantity: '1', unit: 'set', unit_price: '3500.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false},
          {description: 'Website care', quantity: '2', unit: 'mo', unit_price: '1000.00', discount_percent: '0', tax_percent: '0', tax_inclusive: false}]}));
    }, [identity(1), designs.find(design => design.name === 'Imperial Navy')] as const);
    await page.goto('/#invoices/new');
    await page.reload();
    await expect(page.getByTestId('quote-total')).toHaveText('₱10,000.00');
    await save(page, 'invoice');
    await page.getByRole('button', {name: 'Review & finalize'}).click();
    await expect(page.getByRole('dialog', {name: 'Review draft'}).locator('article.pi')).toBeVisible();
    await save(page, 'preview');
  });

  test('the reminder plan', async ({page}) => {
    await open(page);
    await page.goto('/#automation');
    await expect(page.getByRole('group', {name: 'Invoice workflow'})).toBeVisible();
    await expect(page.locator('#group-preview')).toBeVisible();
    await save(page, 'automation');
  });

  test('a sentence becomes an invoice', async ({page}) => {
    await open(page);
    const composer = page.locator('#composer-input');
    await composer.click();
    await composer.fill('Invoice Dirk for web design, 3 hours x 1500');
    await page.getByRole('button', {name: 'Send'}).click();
    const chat = page.getByRole('dialog', {name: 'Chat with Aries'});
    await expect(chat.getByRole('region', {name: 'Invoice draft'})).toContainText('4,500.00');
    await save(page, 'chat');
  });
});
