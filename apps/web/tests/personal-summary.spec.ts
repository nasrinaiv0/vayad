import {expect, test, type Page, type Route} from '@playwright/test';
import {completeEmailSignIn, noHorizontalOverflow} from './helpers';

const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
const summary = {
  starts_at: '2026-11-08T12:00:00Z', as_of: '2026-12-08T12:00:00Z', personal_client_count: 3,
  currencies: [
    {currency: 'KWD', complete_count: 1, legacy_count: 0, provisional_total: '9007199254740993.021'},
    {currency: 'JPY', complete_count: 2, legacy_count: 1, provisional_total: '1400'},
    {currency: 'PHP', complete_count: 0, legacy_count: 2, provisional_total: null},
  ],
};

// Playwright discards fetched responses when a test ends, so let a running handler finish first.
test.afterEach(({page}) => page.unrouteAll({behavior: 'wait'}));

const owed = {clients: [], money: [
  {currency: 'KWD', due: '9007199254740993.021', due_count: 2, overdue: '0.000', overdue_count: 0},
  {currency: 'JPY', due: '800', due_count: 1, overdue: '600', overdue_count: 3},
]};

async function personalHome(page: Page, reply: (route: Route, period: string) => Promise<void>, enabled = true) {
  await page.addInitScript(owner => sessionStorage.setItem('vayad.onboarding.offered.' + owner, '1'), uid);
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), personal_summary_configured: enabled}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
        created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}},
    }});
    return route.fulfill({json: []});
  });
  await page.route('**/api/v1/personal/summary*', route => {
    const req = route.request();
    expect(req.headers().authorization).toBe('Bearer ' + token);
    expect(req.headers()['x-vayad-workspace']).toBe('personal');
    return reply(route, new URL(req.url()).searchParams.get('period') ?? '');
  });
  await page.route('**/api/v1/personal/receivables?*', route => route.fulfill({json: owed}));
  await page.goto('/#home');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await expect(page.getByRole('button', {name: /studio@example\.test.*Switch account/})).toBeVisible();
}

test('Home says what is due, late and invoiced, keeps every currency exact, and clears on logout', async ({page}) => {
  await page.setViewportSize({width: 320, height: 680});
  await personalHome(page, (route, period) => route.fulfill({json: period === '30d' ? summary : {...summary, currencies: []}}));
  const panel = page.getByRole('region', {name: 'Your money'});
  await expect(panel.getByRole('button')).toHaveText([/^Due 2 invoices KWD 9,007,199,254,740,993\.021$/, /^Overdue 3 invoices ¥600$/, /^Due 1 invoice ¥800$/]);
  await expect(panel).toContainText('KWD 9,007,199,254,740,993.021');
  await expect(panel).toContainText('¥1,400');
  await expect(panel).toContainText('2 older invoices in PHP have no total');
  await expect(panel).toContainText('1 older invoice in JPY has no total');
  await expect(panel).not.toContainText('₱0');
  expect(await noHorizontalOverflow(page)).toBeTruthy();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
  await page.getByLabel('Invoiced in').selectOption('7d');
  await expect(panel).toContainText('Nothing in this period.');
  await expect(panel).not.toContainText('¥1,400');
  await page.getByLabel('Invoiced in').selectOption('30d');
  await expect(panel).toContainText('¥1,400');
  // An open amount leads to its invoices.
  await panel.getByRole('button', {name: /^Overdue/}).click();
  await expect(page).toHaveURL(/#invoices\?status=overdue$/);
  await page.goto('/#home');
  await expect(panel).toContainText('¥1,400');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('button', {name: 'Log out'}).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('¥1,400');
});

test('personal Home respects capability and keeps an unconfigured account free of sample amounts', async ({page}) => {
  let requests = 0;
  await personalHome(page, async route => { requests++; await route.fulfill({json: summary}); }, false);
  await expect(page.getByText('Your invoices, organised')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Total collected');
  expect(requests).toBe(0);
});

test('Home rejects malformed money and offers recovery for unavailable, oversized and private responses', async ({page}) => {
  let reply = 503;
  await personalHome(page, (route, period) => {
    if (period === '90d') return route.fulfill({status: 422, json: {}});
    if (period === '7d') return route.fulfill({status: 403, json: {}});
    return route.fulfill({status: reply, json: {...summary, currencies: [{...summary.currencies[0], provisional_total: '1.23'}]}});
  });
  const retry = page.getByRole('button', {name: 'Try again'});
  await expect(retry).toBeVisible();
  reply = 200;
  await retry.click();
  await expect(retry).toBeVisible();
  await expect(page.locator('main')).not.toContainText('1.23');
  await page.getByLabel('Invoiced in').selectOption('90d');
  await expect(page.getByRole('alert')).toContainText('Choose a shorter period.');
  await page.getByLabel('Invoiced in').selectOption('7d');
  await page.getByRole('button', {name: 'Sign in again'}).click();
  await expect(page.getByRole('dialog').getByLabel('Email address')).toBeVisible();
});

test('what clients owe can fail on its own, keeps the rest, and can be tried again', async ({page}) => {
  await personalHome(page, route => route.fulfill({json: {starts_at: '2026-11-14T02:00:00Z', as_of: '2026-12-14T02:00:00Z', personal_client_count: 1,
    currencies: [{currency: 'PHP', complete_count: 1, legacy_count: 0, provisional_total: '900.00'}]}}));
  await page.route('**/api/v1/personal/receivables?*', route => route.fulfill({status: 503}));
  await page.reload();
  const panel = page.getByRole('region', {name: 'Your money'});
  await expect(panel.getByRole('alert')).toContainText('Some amounts couldn’t be loaded.');
  await expect(panel).toContainText('₱900.00');
  await expect(panel).not.toContainText('Nothing is due');
  await page.route('**/api/v1/personal/receivables?*', route => route.fulfill({json: {clients: [], money: []}}));
  await panel.getByRole('button', {name: 'Try again'}).click();
  await expect(panel).toContainText('Nothing is due right now.');
  await expect(panel.getByRole('alert')).toHaveCount(0);
});
