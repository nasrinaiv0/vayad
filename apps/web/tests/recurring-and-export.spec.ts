import {completeEmailSignIn} from './helpers';
import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';

test('private schedules can be created, paused and cancelled, and personal records can be exported', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'});
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const source = {id: 'fictional-source-draft', currency: 'PHP', created_at: '2026-12-07T00:00:00Z', items: [{quantity: '2', unit_price: '19.75'}]};
  const initial = {id: 'fictional-rule', source_draft_id: source.id, cadence: 'monthly', timezone: 'Asia/Manila',
    next_run_at: '2026-12-31T16:00:00Z', last_generated_at: null, enabled: true};
  const run = {draft_id: 'fictional-generated-draft', timezone: 'Asia/Manila',
    scheduled_at: '2026-12-31T16:00:00Z', generated_at: '2026-12-31T16:01:00Z'};
  let rule: typeof initial | null = null;
  let oversized = false;

  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const request = route.request();
    const path = new URL(request.url());
    if (path.pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path.pathname === '/auth/v1/token' || path.pathname === '/auth/v1/verify') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
        created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}},
    }});
    expect(request.headers().authorization).toBe('Bearer ' + token);
    if (path.pathname === '/rest/v1/invoice_drafts') return route.fulfill({json: [source]});
    if (path.pathname === '/rest/v1/rpc/recurring_drafts_worker_available') return route.fulfill({json: false});
    if (path.pathname === '/rest/v1/recurring_draft_runs') {
      expect(path.searchParams.get('owner_id')).toBe('eq.' + uid);
      return route.fulfill({json: [run]});
    }
    if (path.pathname === '/rest/v1/recurring_draft_rules') {
      if (request.method() === 'GET') {
        expect(path.searchParams.get('owner_id')).toBe('eq.' + uid);
        return route.fulfill({json: rule ? [rule] : []});
      }
      if (request.method() === 'POST') {
        expect(request.postDataJSON()).toEqual({source_draft_id: source.id, cadence: 'monthly', timezone: 'Asia/Manila', start_date: '2027-01-01'});
        rule = {...initial};
        return route.fulfill({status: 201, body: ''});
      }
      expect(path.searchParams.get('id')).toBe('eq.' + initial.id);
      if (request.method() === 'PATCH' && rule) rule.enabled = request.postDataJSON().enabled;
      else if (request.method() === 'DELETE') rule = null;
      return route.fulfill({json: [{id: initial.id}]});
    }
    if (path.pathname === '/rest/v1/rpc/export_personal_records') {
      if (oversized) return route.fulfill({status: 400, json: {code: '54000', message: 'Export limit exceeded'}});
      return route.fulfill({json: {version: 1, exported_at: '2026-12-07T00:00:00Z', drafts: [source],
        clients: [], recurring_drafts: [], recurring_runs: [run], privacy_requests: []}});
    }
    return route.fulfill({json: []});
  });

  await page.goto('/#settings/recurring');
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await expect(page.getByText('Draft runner is offline', {exact: false})).toBeVisible();
  await page.getByLabel('Source draft').selectOption(source.id);
  await page.getByLabel('First run date').fill('2027-01-01');
  await page.getByLabel('Time zone').fill('Asia/Manila');
  await page.getByRole('button', {name: 'Save schedule'}).click();
  await expect(page.getByRole('button', {name: 'Pause', exact: true})).toBeVisible();
  await page.screenshot({path: test.info().outputPath('recurring-drafts.png')});
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect(page.getByText('Paused', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Resume', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Pause', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Cancel schedule', exact: true}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Cancel schedule', exact: true}).click();
  await expect(page.getByText('No saved schedules yet.')).toBeVisible();

  await page.goto('/#settings/automation-history');
  await expect(page.getByText('Recurring draft created')).toBeVisible();
  await expect(page.getByText('Scheduled for 1 Jan 2027, 00:00')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('automation-history.png')});

  await page.goto('/#settings/export');
  await page.getByRole('heading', {name: 'Personal records'}).evaluate(el => el.scrollIntoView({block: 'start'}));
  await page.screenshot({path: test.info().outputPath('personal-records.png')});
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download personal records'}).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('vayad-personal-records.json');
  const json = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(json.drafts).toEqual([source]);
  expect(json.recurring_runs).toEqual([run]);
  expect(json).not.toHaveProperty('access_token');
  oversized = true;
  await page.getByRole('button', {name: 'Download personal records'}).click();
  await expect(page.getByText('Your records exceed the direct download limit.', {exact: false})).toBeVisible();
});
