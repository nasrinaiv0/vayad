import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {settled} from './helpers';
import type {components} from '../src/schema';
import {identity, prepare} from './sessionFixture';

type Alert = components['schemas']['OwedAlert'];
const CLIENT = 'cc000000-0000-4000-8000-000000000001';
const SEEN = 'vayad.seen-notices.';
const PAID = 'http://127.0.0.1:4174';

const alert = (n: number, kind: Alert['kind'], values: Partial<Alert> = {}): Alert => ({estimate_id: identity(700 + n), kind, client_id: CLIENT,
  client_name: 'Amihan Studio', number: 'EST-' + n, currency: 'PHP', balance: '8250.50', due_date: '2026-12-01', ...values});
const bell = (page: Page) => page.getByRole('banner').getByRole('button', {name: /^Notifications/});
/** A page of its own, never a dialog (owner direction, 26 December). */
const list = (page: Page) => page.getByRole('main').getByRole('region', {name: 'Notifications', exact: true});
const back = (page: Page) => page.getByRole('banner').getByRole('button', {name: /^Back to/});

/** A signed-in person whose clients owe what the test says. */
async function signIn(page: Page, alerts: Alert[], {paid = true, followUps = false} = {}) {
  const world = {alerts, more: 0, broken: false, asked: 0};
  const session = await prepare(page, paid);
  await page.context().route('**/api/v1/personal/receivables/alerts*', route => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(new URL(route.request().url()).searchParams.get('today')).toMatch(/^\d{4}-\d\d-\d\d$/);
    world.asked++;
    return world.broken ? route.fulfill({status: 503, json: {detail: 'Complete draft storage is unavailable'}}) : route.fulfill({json: {alerts: world.alerts, more: world.more}});
  });
  if (followUps) await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: paid, complete_drafts_configured: true, follow_ups_configured: true}});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#home');
  return world;
}

