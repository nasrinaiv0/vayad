import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';
import {completeEmailSignIn, editLine, setDetails} from './helpers';

type Content = components['schemas']['DraftContent'];
const owner = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: owner, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
const applyPath = '/api/v1/templates/VAY-001/apply';
const previewPath = '/api/v1/automation/preview';
test.use({viewport: {width: 1440, height: 960}, timezoneId: 'UTC', reducedMotion: 'reduce'});

async function personalWorkspace(page: Page, applyStatus: 200 | 401 | 403) {
  const saves: {id: string; content: Content}[] = [];
  const writes: string[] = [];
  // Put the editor's revision beyond the first page of otherwise eligible drafts.
  const newerIds = Array.from({length: 50}, (_, i) => '81111111-1111-4111-8111-' + String(i).padStart(12, '0'));
  const catalog: components['schemas']['Catalog'] = await (await page.request.get('/api/v1/templates')).json();
  const free = catalog.templates.find(item => item.id === 'VAY-001')!;
  expect(free.tier).toBe('free');
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), complete_drafts_configured: true}});
  });
  await page.route('**' + applyPath, async route => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers().authorization).toBe('Bearer ' + token);
    expect(request.postDataJSON()).toEqual({});
    await route.fulfill({status: applyStatus, json: applyStatus === 200 ? {...free, can_apply: true} : {detail: 'Unavailable'}});
  });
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
    if (path === previewPath || route.request().method() === 'GET') return route.continue();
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
      if (pathname === '/rest/v1/invoice_draft_snapshots' && searchParams.get('select') === 'draft_id') {
        return route.fulfill({json: ids.filter(id => searchParams.get('draft_id')?.includes(id)).map(draft_id => ({draft_id}))});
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

for (const status of [401, 403] as const) {
  test(`template permission failure ${status} leaves the current invoice untouched`, async ({page}) => {
    const {saves, writes} = await personalWorkspace(page, status);
    await page.goto('/#invoices/new');
    await editLine(page, 1, {description: 'Keep this draft', unit_price: '175.00'});
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Templates'}).click();
    await page.getByRole('button', {name: 'Use for invoice'}).click();
    await expect(page.locator('.preview-actions').getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/#templates$/);
    await page.goBack();
    await expect(page.getByRole('button', {name: /Edit line 1: Keep this draft/})).toBeVisible();
    await expect(page.locator('.editor-preview .paper[data-template]')).toHaveCount(0);
    expect(saves).toEqual([]);
    expect(writes).toEqual([]);
  });
}

test('an authorized template reaches the invoice, timing preview and exact saved recurring source', async ({page}) => {
  const {saves, writes} = await personalWorkspace(page, 200);
  await page.goto('/#templates');
  await page.getByLabel('Page layout').selectOption('landscape');
  await page.getByRole('button', {name: 'Use for invoice'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  const paper = page.locator('.editor-preview .paper[data-template="VAY-001"]');
  await expect(paper).toBeVisible();
  await expect(paper).toHaveAttribute('data-orientation', 'landscape');
  await setDetails(page, {client: 'Sample Studio', currency: 'PHP'});
  await editLine(page, 1, {description: 'Private consultation', quantity: '1', unit_price: '175.00'});
  const schedule = page.locator('.invoice-schedule');
  await schedule.locator('summary').click();
  await expect(schedule.getByRole('button', {name: 'Schedule recurring drafts'})).toHaveCount(0);
  await schedule.getByLabel('Send on').selectOption('due_date');
  await schedule.getByLabel('Email time').fill('15:30');
  const preview = page.waitForResponse(response => response.url().endsWith(previewPath) &&
    response.request().postDataJSON().rule.timezone === 'Asia/Manila');
  await schedule.getByLabel('Time zone').selectOption('Asia/Manila');
  const response = await preview;
  expect(response.ok()).toBe(true);
  const payload: components['schemas']['SchedulePreviewRequest'] = response.request().postDataJSON();
  expect(payload.rule.steps[0]?.schedule).toMatchObject({anchor: 'due_date', local_time: '15:30'});
  expect(JSON.stringify(payload)).not.toMatch(/Private consultation|Sample Studio|VAY-001/);
  const result: components['schemas']['SchedulePreview'] = await response.json();
  const utc = result.occurrences[0]!.utc;
  expect(Date.parse(utc)).toBe(Date.parse(payload.due_date + 'T15:30:00+08:00'));
  await expect(schedule.locator('time[datetime]')).toHaveAttribute('datetime', utc);
  await expect(schedule.getByText('No email is queued or sent.')).toBeVisible();
  expect(writes).toEqual([]);

  await page.getByRole('button', {name: 'Review & finalize'}).click();
  const review = page.getByRole('dialog', {name: 'Review draft'});
  await review.getByRole('button', {name: 'Save private draft'}).click();
  await expect(page.getByRole('status').filter({hasText: 'Draft saved to your workspace'})).toBeVisible();
  expect(saves).toHaveLength(1);
  const saved = saves[0]!;
  expect(saved.content.presentation).toMatchObject({catalog_template: {id: 'VAY-001', orientation: 'landscape'}, design: null});
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  await schedule.getByRole('button', {name: 'Schedule recurring drafts'}).click();
  await expect(page).toHaveURL(/#settings\/recurring$/);
  const source = page.getByLabel('Source draft');
  await expect(source).toHaveValue(saved.id);
  await expect(source.locator('option:checked')).toHaveText('From invoice editor');
  await expect(page.getByText('Only drafts recur. Automatic email is not enabled.')).toBeVisible();
  await source.selectOption('');
  await expect(page.getByRole('button', {name: 'Save schedule'})).toBeDisabled();
  expect(writes).toEqual([]);
});
