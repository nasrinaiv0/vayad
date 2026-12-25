import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';
import {noHorizontalOverflow} from './helpers';
import {identity, prepare} from './sessionFixture';

type Alert = components['schemas']['OwedAlert'];
const CLIENT = 'cc000000-0000-4000-8000-000000000001';
const alert = (n: number, kind: Alert['kind'], client_name: string): Alert => ({estimate_id: identity(700 + n), kind, client_id: CLIENT,
  client_name, number: 'EST-' + n, currency: 'PHP', balance: '4500.00', due_date: '2026-12-20'});
const draft = (n: number, client: string, total: string) => ({id: identity(800 + n), client, number: 'EST-' + n, total});

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/** Signs in with the given saved work. The saved profile is what a finished setup leaves behind. */
async function home(page: Page, {paid = true, alerts = [], drafts = [], setUp = false}: {
  paid?: boolean; alerts?: Alert[]; drafts?: ReturnType<typeof draft>[]; setUp?: boolean;
} = {}) {
  const session = await prepare(page, paid);
  const context = page.context();
  await context.route('**/api/v1/personal/receivables/alerts*', route => route.fulfill({json: {alerts, more: 0}}));
  await context.route('**/api/v1/personal/summary*', route => route.fulfill({json: {starts_at: '2026-11-21T00:00:00Z', as_of: '2026-12-21T00:00:00Z', personal_client_count: 2,
    currencies: drafts.length ? [{currency: 'PHP', complete_count: drafts.length, legacy_count: 0, provisional_total: '6400.00'}] : []}}));
  await context.route('https://vayad-fixture.supabase.co/rest/v1/invoice_drafts*', route => route.fulfill({json: drafts.map(({id}) =>
    ({id, currency: 'PHP', created_at: '2026-12-20T02:00:00Z', items: [{quantity: '1', unit_price: '10'}], archive: null}))}));
  await context.route('https://vayad-fixture.supabase.co/rest/v1/invoice_draft_snapshots*', route => route.fulfill({json:
    new URL(route.request().url()).searchParams.get('select')?.startsWith('draft_id') ? drafts.map(({id, ...rest}) => ({draft_id: id, ...rest})) : []}));
  if (setUp) await context.route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => route.fulfill({json: [{profile: {use: 'business', name: 'River Lane Studio'}}]}));
  await session.login();
  if (!setUp) await page.getByText('Skip for now').click();
  await page.goto('/#home');
  await expect(page.getByRole('heading', {name: 'Home', level: 1})).toBeVisible();
}
const headings = (page: Page) => page.locator('main').getByRole('heading', {level: 2}).allTextContents();

test('Home shows what is owed, the totals, the saved drafts, then the shortcuts', async ({page}) => {
  await home(page, {alerts: [alert(102, 'overdue', 'Amihan Studio'), alert(104, 'due_soon', 'Kape Norte')], drafts: [draft(1, 'Haven Interiors', '6400.00')], setUp: true});
  await expect(page.getByRole('heading', {name: 'Recent drafts'})).toBeVisible();
  expect(await headings(page)).toEqual(['Needs attention', 'Draft totals', 'Recent drafts', 'Shortcuts']);
  const owed = page.getByRole('region', {name: 'Needs attention'}).getByRole('listitem');
  await expect(owed).toHaveCount(2);
  await expect(owed.first()).toContainText('Amihan Studio');
  await expect(owed.first()).toContainText('4,500.00');
  await expect(page.getByRole('region', {name: 'Recent drafts'}).getByRole('listitem')).toContainText('Haven Interiors');
  // Setup is finished, so it isn't offered again.
  await expect(page.getByRole('button', {name: /Set up your business/})).toHaveCount(0);
  await expect(page.locator('main .button.primary')).toHaveCount(1);
  await owed.first().getByRole('button').click();
  await expect(page).toHaveURL(new RegExp('#clients/' + CLIENT));
});

test('the switches of the bell also decide what Home lists', async ({page}) => {
  await home(page, {alerts: [alert(102, 'overdue', 'Amihan Studio'), alert(104, 'due_soon', 'Kape Norte')]});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: false, overdueAlerts: false})));
  await page.reload();
  const owed = page.getByRole('region', {name: 'Needs attention'}).getByRole('listitem');
  await expect(owed).toHaveCount(1);
  await expect(owed).toContainText('Kape Norte');
});

test('more than three payments lead to the whole list', async ({page}) => {
  await home(page, {alerts: [1, 2, 3, 4].map(n => alert(n, 'overdue', 'Client ' + n))});
  await expect(page.getByRole('region', {name: 'Needs attention'}).getByRole('listitem')).toHaveCount(3);
  await page.getByRole('button', {name: 'See all'}).click();
  await expect(page.getByRole('dialog', {name: 'Notifications'}).getByRole('listitem')).toHaveCount(4);
});

for (const paid of [true, false]) test(`a new ${paid ? 'subscriber' : 'free account'} gets one clear start`, async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await home(page, {paid});
  const main = page.locator('main');
  await expect(main.locator('.button.primary')).toHaveCount(1);
  await expect(main.getByRole('heading', {name: /Draft totals|Recent drafts|Needs attention/})).toHaveCount(0);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await main.locator('.button.primary').click();
  await expect(page).toHaveURL(/#invoices\/new/);
});

test('a saved draft opens from Home, and a failed load can be tried again', async ({page}) => {
  const saved = draft(1, 'Haven Interiors', '6400.00');
  await home(page, {drafts: [saved]});
  await page.context().route('**/api/v1/personal/drafts/*', route => route.fulfill({status: 404, json: {detail: 'Unavailable'}}));
  await page.getByRole('button', {name: /^Haven Interiors/}).click();
  await expect(page.getByRole('region', {name: 'Recent drafts'}).getByRole('alert')).toContainText('no longer available');
  await expect(page.getByRole('button', {name: /^Haven Interiors/})).toBeEnabled();
});
