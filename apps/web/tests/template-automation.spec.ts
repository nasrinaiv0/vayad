import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';
import {answerSender, completeEmailSignIn, editLine, setDetails, reviewPage, backToEditor} from './helpers';

type Content = components['schemas']['DraftContent'];
const owner = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: owner, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
test.use({viewport: {width: 1440, height: 960}, timezoneId: 'UTC', reducedMotion: 'reduce'});

async function personalWorkspace(page: Page) {
  const saves: {id: string; content: Content}[] = [];
  const writes: string[] = [];
  // Put the editor's revision beyond the first page of otherwise eligible drafts.
  const newerIds = Array.from({length: 50}, (_, i) => '81111111-1111-4111-8111-' + String(i).padStart(12, '0'));
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), complete_drafts_configured: true}});
  });
  await page.route('**/api/v1/personal/invoices/next-number', route => route.fulfill({json: {number: 'INV-0001'}}));
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers().authorization).toBe('Bearer ' + token);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    const id = new URL(request.url()).pathname.split('/').at(-1)!;
    const content: Content = request.postDataJSON();
    saves.push({id, content});
    const response = await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice});
    expect(response.ok()).toBe(true);
    await route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals: await response.json()}, next_draft_id: null}});
  });
  await page.route('**/api/v1/automation/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET') return route.continue();
    writes.push(path);
    await route.abort();
  });
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const request = route.request();
    const {pathname, searchParams} = new URL(request.url());
    if (pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (pathname === '/auth/v1/verify' || pathname === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: owner, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
        created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}},
    }});
    if (pathname === '/rest/v1/rpc/recurring_drafts_worker_available') return route.fulfill({json: false});
    if (['/rest/v1/recurring_draft_rules', '/rest/v1/invoice_drafts', '/rest/v1/invoice_draft_snapshots'].includes(pathname)) {
      if (request.method() !== 'GET') { writes.push(pathname); return route.abort(); }
      expect(searchParams.get('owner_id')).toBe('eq.' + owner);
      const ids = [...newerIds, ...saves.map(save => save.id)];
      if (pathname === '/rest/v1/invoice_drafts') {
        const offset = Number(searchParams.get('offset') ?? 0);
        return route.fulfill({json: ids.slice(offset, offset + 50).map(id => ({
          id, created_at: '2026-12-08T00:00:00Z', currency: 'PHP', items: [{quantity: '1', unit_price: '175.00'}],
        }))});
      }
      if (pathname === '/rest/v1/invoice_draft_snapshots' && searchParams.get('select')?.startsWith('draft_id')) {
        return route.fulfill({json: ids.filter(id => searchParams.get('draft_id')?.includes(id)).map(draft_id => ({draft_id, client: 'Sample Studio', number: 'INV-0001', total: '175.00'}))});
      }
    }
    return route.fulfill({json: []});
  });
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  return {saves, writes};
}

// The timing preview is gone (owner, 26 December): a saved invoice starts real reminders, or becomes the source of a recurring one.
test('a saved invoice offers reminders and becomes the exact recurring source', async ({page}) => {
  const {saves, writes} = await personalWorkspace(page);
  await page.goto('/#invoices/new');
  await setDetails(page, {client: 'Sample Studio', currency: 'PHP'});
  await editLine(page, 1, {description: 'Private consultation', quantity: '1', unit_price: '175.00'});
  const after = page.getByRole('list', {name: 'After you send it'});
  await expect(after).toHaveCount(0);

  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  const review = reviewPage(page);
  await review.getByRole('button', {name: 'Save', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'Invoice saved'})).toBeVisible();
  expect(saves).toHaveLength(1);
  const saved = saves[0]!;
  expect(saved.content.presentation).toMatchObject({design: null});
  expect(saved.content.presentation?.catalog_template ?? null).toBeNull();
  await backToEditor(page);
  await expect(after.getByRole('button', {name: /^Reminders/})).toContainText('Plan messages until it’s paid');
  await after.getByRole('button', {name: /^Recurring invoices/}).click();
  await expect(page).toHaveURL(/#settings\/recurring$/);
  const source = page.getByLabel('Invoice to repeat');
  await expect(source).toHaveValue(saved.id);
  await expect(source.locator('option:checked')).toHaveText('INV-0001 · Sample Studio · ₱175.00');
  await expect(page.getByText('The invoice you came from.', {exact: true})).toBeVisible();
  await expect(page.getByText('You check it and send it yourself.', {exact: false})).toBeVisible();
  await source.selectOption('');
  await expect(page.getByRole('button', {name: 'Save schedule'})).toBeDisabled();
  expect(writes).toEqual([]);
});
