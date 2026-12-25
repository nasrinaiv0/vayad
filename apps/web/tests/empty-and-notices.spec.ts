import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({viewport: {width: 390, height: 844}});

/** Every screen with nothing to show: the fox, a title, one line and at most one action, all on the centre line. */
async function hasMascot(page: Page, title: string | RegExp) {
  const empty = page.locator('.empty').filter({has: page.getByRole('heading', {name: title})}).or(page.locator('.empty').filter({hasText: title})).first();
  await expect(empty).toBeVisible();
  const art = empty.locator('.empty-art img');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('src', /^\/fox\/(welcome|working)\.webp$/);
  await expect.poll(() => art.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(await empty.locator('.button').count()).toBeLessThanOrEqual(1);
  const off = await empty.evaluate(el => {
    const box = el.getBoundingClientRect(), middle = box.left + box.width / 2;
    return [...el.querySelectorAll(':scope > .empty-art, :scope > h3, :scope > p, :scope > .button')].map(part => {
      const at = part.getBoundingClientRect();
      return Math.abs(at.left + at.width / 2 - middle);
    });
  });
  expect(Math.max(...off)).toBeLessThanOrEqual(1);
}

test('searches with no result show the mascot', async ({page}) => {
  await page.goto('/#invoices');
  await page.getByRole('searchbox', {name: 'Search invoices'}).fill('zzzz');
  await hasMascot(page, 'No matching invoices');
  await page.goto('/#clients');
  await page.getByRole('searchbox', {name: 'Search clients'}).fill('zzzz');
  await hasMascot(page, 'No matching clients');
  await page.goto('/#settings');
  await page.getByRole('searchbox', {name: 'Search settings'}).fill('zzzz');
  await hasMascot(page, /No settings match/);
  await page.goto('/#home');
  await page.getByRole('button', {name: 'Search', exact: true}).click();
  await page.getByRole('searchbox', {name: 'Search Vayad'}).fill('zzzz');
  await hasMascot(page, /No results/);
});

test.describe('signed in', () => {
  test.use({baseURL: 'http://127.0.0.1:4174'});
  test('a new account sees the mascot where its records will be', async ({page}) => {
    const {login} = await prepare(page, true);
    await login();
    await page.getByText('Skip for now').click();
    await page.goto('/#clients');
    await hasMascot(page, 'No clients yet');
    await page.goto('/#invoices');
    await hasMascot(page, /No (saved drafts|issued invoices) yet/);
  });
});

test('notices and disclaimers sit on the centre line of their card', async ({page}) => {
  for (const route of ['settings/appearance', 'settings/notifications', 'invoices/new']) {
    await page.goto('/#' + route);
    const notes = page.locator('.fine-print:visible');
    await expect(notes.first()).toBeVisible();
    const placed = await notes.evaluateAll(list => list.filter(el => !el.closest('li, .timeline, .rows')).map(el => {
      const at = el.getBoundingClientRect(), box = el.parentElement!.getBoundingClientRect();
      return {text: el.textContent!.slice(0, 50), align: getComputedStyle(el).textAlign, off: Math.round(Math.abs(at.left + at.width / 2 - box.left - box.width / 2))};
    }));
    for (const note of placed) expect(note, route).toMatchObject({align: 'center', off: 0});
  }
});

test.describe('messages', () => {
  test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
  test('an error stays until it is closed, also over an open sheet', async ({page}) => {
    const {login} = await prepare(page);
    await login();
    await page.getByText('Skip for now').click();
    await page.clock.install();
    // Following an expired email link while signed in.
    await page.goto('/?back=1#error=access_denied&error_code=otp_expired');
    const error = page.getByRole('alert').filter({hasText: 'expired'});
    await expect(error).toBeVisible();
    await page.clock.runFor(30_000);
    await expect(error).toBeVisible();
    await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
    const search = page.getByRole('dialog', {name: 'Search'});
    await expect(search.getByRole('alert')).toBeVisible();
    const close = search.getByRole('button', {name: 'Dismiss'});
    expect(await close.evaluate(button => button instanceof HTMLElement ? Math.min(button.offsetWidth, button.offsetHeight) : 0)).toBeGreaterThanOrEqual(44);
    await close.click();
    await page.clock.runFor(400);
    await expect(error).toHaveCount(0);
    await expect(search).toBeVisible();
  });
});

test('a confirmation can be read for five seconds, then leaves by itself', async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {value: {writeText: () => Promise.resolve()}}));
  await page.clock.install();
  await page.goto('/#invoices');
  await page.getByRole('button', {name: /^More actions for INV-/}).first().click();
  await page.getByRole('menuitem', {name: 'Copy number'}).click();
  const message = page.locator('.toast').filter({hasText: 'copied'});
  await expect(message).toBeVisible();
  await page.clock.runFor(4_500);
  await expect(message).toBeVisible();
  await page.clock.runFor(1_000);
  await expect(message).toHaveCount(0);
});
