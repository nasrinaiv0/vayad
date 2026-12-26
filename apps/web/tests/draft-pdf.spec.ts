import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';
import {completeEmailSignIn, emptyAccount, fromReviewMenu, reviewPage} from './helpers';

const owner = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: owner, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
const PDF_ITEM = 'Save or share the PDF';
const draftPath = '**/api/v1/templates/*/draft.pdf*';

async function openReview(page: Page, layout: 'catalog' | 'custom' | 'standard' = 'standard') {
  const design = layout === 'custom' ? (await (await page.request.post('/api/v1/designs/generate', {data: {
    use: 'business', category: 'consulting', style: 'classic', palette_hint: [], count: 1,
  }})).json() as components['schemas']['DesignSet']).designs[0] : null;
  if (layout === 'custom') expect(design).toBeTruthy();
  await page.addInitScript(({owner, layout, design}) => {
    localStorage.setItem('vayad.draft.' + owner, JSON.stringify({
      currency: 'PHP', clientName: 'Fictional Studio', issueDate: '2026-12-01', termsDays: 30, notes: 'Review',
      lines: [{description: 'Λογότυπο', quantity: '2', unit_price: '112.00', tax_percent: '12', tax_inclusive: true}],
      snapshot: {reference: 'PO-22', presentation: {sender_label: 'Fictional sender', tagline: '', design,
        catalog_template: layout === 'catalog' ? {id: 'VAY-090', orientation: 'landscape'} : null}},
    }));
  }, {owner, layout, design});
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: owner, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
        created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}},
    }});
    return route.fulfill({json: []});
  });
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await expect(reviewPage(page)).toBeVisible();
  return page.getByRole('dialog', {name: 'Your PDF'});
}

test('an explicit PDF download uses the reviewed draft, current session and selected template', async ({page}) => {
  const sample = await page.request.get('/api/v1/templates/VAY-001/sample.pdf');
  expect(sample.ok()).toBe(true);
  const bytes = await sample.body();
  let calls = 0;
  await page.route(draftPath, async route => {
    calls++;
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.url().endsWith('/api/v1/templates/VAY-090/draft.pdf?orientation=landscape')).toBe(true);
    expect(request.headers().authorization).toBe('Bearer ' + token);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    expect(request.postDataJSON()).toMatchObject({
      client_name: 'Fictional Studio', reference: 'PO-22', payment_terms_days: 30,
      presentation: {catalog_template: {id: 'VAY-090', orientation: 'landscape'}},
      invoice: {issue_date: '2026-12-01', due_date: '2026-12-31', currency: 'PHP', notes: 'Review',
        items: [{description: 'Λογότυπο', unit_price: '112.00', quantity: '2', tax_inclusive: true}]},
    });
    expect(request.postDataJSON()).not.toHaveProperty('totals');
    await route.fulfill({contentType: 'application/pdf', headers: {'Cache-Control': 'private, no-store'}, body: bytes});
  });
  await openReview(page, 'catalog');
  expect(calls).toBe(0);
  const wait = page.waitForEvent('download');
  await fromReviewMenu(page, PDF_ITEM);
  const download = await wait;
  // The file is named after the invoice's number, so it can be found again.
  expect(download.suggestedFilename()).toBe('invoice-INV-0001.pdf');
  expect(await download.failure()).toBeNull();
  expect(calls).toBe(1);
});

test('export errors leave the draft intact and allow another try, and print stays available', async ({page}) => {
  const sheet = await openReview(page);
  const downloads: string[] = [];
  page.on('download', file => downloads.push(file.suggestedFilename()));
  for (const [index, [status, contentType, body, hint]] of ([
    [503, 'application/json', 'private detail', 'Try again'],
    [422, 'application/json', 'private detail', 'this text or layout'],
    [401, 'application/json', 'private detail', 'Sign in again'],
    [403, 'application/json', 'private detail', 'access to this design'],
    [200, 'text/html', 'private detail', 'Try again'],
    [200, 'application/pdf', 'invalid document', 'Try again'],
  ] as const).entries()) {
    await page.route(draftPath, route => route.fulfill({status, contentType, body}), {times: 1});
    if (index) await sheet.getByRole('button', {name: 'Try again'}).click();
    else await fromReviewMenu(page, PDF_ITEM);
    await expect(sheet.getByRole('alert')).toContainText(hint);
    await expect(sheet.getByRole('button', {name: 'Try again'})).toBeEnabled();
    await expect(sheet).not.toContainText('private detail');
  }
  await sheet.getByRole('button', {name: 'Close'}).last().click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', {name: 'More for this invoice'}).click();
  await expect(page.getByRole('menuitem', {name: 'Print', exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  expect(downloads).toEqual([]);
  await expect(reviewPage(page)).toContainText('Λογότυπο');
  await fromReviewMenu(page, 'Edit');
  await expect(page.getByRole('button', {name: /Edit line 1: Λογότυπο/})).toBeVisible();
});

test('a custom design downloads as a PDF of that design', async ({page}) => {
  // A custom vector design reaches the draft only on a plan that includes premium designs.
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), premium_designs: true}});
  });
  const sample = await page.request.get('/api/v1/templates/VAY-001/sample.pdf');
  await page.route(draftPath, route => route.fulfill({response: sample}));
  await openReview(page, 'custom');
  const [request, download] = await Promise.all([page.waitForRequest(draftPath), page.waitForEvent('download'), fromReviewMenu(page, PDF_ITEM)]);
  expect(request.url().endsWith('/api/v1/templates/VAY-001/draft.pdf?orientation=portrait')).toBe(true);
  const sent = request.postDataJSON() as {presentation: {design: {palette: unknown}}};
  expect(sent.presentation.design.palette).toBeTruthy();
  expect(download.suggestedFilename()).toBe('invoice-INV-0001.pdf');
});

for (const how of ['Cancel', 'Escape'] as const) test(how + ' stops a PDF that is still being made', async ({page}) => {
  const sample = await page.request.get('/api/v1/templates/VAY-001/sample.pdf');
  expect(sample.ok()).toBe(true);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const files: string[] = [];
  page.on('download', file => files.push(file.suggestedFilename()));
  await page.route(draftPath, async route => {
    await held;
    await route.fulfill({response: sample});
  });
  const sheet = await openReview(page);
  const started = page.waitForRequest(draftPath);
  const cancelled = page.waitForEvent('requestfailed', request => request.url().includes('/draft.pdf'));
  try {
    await fromReviewMenu(page, PDF_ITEM);
    await started;
    await expect(sheet.getByRole('progressbar', {name: 'Making your PDF'})).toBeVisible();
    if (how === 'Cancel') await sheet.getByRole('button', {name: 'Cancel'}).click();
    else await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await cancelled;
  } finally { release(); }
  await expect(reviewPage(page)).toContainText('Λογότυπο');
  expect(files).toEqual([]);
});
