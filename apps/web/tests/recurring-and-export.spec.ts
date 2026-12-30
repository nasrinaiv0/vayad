import {completeEmailSignIn, emptyAccount} from './helpers';
import {prepare} from './sessionFixture';
import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';

/** A day as Manila has it, counted from today. */
const localDay = (days: number) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila'}).format(Date.now() + days * 86_400_000);

test('private schedules can be created, paused and canceled, and personal records can be exported', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({colorScheme: 'dark', reducedMotion: 'reduce'});
  const uid = '11111111-1111-4111-8111-111111111111', start = localDay(6);
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const source = {id: '81111111-1111-4111-8111-111111111111', currency: 'PHP', created_at: '2026-12-07T00:00:00Z', items: [{quantity: '2', unit_price: '19.75'}]};
  const initial = {id: 'fictional-rule', source_draft_id: source.id, cadence: 'monthly', timezone: 'Asia/Manila',
    next_run_at: '2026-12-31T16:00:00Z', last_generated_at: null, enabled: true};
  const run = {draft_id: 'fictional-generated-draft', timezone: 'Asia/Manila',
    scheduled_at: '2026-12-31T16:00:00Z', generated_at: '2026-12-31T16:01:00Z'};
  let rule: typeof initial | null = null;
  let oversized = false;
  let paged = false;
  const legacy = {...source, id: '71111111-1111-4111-8111-111111111111'};
  const profile = {id: uid, name: 'Fictional studio'};
  const sections: string[] = [];
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), complete_drafts_configured: true, draft_privacy_configured: paged}});
  });
  await page.route('**/api/v1/personal/records/**', async route => {
    const url = new URL(route.request().url());
    const section = url.pathname.split('/').at(-1);
    expect(route.request().headers().authorization).toBe('Bearer ' + token);
    expect(route.request().headers()['x-vayad-workspace']).toBe('personal');
    sections.push(String(section));
    if (section === 'drafts' && !url.searchParams.has('after')) {
      return route.fulfill({json: {version: 2, section, next_after: legacy.id, records: [{...legacy, section, snapshot: null}]}});
    }
    if (section === 'drafts') expect(url.searchParams.get('after')).toBe(legacy.id);
    const later: Record<string, object> = {
      recorded_payments: {id: 'fictional-payment', amount: '40.00', currency: 'PHP'},
      account: {follow_ups_paused: true, plan: null, store_purchases: [{store: "apple", plan: "annual", state: "EXPIRED"}]},
    };
    const record = later[String(section)];
    return route.fulfill({json: {version: 2, section, next_after: null,
      records: section === 'business_profile' ? [{...profile, section}] : record ? [{section, record}] : []}});
  });

  await emptyAccount(page);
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
    if (path.pathname === '/rest/v1/invoice_drafts') return route.fulfill({json: [source, legacy]});
    if (path.pathname === '/rest/v1/invoice_draft_snapshots') return route.fulfill({json:
      path.searchParams.get('select')?.startsWith('draft_id') ? [{draft_id: source.id, client: 'Haven Coffee', number: 'INV-0102', total: '1500.00'}] : []});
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
        expect(request.postDataJSON()).toEqual({source_draft_id: source.id, cadence: 'monthly', timezone: 'Asia/Manila', start_date: start});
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
        clients: [], recurring_drafts: [], recurring_runs: [run], privacy_requests: [], business_profile: profile,
        store_purchases: [{store: 'play', plan: 'monthly', state: 'CANCELED'}]}});
    }
    return route.fulfill({json: []});
  });

  await page.goto('/#settings/recurring');
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await expect(page.getByText('Schedules are waiting', {exact: false})).toBeVisible();
  await expect(page.getByLabel('Invoice to repeat').locator('option')).toHaveCount(2);
  // People tell their invoices apart by number, client and amount.
  await page.getByLabel('Invoice to repeat').selectOption({label: 'INV-0102 · Haven Coffee · ₱1,500.00'});
  await page.getByRole('button', {name: /^Time zone/}).click();
  await page.getByRole('dialog', {name: 'Time zone'}).getByRole('searchbox').fill('manila');
  await page.getByRole('dialog', {name: 'Time zone'}).getByRole('button', {name: 'Asia/Manila'}).click();
  await expect(page.getByRole('button', {name: /^Time zone/})).toContainText('Asia/Manila');
  const first = page.getByLabel('First run date');
  await first.fill(localDay(-1));
  await page.getByRole('button', {name: 'Save schedule'}).click();
  expect(await first.evaluate((input: HTMLInputElement) => input.validity.rangeUnderflow)).toBe(true);
  expect(rule).toBeNull();
  await first.fill(start);
  // The job runs once a day at one moment for the whole world, so the page names no hour.
  await expect(page.getByText('Each copy is made during its day in this time zone.')).toBeVisible();
  await page.getByRole('button', {name: 'Save schedule'}).click();
  await expect(page.getByRole('button', {name: 'Pause', exact: true})).toBeVisible();
  await expect(page.getByRole('region', {name: 'Saved schedules'})).toContainText('INV-0102 · Haven Coffee · ₱1,500.00');
  await page.screenshot({path: test.info().outputPath('recurring-drafts.png')});
  await page.getByRole('button', {name: 'Pause', exact: true}).click();
  await expect(page.getByText('Paused', {exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Resume', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Pause', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Remove', exact: true}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Remove', exact: true}).click();
  await expect(page.getByText('No saved schedules yet')).toBeVisible();

  await page.goto('/#settings/automation-history');
  await expect(page.getByText('Invoice ready to check')).toBeVisible();
  await expect(page.getByText('Scheduled for Jan 1, 2027')).toBeVisible();
  await page.screenshot({path: test.info().outputPath('automation-history.png')});

  await page.goto('/#settings/export');
  await page.getByRole('heading', {name: 'Personal records'}).evaluate(el => el.scrollIntoView({block: 'start'}));
  await page.screenshot({path: test.info().outputPath('personal-records.png')});
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download personal records'}).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('vayad-personal-records.json');
  const json = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(json.store_purchases).toEqual([{store: 'play', plan: 'monthly', state: 'CANCELED'}]);
  expect(json.drafts).toEqual([source]);
  expect(json.recurring_runs).toEqual([run]);
  expect(json.business_profile).toEqual(profile);
  expect(json).not.toHaveProperty('access_token');
  oversized = true;
  await page.getByRole('button', {name: 'Download personal records'}).click();
  await expect(page.getByText('Your records are too large to download here.', {exact: false})).toBeVisible();
  paged = true;
  await page.reload();
  const pagedDownload = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download personal records'}).click();
  const result = JSON.parse(await readFile(await (await pagedDownload).path(), 'utf8'));
  expect(result.version).toBe(2);
  expect(result.drafts).toEqual([{...legacy, section: 'drafts', snapshot: null}]);
  expect(result.business_profile).toEqual([{...profile, section: 'business_profile'}]);
  expect(sections).toEqual(['drafts', 'drafts', 'clients', 'recurring_drafts', 'recurring_runs', 'privacy_requests', 'business_profile',
    'recorded_payments', 'client_designs', 'client_details', 'archived_drafts', 'mailboxes', 'follow_ups', 'message_plans',
    'message_accounts', 'message_agreements', 'message_sends', 'ai_reports', 'terms_accepted', 'account']);
  // The same names and shapes as the direct download.
  expect(result.recorded_payments).toEqual([{id: 'fictional-payment', amount: '40.00', currency: 'PHP'}]);
  expect(result.mailboxes).toEqual([]);
  expect(result).toMatchObject({follow_ups_paused: true, plan: null});
  expect(result.store_purchases).toEqual([{store: 'apple', plan: 'annual', state: 'EXPIRED'}]);
  expect(result).not.toHaveProperty('account');
});

