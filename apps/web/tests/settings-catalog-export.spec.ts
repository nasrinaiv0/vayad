import {readFile} from 'node:fs/promises';
import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn, editLine} from './helpers';

/* Catalog-backed country, language and currency choices; personal export with business profile and
   complete draft snapshots. Supabase is mocked; the catalog and totals come from the real local API. */

async function picker(page: Page, label: string, search: string, code: string) {
  await page.getByRole('button', {name: new RegExp('^' + label)}).click();
  const sheet = page.getByRole('dialog', {name: label});
  await sheet.getByRole('searchbox').fill(search);
  await sheet.getByRole('button', {name: new RegExp('^' + code + '\\b')}).click();
  await expect(sheet).toBeHidden();
}

test('country, language and home currency are searchable ISO choices that never change market eligibility', async ({page}) => {
  await page.goto('/#settings/region');
  await expect(page.getByRole('button', {name: /^Country or region/})).toContainText('Not set');
  await picker(page, 'Country or region', 'philip', 'PH');
  await expect(page.getByRole('button', {name: /^Country or region/})).toContainText('PHPhilippines');
  // The release gate is unchanged by the preference.
  await expect(page.getByText('Under review', {exact: true})).toBeVisible();

  await page.goto('/#settings/language');
  await picker(page, 'Language', 'japan', 'ja');
  await expect(page.getByText(/stays in English until a reviewed translation/)).toBeVisible();

  await page.goto('/#settings/currency');
  // A code without precision is findable but cannot be chosen for pricing.
  await page.getByRole('button', {name: /^Home currency/}).click();
  const sheet = page.getByRole('dialog', {name: 'Home currency'});
  await sheet.getByRole('searchbox').fill('gold');
  await expect(sheet.getByRole('button', {name: /^XAU\b/})).toBeDisabled();
  await expect(sheet.getByText('Not available for pricing')).toBeVisible();
  await sheet.getByRole('searchbox').fill('KWD');
  await sheet.getByRole('button', {name: /^KWD\b/}).click();
  await expect(page.getByRole('button', {name: /^Home currency/})).toContainText('KWD');

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('vayad.preferences') ?? '{}'));
  expect(stored).toMatchObject({country: 'PH', language: 'ja', homeCurrency: 'KWD'});
});

test('totals show each currency at the precision the service returns (0, 2, 3 and 4 digits)', async ({page}) => {
  const cases: Array<[string, string, RegExp]> = [['JPY', '1500', /¥3,000$/], ['PHP', '12.50', /₱25\.00$/], ['KWD', '1.250', /KWD 2\.500$/], ['CLF', '0.1234', /CLF 0\.2468$/]];
  for (const [currency, price, total] of cases) {
    await page.goto('/');
    await page.evaluate(code => {
      localStorage.setItem('vayad.preferences', JSON.stringify({intro: false, homeCurrency: code}));
      localStorage.removeItem('vayad.draft.guest');
    }, currency);
    await page.goto('/#invoices/new');
    await page.reload();
    await editLine(page, 1, {description: 'Work', quantity: '2', unit_price: price});
    await expect(page.getByTestId('quote-total')).toHaveText(total);
  }
});

test('personal export keeps the business profile and complete draft snapshots, and is never saved for a session that ended', async ({page, context}) => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const complete = {id: '93000000-0000-4000-8000-000000000002', created_at: '2026-12-07T01:00:00Z', currency: 'PHP', items: [{quantity: '2', unit_price: '56.00'}],
    snapshot: {version: 1, content: {client_name: 'Example Client', payment_terms_days: 30, reference: 'PO-42', invoice: {currency: 'PHP', items: []}}, totals: {total: '100.80'}}};
  const legacy = {id: '93000000-0000-4000-8000-000000000001', created_at: '2026-11-01T01:00:00Z', currency: 'PHP', items: [{quantity: '1', unit_price: '10.00'}], snapshot: null};
  const profile = {name: 'Example Studio', email: 'hello@example.test'};
  let envelope: Record<string, unknown> = {version: 1, exported_at: '2026-12-07T00:00:00Z', drafts: [complete, legacy], clients: [], recurring_drafts: [],
    recurring_runs: [], privacy_requests: [], business_profile: profile};
  let hold: Promise<void> | null = null;
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/token' || path === '/auth/v1/verify') return route.fulfill({json: {access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (path === '/rest/v1/rpc/export_personal_records') {
      if (hold) await hold;
      return route.fulfill({json: envelope});
    }
    return route.fulfill({json: []});
  });
  await page.goto('/#settings/export');
  await page.getByRole('button', {name: 'Sign in to download'}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await page.goto('/#settings/export');

  let download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download personal records'}).click();
  let json = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(json.business_profile).toEqual(profile);
  expect(json.drafts[0].snapshot).toEqual(complete.snapshot);
  expect(json.drafts[1].snapshot).toBeNull();

  // An older schema without business_profile is normal, not an error.
  const {business_profile: _omitted, ...older} = envelope;
  envelope = older;
  download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download personal records'}).click();
  json = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(json).not.toHaveProperty('business_profile');

  // The session ends (signed out elsewhere) while the file is being prepared: nothing is saved.
  let release = () => undefined as void;
  hold = new Promise<void>(resolve => { release = resolve; });
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await page.getByRole('button', {name: 'Download personal records'}).click();
  await expect(page.getByRole('button', {name: 'Preparing download…'})).toBeVisible();
  await context.clearCookies();
  release();
  await expect(page.getByRole('button', {name: 'Download personal records'})).toBeVisible();
  await page.waitForTimeout(300);
  expect(downloaded).toBe(false);
  await expect(page.getByText('Download started.')).toHaveCount(0);
});
