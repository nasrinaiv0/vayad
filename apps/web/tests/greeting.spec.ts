import {expect, test, type Page} from '@playwright/test';
import {firstName, greetingAt} from '../src/lib/greeting';
import {noHorizontalOverflow} from './helpers';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

async function home(page: Page, name: string, hour = 9, minute = 30, alerts: readonly object[] = []) {
  // The browser's own clock and time zone decide, as on a person's phone.
  await page.clock.setFixedTime(new Date(2026, 11, 25, hour, minute));
  const {login} = await prepare(page, true, name);
  await page.context().route('**/api/v1/personal/receivables/alerts*', route => route.fulfill({json: {alerts, more: 0}}));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#home');
  await expect(page.getByRole('heading', {name: 'Home', level: 1})).toBeVisible();
  return page.getByRole('banner').locator('.profile-label');
}

test('the greeting follows the hour, and an email address is never a name', () => {
  expect([0, 4, 5, 11, 12, 17, 18, 23].map(greetingAt)).toEqual(['Good evening', 'Good evening', 'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening']);
  expect([firstName('Dana Reyes'), firstName('  ', undefined, 'Ana Cruz'), firstName('dana@example.test'), firstName('山田太郎'), firstName()]).toEqual(['Dana', 'Ana', '', '山田太郎', '']);
});

test('the header greets by name and changes when someone comes back later in the day', async ({page}) => {
  const greeting = await home(page, 'Dana Reyes', 11, 50);
  await expect(greeting).toHaveText('Good morningDana');
  await page.clock.setFixedTime(new Date(2026, 11, 25, 12, 5));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(greeting).toHaveText('Good afternoonDana');
  await expect(page.locator('.profile-avatar')).toHaveAttribute('data-sky', 'day');
  // Returning to the page also refreshes the plan. Finish intercepted requests before
  // Playwright closes the context and disposes the fixture's response.
  await page.context().unrouteAll({behavior: 'wait'});
});

for (const width of [320, 390, 834, 1440]) test(`at ${width}px the greeting stands between the account and the tools`, async ({page}) => {
  await page.setViewportSize({width, height: 700});
  const greeting = await home(page, 'Bartholomew-Alexander Montgomery', 14);
  const box = await greeting.boundingBox(), avatar = await page.locator('.profile-avatar').boundingBox(), tools = await page.locator('.header-actions').boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(avatar!.x + avatar!.width);
  expect(box!.x + box!.width).toBeLessThanOrEqual(tools!.x);
  expect(await noHorizontalOverflow(page)).toBe(true);
  // The greeting itself is never cut, even beside a long name.
  expect(await greeting.locator('small').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('without a name the greeting stands alone, and the address isn’t shown', async ({page}) => {
  const greeting = await home(page, '', 20);
  await expect(greeting).toHaveText('Good eveningPersonal workspace');
});

test('the page’s title takes the greeting’s place while the page is scrolled', async ({page}) => {
  await page.setViewportSize({width: 390, height: 420});
  const greeting = await home(page, 'Dana Reyes');
  await expect(greeting).toHaveCSS('opacity', '1');
  await page.locator('main').evaluate(main => { main.scrollTo(0, 400); document.scrollingElement!.scrollTo(0, 400); });
  await expect(page.locator('.passed-title')).toHaveCSS('opacity', '1');
  await expect(greeting).toHaveCSS('opacity', '0');
});

const owed = (n: number, kind: 'overdue' | 'due_soon') => ({estimate_id: identity(700 + n), kind, client_id: identity(1), client_name: 'Amihan Studio', number: 'EST-' + n, currency: 'PHP', balance: '4500.00', due_date: '2026-12-20'});
for (const [what, alerts, line] of [['late payments', [owed(1, 'overdue'), owed(2, 'overdue'), owed(3, 'due_soon')], '2 overdue'], ['payments that are due soon', [owed(3, 'due_soon')], '1 due soon'], ['nothing owed', [], 'All caught up']] as const)
  test(`after the greeting its line tells about ${what}, and stays on other pages`, async ({page}) => {
    const greeting = await home(page, 'Dana Reyes', 21, 30, alerts);
    await expect(greeting).toHaveText('Good eveningDana');
    await expect(page.locator('.profile-avatar')).toHaveAttribute('data-sky', 'night');
    await expect(greeting).toHaveText(line + 'Dana', {timeout: 8000});
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
    await expect(greeting).toHaveText(line + 'Dana');
  });

test('nothing is said about payments when the bell doesn’t show them or Vayad couldn’t look', async ({page}) => {
  const greeting = await home(page, 'Dana Reyes');
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: false, overdueAlerts: false})));
  await page.reload();
  await expect(greeting).toHaveText('Good morningDana');
  await page.waitForTimeout(4200);
  await expect(greeting).toHaveText('Good morningDana');
});