test.describe('with an account that has invoices', () => {
  test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
  test('a schedule names the invoice it copies, also after that invoice was changed or when it is an old one', async ({page}) => {
    const id = (n: number) => `8${n}000000-0000-4000-8000-000000000001`, [changed, latest, old] = [id(1), id(2), id(3)];
    const names: Record<string, [string, string, string]> = {[changed]: ['INV-0102', 'Haven Coffee', '1500.00'], [latest]: ['INV-0102', 'Haven Coffee', '1700.00'], [old]: ['INV-0001', 'Amihan Studio', '300.00']};
    const {login} = await prepare(page, true);
    await page.context().route('https://vayad-fixture.supabase.co/rest/v1/**', route => {
      const {pathname, searchParams} = new URL(route.request().url()), table = pathname.split('/').at(-1);
      const asked = (column: string) => Object.keys(names).filter(one => searchParams.get(column)?.includes(one));
      // The old one is past the first page of saved invoices, so only its id finds it.
      if (table === 'invoice_drafts') return route.fulfill({json: (searchParams.has('id') ? asked('id') : [latest, changed]).map(one => ({id: one, created_at: '2026-12-08T00:00:00Z', currency: 'PHP', items: [{quantity: '1', unit_price: '300.00'}]}))});
      if (table === 'invoice_draft_snapshots') return route.fulfill({json: searchParams.has('previous_draft_id') ? [{previous_draft_id: changed}]
        : asked('draft_id').map(one => ({draft_id: one, number: names[one]![0], client: names[one]![1], total: names[one]![2]}))});
      if (table === 'recurring_drafts_worker_available') return route.fulfill({json: true});
      if (table === 'recurring_draft_rules') return route.fulfill({json: [changed, old].map(one => ({id: 'rule-' + one, source_draft_id: one, cadence: 'monthly', timezone: 'Asia/Manila',
        next_run_at: '2026-12-31T16:00:00Z', last_generated_at: null, enabled: true}))});
      return route.fallback();
    });
    await login();
    await page.getByText('Skip for now').click();
    await page.goto('/#settings/recurring');
    const schedules = page.getByRole('region', {name: 'Saved schedules'}).getByRole('listitem');
    await expect(schedules).toHaveCount(2);
    await expect(schedules.nth(0)).toContainText('INV-0102 · Haven Coffee · ₱1,500.00');
    await expect(schedules.nth(1)).toContainText('INV-0001 · Amihan Studio · ₱300.00');
    // A day in the person's own format. The job has no hour of its own.
    await expect(schedules.nth(0)).toContainText('Next run Jan 1, 2027 · Asia/Manila');
  });
});