for (const width of [320, 834, 1440]) test(`search, notifications and settings share one capsule at ${width}px`, async ({page}) => {
  await page.setViewportSize({width, height: 800});
  await page.goto('/#home');
  const capsule = page.getByRole('banner').locator('.header-actions');
  const buttons = capsule.getByRole('button');
  await expect(buttons).toHaveCount(3);
  const names = await buttons.evaluateAll(all => all.map(one => (one.getAttribute('aria-label') ?? '').split(',')[0]));
  expect(names).toEqual(['Search', 'Notifications', 'Settings']);
  const boxes = await buttons.evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON() as DOMRect));
  const [left, middle, right] = boxes as [DOMRect, DOMRect, DOMRect];
  for (const box of boxes) { expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44); }
  expect(left.right).toBeCloseTo(middle.left, 0);
  expect(middle.right).toBeCloseTo(right.left, 0);
  // The edge is one hairline, as in the owner's picture.
  expect(await capsule.evaluate(el => getComputedStyle(el).boxShadow)).toMatch(/inset/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('the sample workspace lists its overdue invoices behind the bell', async ({page}) => {
  await page.goto('/#home');
  await expect(bell(page)).toHaveAccessibleName(/^Notifications, \d+ new$/);
  await bell(page).click();
  const overdue = list(page).getByRole('region', {name: 'Overdue'});
  await expect(overdue.getByRole('button').first()).toContainText('Was due');
  await overdue.getByRole('button').first().click();
  await expect(page).toHaveURL(/#invoices\/[\w-]+$/);
  // Back goes the way the person came: the invoice, the notifications, Home.
  await page.getByRole('banner').getByRole('button', {name: 'Back to notifications'}).click();
  await expect(overdue).toBeVisible();
  await page.getByRole('banner').getByRole('button', {name: 'Back to home'}).click();
  await expect(bell(page)).toHaveAccessibleName('Notifications');
});

test('the bell opens a page with Back and the bottom menu, not a pop-up', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#clients');
  await bell(page).click();
  await expect(page).toHaveURL(/#notifications$/);
  await expect(page).toHaveTitle('Notifications · Vayad');
  await expect(page.getByRole('heading', {level: 1, name: 'Notifications'})).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'})).toHaveAttribute('aria-current', 'page');
  await page.getByRole('banner').getByRole('button', {name: 'Notification settings'}).click();
  await expect(page).toHaveURL(/#settings\/notifications$/);
  await page.goBack();
  await expect(list(page)).toBeVisible();
  await page.getByRole('banner').getByRole('button', {name: 'Back to clients'}).click();
  await expect(page).toHaveURL(/#clients$/);
  // A link or a reload has no page before it. Back then goes Home.
  await page.goto('/#notifications');
  await page.reload();
  await page.getByRole('banner').getByRole('button', {name: 'Back to home'}).click();
  await expect(page).toHaveURL(/#home$/);
});

test.describe('signed in', () => {
  test.use({baseURL: PAID, viewport: {width: 390, height: 844}});

  test('the page keeps its size while a sheet opens for the first time', async ({page}) => {
    await signIn(page, [alert(1, 'overdue')]);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', {level: 1, name: 'Home'})).toBeVisible();
    const resting = await main.boundingBox();
    let arrive: () => void = () => {};
    const held = new Promise<void>(resolve => { arrive = resolve; });
    await page.route(/\/SearchDialog[^/]*$/, async route => { await held; await route.continue(); });
    await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
    await expect(page.getByText('Opening…')).toBeVisible();
    expect(await main.boundingBox()).toEqual(resting);
    arrive();
    await expect(page.getByRole('dialog', {name: 'Search'})).toBeVisible();
  });

  test('the bell says what is new, the list opens the client, and seen alerts stay seen', async ({page}) => {
    const world = await signIn(page, [alert(7, 'overdue'), alert(8, 'due_today', {client_id: null, client_name: null, currency: 'USD', balance: '70.00'}), alert(9, 'due_soon', {due_date: '2026-12-31'})]);
    await expect(bell(page)).toHaveAccessibleName('Notifications, 3 new');
    await bell(page).click();
    const overdue = list(page).getByRole('region', {name: 'Overdue'}), soon = list(page).getByRole('region', {name: 'Due soon'});
    await expect(overdue.getByRole('listitem')).toHaveText(/New.*Amihan Studio.*EST-7.*Was due.*₱8,250\.50/);
    await expect(soon.getByRole('listitem')).toHaveText([/Estimate EST-8.*Due today.*\$70\.00/, /Amihan Studio.*EST-9.*Due/]);
    await settled(page);
    expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
    await back(page).click();
    await expect(bell(page)).toHaveAccessibleName('Notifications');
    // Revising an estimate keeps its alert seen. A new one is new.
    world.alerts = [alert(7, 'overdue', {number: 'EST-7B', balance: '100.00'}), alert(10, 'overdue')];
    await page.reload();
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new');
    await bell(page).click();
    await expect(list(page).getByText('New', {exact: true})).toHaveCount(1);
    await list(page).getByRole('button', {name: /EST-7B/}).click();
    await expect(page).toHaveURL(new RegExp('#clients/' + CLIENT));
  });

  test('nothing new shows the mascot, and a failed check can be tried again', async ({page}) => {
    const world = await signIn(page, []);
    await bell(page).click();
    await expect(list(page).getByRole('heading', {name: 'You’re all caught up'})).toBeVisible();
    await expect(list(page).locator('.empty-art img')).toBeVisible();
    await back(page).click();
    world.broken = true;
    await page.reload();
    await bell(page).click();
    const problem = list(page).getByRole('alert');
    await expect(problem).toContainText('Vayad couldn’t check what’s overdue');
    await page.waitForLoadState('networkidle');  // Opening the page checks once more by itself.
    Object.assign(world, {broken: false, alerts: [alert(7, 'overdue')], more: 4});
    await problem.getByRole('button', {name: 'Try again'}).click();
    await expect(list(page).getByRole('region', {name: 'Overdue'}).getByRole('listitem')).toHaveCount(1);
    await list(page).getByRole('button', {name: '4 more in Invoices'}).click();
    await expect(page).toHaveURL(/#invoices$/);
  });

  test('alerts can be turned off, and then nothing is asked for', async ({page}) => {
    const world = await signIn(page, [alert(7, 'overdue'), alert(9, 'due_soon')]);
    await expect(bell(page)).toHaveAccessibleName('Notifications, 2 new');
    await page.goto('/#settings/notifications');
    await page.getByRole('switch', {name: 'Due soon'}).click();
    await page.goto('/#home');
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new');
    await page.goto('/#settings/notifications');
    await page.getByRole('switch', {name: 'In-app notifications'}).click();
    await expect(page.getByRole('switch', {name: 'Overdue'})).toBeDisabled();
    await page.goto('/#home');
    await expect(bell(page)).toHaveAccessibleName('Notifications');
    await page.waitForLoadState('networkidle');
    const asked = world.asked;
    await bell(page).click();
    await expect(list(page).getByRole('heading', {name: 'Notifications are off'})).toBeVisible();
    expect(world.asked).toBe(asked);
    await list(page).getByRole('button', {name: 'Turn on'}).click();
    await expect(list(page).getByRole('region', {name: 'Overdue'})).toBeVisible();
  });

  test('the Free plan asks the server for nothing and says what the bell is for', async ({page}) => {
    const world = await signIn(page, [alert(7, 'overdue')], {paid: false});
    await expect(bell(page)).toHaveAccessibleName('Notifications');
    await bell(page).click();
    await expect(list(page)).toContainText('With Premium, overdue and upcoming payments show here.');
    expect(world.asked).toBe(0);
  });

  test('seen marks leave the device when the account signs out', async ({page}) => {
    await signIn(page, [alert(7, 'overdue')]);
    await bell(page).click();
    await expect(list(page).getByRole('region', {name: 'Overdue'})).toBeVisible();
    await back(page).click();
    const kept = () => page.evaluate(prefix => Object.keys(localStorage).filter(key => key.startsWith(prefix)), SEEN);
    await expect.poll(kept).toHaveLength(1);
    await page.getByRole('button', {name: /Switch account/}).click();
    await page.getByRole('button', {name: 'Log out'}).click();
    await expect.poll(kept).toEqual([]);
  });

  test('a client’s reply shows once follow-ups are on', async ({page}) => {
    await page.context().route('**/api/v1/follow-ups', route => route.fulfill({json: {available: true, paused: false, version: '2026-12-23.5', providers: ['gmail'], items: [
      {id: identity(801), mailbox: 'me@gmail.com', client: 'River Lane', label: 'EST-3', amount: '₱900.00', due_date: '2026-12-01', created_at: '2026-12-01T00:00:00Z',
        status: 'paused', reason: 'question', problem: null, checked_at: null, more_time_at: null, pay_on: null, next_on: null, last_sent_on: null},
      {id: identity(802), mailbox: 'me@gmail.com', client: 'Quiet Co', label: 'EST-4', amount: '₱10.00', due_date: '2026-12-30', created_at: '2026-12-01T00:00:00Z',
        status: 'active', reason: null, problem: null, checked_at: null, more_time_at: null, pay_on: null, next_on: '2026-12-27', last_sent_on: null}]}}));
    await signIn(page, [], {followUps: true});
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new');
    await bell(page).click();
    await expect(list(page).getByRole('region', {name: 'Replies and follow-ups'}).getByRole('listitem')).toHaveText(/River Lane.*EST-3.*They have a question/);
    await list(page).getByRole('button', {name: /River Lane/}).click();
    await expect(page).toHaveURL(/#automation$/);
  });
});
