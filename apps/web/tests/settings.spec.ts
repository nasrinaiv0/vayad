import {completeEmailSignIn, emptyAccount, reviewPage} from './helpers';
import {test, expect} from '@playwright/test';
import documents from '../../../contracts/policies/documents.json' with {type: 'json'};
import {updatedOn} from '../src/components/ui/readingText';

test('Philippines and policy panels distinguish review from approved availability', async ({page}) => {
  await page.goto('/#settings/region');
  await expect(page.getByRole('heading', {name: 'Philippines'})).toBeVisible();
  await expect(page.getByText('Under review', {exact: true})).toBeVisible();
  await expect(page.getByText('Not offered', {exact: true})).toHaveCount(2);
  for (const {id, heading} of [
    {id: 'terms-of-service', heading: 'Governing law and limits'},
    {id: 'privacy-policy', heading: 'Download and privacy requests'},
    {id: 'retention', heading: 'Retention and deletion decisions'},
  ] as const) {
    const {version} = documents[id];
    await page.goto('/#settings/' + id);
    await expect(page.getByText(updatedOn(version), {exact: true})).toBeVisible();
    await expect(page.getByText('Version ' + version)).toBeVisible();
    await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible();
  }
});

test('personal draft branding validates, prints and clears the browser-local logo', async ({page}) => {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), demo_fixtures: false}});
  });
  await page.goto('/#settings/branding');
  const input = page.getByLabel('Choose a PNG logo');
  await input.setInputFiles({name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not PNG')});
  await expect(page.getByText('Choose a valid PNG up to 2 MB', {exact: false})).toBeVisible();

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#315c7d';
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL().split(',')[1]!;
  });
  await input.setInputFiles({name: 'example.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')});
  await expect(page.getByText('Logo saved.', {exact: true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('img', {name: 'Your logo'})).toBeVisible();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  const logo = reviewPage(page).locator('.paper .draft-brand-logo');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(image => image instanceof HTMLImageElement && image.naturalWidth)).toBe(32);
  await page.emulateMedia({media: 'print'});
  await expect(page.locator('.review-page .draft-brand-logo')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.editor-preview .draft-brand-logo')).toBeVisible();
  await page.emulateMedia({media: 'screen'});
  await page.goto('/#settings/clear');
  await page.getByRole('button', {name: 'Clear data on this device'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Clear', exact: true}).click();
  await page.goto('/#settings/branding');
  await expect(page.getByRole('img', {name: 'Your logo'})).toHaveCount(0);
});

test('account deletion queues a review, with cancellation and no automatic deletion', async ({page}) => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const requestRow = {id: 'example-request', kind: 'account_deletion', status: 'received', created_at: '2026-12-07T00:00:00Z', due_on: '2099-01-06', on_hold: false};
  let opened = false;
  let available = true;
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (url.pathname === '/auth/v1/token' || url.pathname === '/auth/v1/verify') return route.fulfill({json: {access_token: token, token_type: 'bearer',
      expires_in: 3600, refresh_token: 'fixture', user: {id: uid, aud: 'authenticated', role: 'authenticated',
        email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (url.pathname === '/rest/v1/rpc/privacy_intake_available') return route.fulfill({json: available});
    if (url.pathname === '/rest/v1/rpc/read_privacy_requests') return route.fulfill({json: opened ? [requestRow] : []});
    if (url.pathname === '/rest/v1/privacy_requests') {
      expect(request.headers().authorization).toBe('Bearer ' + token);
      if (request.method() === 'POST') {
        expect(request.postDataJSON()).toEqual({kind: 'account_deletion'});
        opened = true;
        return route.fulfill({status: 201, body: ''});
      }
      if (request.method() === 'PATCH') {
        expect(request.postDataJSON()).toEqual({status: 'cancelled'});
        requestRow.status = 'cancelled';
        available = false;
        return route.fulfill({json: [{id: requestRow.id}]});
      }
    }
    if (url.pathname === '/rest/v1/business_profiles') return route.fulfill({json: []}); // onboarding profile lookup
    if (url.pathname === '/rest/v1/rpc/accept_terms') return route.fulfill({status: 204, body: ''}); // the sign-in form names the terms
    throw new Error('Unexpected account deletion call: ' + url.pathname);
  });
  await page.goto('/#settings/delete');
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await page.getByRole('button', {name: 'Request account deletion'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Request deletion'}).click();
  await expect(page.getByText('We aim to finish by Jan 6, 2099.', {exact: false})).toBeVisible();
  await page.getByRole('button', {name: 'Cancel request'}).click();
  await expect(page.getByText('Your request is cancelled.', {exact: true})).toBeVisible();
  await expect(page.getByText('Requests are closed in the app right now.', {exact: false})).toBeVisible();
  await page.getByRole('button', {name: 'Back to settings'}).click(); // Settings is full screen
  await page.getByRole('button', {name: /^Back to (home|invoices|clients|templates|automation)/}).click();
  await expect(page.getByRole('button', {name: /studio@example\.test.*Switch account/})).toBeVisible();
});

test('service and connection settings distinguish unavailable providers from a failed check', async ({page}) => {
  let fail = true;
  await page.route('**/api/v1/settings/status', async route => {
    if (fail) await route.fulfill({status: 503, json: {detail: 'Fixture service offline'}});
    else await route.continue();
  });
  await page.goto('/#settings/connected');
  await expect(page.getByRole('alert')).toHaveText('Vayad couldn’t check its services. Your work is safe.');
  await expect(page.getByText('Gmail', {exact: true})).toHaveCount(0);
  fail = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  // Signed out, email explains what signing in unlocks. Payment collection is off.
  await expect(page.getByRole('region', {name: 'Email'}).getByRole('button', {name: /Gmail.*Not set up yet/})).toBeVisible();
  await expect(page.getByText('Vayad doesn’t collect payments.', {exact: false})).toBeVisible();
  await page.goto('/#settings/status');
  const status = page.getByRole('region', {name: 'Service status'});
  for (const [name, state] of [['Vayad service', 'Working'], ['Automation', 'Preview only'], ['Payments', 'Off'], ['Official invoices', 'Off']] as const) {
    await expect(status.locator('dl > div').filter({hasText: name})).toHaveText(name + state);
  }
});

test('invoice history preferences control the history and survive reload', async ({page}) => {
  await page.goto('/#settings/range');
  await page.getByRole('radio', {name: 'Last 30 days'}).click();
  await page.getByRole('switch', {name: 'Show outstanding balances'}).click();
  await expect(page.getByRole('switch', {name: 'Show outstanding balances'})).toHaveAttribute('aria-checked', 'false');
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await page.getByRole('button', {name: /^Back to (home|invoices|clients|templates|automation)/}).click(); // Settings is full screen
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Invoices'}).click();
  await expect(page.getByLabel('Invoice date range')).toHaveValue('30');
  await expect(page.locator('.row-end small')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Invoice date range')).toHaveValue('30');
});

test('draft backup restore is confirmed and clearing leaves other accounts alone', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('vayad.draft.other', 'keep-this-other-draft'));
  await page.goto('/#settings/backup');
  const input = page.getByLabel('Choose a backup to restore');
  await input.setInputFiles({name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"another-format"}')});
  await expect(page.getByText('Choose a Vayad backup under 512 KB.')).toBeVisible();
  const draft = {currency: 'USD', clientName: 'Backup client', issueDate: '2026-12-03', termsDays: 14, notes: '',
    lines: [{description: 'Backup line', quantity: '1', unit: '', unit_price: '20.00', discount_percent: '0', tax_percent: '0'}]};
  await input.setInputFiles({name: 'vayad-invoice-backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({format: 'vayad-draft', version: 1, draft}))});
  await page.getByRole('dialog').getByRole('button', {name: 'Restore invoice', exact: true}).click();
  await expect(page.getByRole('button', {name: /Backup line/})).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vayad.draft.guest'))).toContain('Backup client');
  await page.goto('/#settings/clear');
  await page.getByRole('button', {name: 'Clear data on this device'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(page.getByText('This device is cleared and your preferences are reset.')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.getByRole('button', {name: /Backup line/})).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('vayad.draft.other'))).toBe('keep-this-other-draft');
});

test('business settings save only changed fields and keep viewer settings read-only', async ({page}) => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const owner = {id: 'abcdefgh', name: 'Example Studio', home_currency: 'PHP', payment_terms_days: 30,
    timezone: 'Asia/Manila', workspace_members: [{role: 'owner'}]};
  const viewer = {...owner, id: 'ijklmnop', name: 'Viewer workspace', workspace_members: [{role: 'viewer'}]};
  const patches: unknown[] = [];
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (url.pathname === '/auth/v1/token' || url.pathname === '/auth/v1/verify') return route.fulfill({json: {access_token: token, token_type: 'bearer',
      expires_in: 3600, refresh_token: 'fixture', user: {id: uid, aud: 'authenticated', role: 'authenticated',
        email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (url.pathname === '/rest/v1/workspaces') {
      expect(request.headers().authorization).toBe('Bearer ' + token);
      if (request.method() === 'PATCH') {
        expect(url.searchParams.get('id')).toBe('eq.' + owner.id);
        const patch = request.postDataJSON();
        patches.push(patch);
        return route.fulfill({json: {home_currency: 'USD', payment_terms_days: 30, timezone: 'Asia/Manila'}});
      }
      expect(url.searchParams.get('workspace_members.user_id')).toBe('eq.' + uid);
      return route.fulfill({json: [owner, viewer]});
    }
    return route.fulfill({json: []});
  });
  await page.goto('/#settings/business');
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  const ownerFields = page.getByRole('group', {name: 'Example Studio defaults'});
  await ownerFields.getByLabel('Home currency').selectOption('USD');
  await expect(page.getByRole('group', {name: 'Viewer workspace defaults'}).getByLabel('Home currency')).toBeDisabled();
  await page.getByRole('button', {name: 'Save defaults'}).click();
  await expect(page.getByText('Workspace defaults saved.')).toBeVisible();
  expect(patches).toEqual([{home_currency: 'USD'}]);
});

test('catalog preferences persist and format drafts at their ISO currency precision', async ({page}) => {
  await page.setViewportSize({width: 320, height: 740});
  await page.goto('/#settings/region');
  // One field per preference opens a searchable sheet; the field stays inside its card at 320 px.
  const country = page.getByRole('button', {name: /^Country or territory/});
  await expect(country).toBeVisible();
  expect(await country.evaluate(field => {
    const card = field.closest('section')!.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    return box.left > card.left && box.right < card.right;
  })).toBe(true);
  await country.click();
  let sheet = page.getByRole('dialog', {name: 'Country or territory'});
  await sheet.getByRole('searchbox', {name: 'Search country or territory'}).fill('Japan');
  await sheet.getByRole('button', {name: /^JP\b/}).click();
  await expect(sheet).toBeHidden();
  await expect(country).toContainText('Japan');
  await page.goto('/#settings/language');
  await page.getByRole('button', {name: /^Formatting language/}).click();
  sheet = page.getByRole('dialog', {name: 'Formatting language'});
  await sheet.getByRole('searchbox', {name: 'Search formatting language'}).fill('Japanese');
  await sheet.getByRole('button', {name: /^ja\b/}).click();
  await expect(page.getByText('Menus stay in English.', {exact: false})).toBeVisible();
  await page.goto('/#settings/currency');
  const currency = page.getByRole('button', {name: /^Home currency/});
  await currency.click();
  sheet = page.getByRole('dialog', {name: 'Home currency'});
  await sheet.getByRole('searchbox', {name: 'Search home currency'}).fill('XAU');
  await expect(sheet.getByRole('button', {name: /^XAU\b/})).toBeDisabled();
  await sheet.getByRole('searchbox', {name: 'Search home currency'}).fill('Kuwaiti');
  await sheet.getByRole('button', {name: /^KWD\b/}).click();
  await page.reload();
  await expect(currency).toContainText('KWD');
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  await page.getByLabel('Unit price 1').fill('1234.567');
  await page.getByRole('button', {name: 'Done', exact: true}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('KWD 1,234.567');
  await expect(page.getByRole('button', {name: 'Dates and currency'})).toContainText('月');
});
