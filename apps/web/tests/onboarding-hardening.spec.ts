import {readFileSync} from 'node:fs';
import {test, expect, type Page, type Route} from '@playwright/test';
import {emptyAccount} from './helpers';
import {completeEmailSignIn, continueSteps} from './helpers';

// Regression tests for the independent review of PR #16. Fictional data; Supabase is mocked.
const SUPABASE = 'https://vayad-fixture.supabase.co';
const uid = '33333333-3333-4333-8333-333333333333';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647, aal: 'aal1'})).toString('base64url'), 'fixture'].join('.');
const user = {id: uid, aud: 'authenticated', role: 'authenticated', email: 'owner@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}};
const session = {access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture', user};
const LOGO = 'apps/web/tests/fixtures/fictional-logo.png';

async function builtInDesign(page: Page) {
  const response = await page.request.post('/api/v1/designs/generate', {data: {use: 'business', category: 'consulting', style: 'classic', palette_hint: [], count: 1}});
  return ((await response.json()) as {designs: unknown[]}).designs[0];
}

/** The session cookie (@supabase/ssr) is written asynchronously: wait for it before any reload. */
const sessionStored = (page: Page) => expect.poll(async () => (await page.context().cookies()).some(cookie => /-auth-token(\.\d+)?$/.test(cookie.name))).toBe(true);

async function mockSupabase(page: Page, profiles: () => unknown[], delayMs = 0) {
  await emptyAccount(page);
  await page.route(`${SUPABASE}/**`, async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: session});
    if (path === '/rest/v1/rpc/account_deletion_status') return route.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
    if (path === '/auth/v1/user') return route.fulfill({json: user});
    if (path === '/auth/v1/logout') return route.fulfill({status: 204, body: ''});
    if (path === '/rest/v1/business_profiles' && request.method() === 'GET') {
      if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
      return route.fulfill({json: profiles()});
    }
    return route.fulfill({status: request.method() === 'GET' ? 200 : 201, json: []});
  });
}

test('logo colors reach the design brief under the production image policy', async ({page}) => {
  // Production serves img-src 'self' blob:, so a data: image never decodes there.
  await page.route('http://127.0.0.1:4173/', async route => {
    const response = await route.fetch();
    await route.fulfill({response, headers: {...response.headers(), 'content-security-policy': "img-src 'self' blob:"}});
  });
  let brief: {palette_hint?: string[]} = {};
  page.on('request', request => { if (request.url().endsWith('/api/v1/designs/generate')) brief = JSON.parse(request.postData() ?? '{}') as typeof brief; });
  await page.goto('/#welcome');
  await page.getByRole('radio', {name: /For a business/}).click();
  await continueSteps(page);
  await expect(page.locator('input[type="file"]')).toHaveAttribute('accept', 'image/png');
  await page.locator('input[type="file"]').setInputFiles(LOGO);
  await expect(page.getByRole('img', {name: 'Business logo'})).toBeVisible();
  await page.getByLabel('Business name').fill('Altavera Consulting Group');
  await continueSteps(page, 3);
  await expect(page.getByRole('radiogroup', {name: 'Invoice designs'}).getByRole('radio')).toHaveCount(3);
  expect(brief.palette_hint?.length ?? 0).toBeGreaterThan(0);
  for (const hex of brief.palette_hint ?? []) expect(hex).toMatch(/^#[0-9A-F]{6}$/);
});

test('the design gallery is one tab stop with arrow-key selection', async ({page}) => {
  await page.goto('/#welcome');
  await page.getByRole('radio', {name: /For personal use/}).click();
  await continueSteps(page);
  await page.getByLabel('Your name').fill('Mara Santos');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page, 3);
  const radios = page.getByRole('radiogroup', {name: 'Invoice designs'}).getByRole('radio');
  await expect(radios).toHaveCount(3);
  await expect(radios.nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(radios.nth(0)).toHaveAttribute('tabindex', '0');
  await expect(radios.nth(1)).toHaveAttribute('tabindex', '-1');
  await radios.nth(0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(radios.nth(1)).toBeFocused();
  await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(radios.nth(2)).toHaveAttribute('aria-checked', 'true');
});

test('a reload on the welcome page waits for the saved profile instead of starting blank', async ({page}) => {
  const design = await builtInDesign(page);
  const saved = {use: 'business', name: 'Altavera Consulting Group', category: 'consulting', design};
  await mockSupabase(page, () => [{profile: saved}], 700);
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await sessionStored(page);
  await page.goto('/#welcome');
  await page.reload();
  await expect(page.getByLabel('Business name')).toHaveValue('Altavera Consulting Group');
  await expect(page.getByRole('heading', {name: 'How will you use Vayad?'})).toHaveCount(0);
});

test('opening setup again keeps the design in use, with the picture behind it', async ({page}) => {
  const background = 'data:image/webp;base64,' + readFileSync(new URL('./fixtures/invoice-background.webp', import.meta.url)).toString('base64');
  const design = {...await builtInDesign(page) as object, name: 'My Imperial Navy', closing: 'choosing'};
  const saved = {use: 'business', name: 'Altavera Consulting Group', category: 'consulting', design, background, taxId: '000-123-456-000'};
  await mockSupabase(page, () => [{profile: saved}]);
  let sent: {profile: {design: {name: string; closing: string}; background: string; phone: string}} | null = null;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/rest/v1/business_profiles')) sent = request.postDataJSON() as typeof sent;
  });
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await sessionStored(page);
  await page.goto('/#welcome');
  await expect(page.getByLabel('Business name')).toHaveValue('Altavera Consulting Group');
  await continueSteps(page);
  await expect(page.getByLabel('Tax number (TIN)')).toHaveValue('000-123-456-000'); // filled extras start open
  await page.getByLabel('Contact number').fill('+63 917 555 0000');
  await continueSteps(page, 2);
  const cards = page.getByRole('radiogroup', {name: 'Invoice designs'}).getByRole('radio');
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toHaveAttribute('aria-checked', 'true');
  await expect(cards.first()).toContainText('My Imperial Navy');
  await expect(cards.first().locator('.pi-background')).toBeVisible();
  await page.getByRole('button', {name: 'More styles'}).click();
  await expect(cards.first()).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', {name: 'Use this design'})).toBeEnabled();
  await page.getByRole('button', {name: 'Use this design'}).click();
  await expect(page.getByRole('heading', {name: 'You’re all set'})).toBeVisible();
  await expect.poll(() => sent?.profile.phone).toBe('+63 917 555 0000');
  expect(sent!.profile.design).toMatchObject({name: 'My Imperial Navy', closing: 'choosing'});
  expect(sent!.profile.background === background).toBe(true);
});

test('setup starts with the address used to sign in, unless Apple hides it', async ({page}) => {
  await mockSupabase(page, () => []);
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await expect(page.getByRole('list', {name: 'Step 1 of 5'})).toBeVisible();
  await page.getByRole('radio', {name: /For personal use/}).click();
  await continueSteps(page);
  await page.getByLabel('Your name').fill('Mara Santos');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page);
  await expect(page.getByRole('textbox', {name: 'Email'})).toHaveValue('owner@example.test');
  // Back goes one step at a time and keeps what was entered.
  await page.getByRole('button', {name: 'Back', exact: true}).click();
  await expect(page.getByLabel('Your name')).toHaveValue('Mara Santos');
});

test('signing out removes the account’s business profile from this device', async ({page}) => {
  await mockSupabase(page, () => []);
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await page.getByRole('radio', {name: /For personal use/}).click();
  await continueSteps(page);
  await page.getByLabel('Your name').fill('Mara Santos');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page);
  await page.getByLabel('Contact number').fill('+63 917 555 0000');
  await continueSteps(page, 2);
  await page.getByRole('button', {name: 'Use this design'}).click();
  await page.getByRole('button', {name: 'Start invoicing'}).click();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await page.getByRole('banner').getByRole('button', {name: /^Back to/}).click();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'vayad.profile.' + uid)).toContain('Mara Santos');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Log out'}).click();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'vayad.profile.' + uid)).toBeNull();
});

test('clearing device data removes the business profile and storage reports it', async ({page}) => {
  await page.goto('/#settings/storage');
  await page.evaluate(() => localStorage.setItem('vayad.profile.guest', JSON.stringify({use: 'personal', name: 'Mara Santos', accountNumber: '0001234567'})));
  await page.reload();
  const storage = page.getByRole('region', {name: 'Storage on this device'});
  await expect(storage.getByText('Open invoice, contacts, chats, business and payment details, and preferences')).toBeVisible();
  await page.goto('/#settings/clear');
  await page.getByRole('button', {name: 'Clear data on this device'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Clear', exact: true}).click();
  await expect(page.getByText('This device is cleared and your preferences are reset.')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('vayad.profile.guest'))).toBeNull();
});

// Simulates a plan that includes premium designs; the service reports it in capabilities.
async function premiumPlan(page: import('@playwright/test').Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), premium_designs: true}});
  });
}

test('an invoice due on receipt says so on the premium design', async ({page}) => {
  await premiumPlan(page);
  const design = await builtInDesign(page);
  await mockSupabase(page, () => [{profile: {use: 'business', name: 'Altavera Consulting Group', category: 'consulting', design}}]);
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await sessionStored(page);
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify({currency: 'PHP', clientName: 'Rivermere Holdings', issueDate: '2026-12-07', termsDays: 0, notes: '',
    lines: [{description: 'Strategy session', quantity: '1', unit: '', unit_price: '1000.00', discount_percent: '0', tax_percent: '0'}]})), 'vayad.draft.' + uid);
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#invoices/new');
  await page.reload();
  const paper = page.getByRole('complementary', {name: 'Live preview'}).locator('article.pi');
  await expect(paper).toBeVisible();
  await expect(paper).toContainText('Due on receipt');
  await expect(paper).not.toContainText('Net 0 days');
});

test('an expired email link returns with a clear message and a clean address', async ({page}) => {
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.getByText('That sign-in link has expired. Request a new code.')).toBeVisible();
  await expect(page).toHaveURL(/#home$/);
});

// Supabase answers with an error code; the dialog must name the real cause, not blame the address.
for (const [status, code, expected] of [
  [429, 'over_email_send_rate_limit', 'Too many codes were requested. Wait a minute, then try again.'],
  [400, 'email_address_not_authorized', "We can't send sign-in emails right now. Use Apple or Google, or try again later."],
  [500, 'unexpected_failure', "We can't send sign-in emails right now. Use Apple or Google, or try again later."],
  [400, 'email_address_invalid', "That email address isn't valid. Check it and try again."],
  [422, 'otp_disabled', 'Email sign-in is turned off right now. Use Apple or Google.'],
] as const) {
  test(`a failed code request explains ${code}`, async ({page}) => {
    await page.route(`${SUPABASE}/auth/v1/otp**`, route => route.fulfill({status, json: {code: status, error_code: code, msg: 'fixture'}}));
    await page.goto('/#home');
    await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
    await page.getByLabel('Email address').fill('owner@example.test');
    await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
    await expect(page.getByText(expected)).toBeVisible();
    await expect(page.getByText('Check it and try again', {exact: false})).toHaveCount(code === 'email_address_invalid' ? 1 : 0);
  });
}

// The service gives a wrong code and an expired one the same answer, so the words have to fit both.
test('a code that doesn’t work asks to check the digits or to send a new one', async ({page}) => {
  await page.route(`${SUPABASE}/auth/v1/otp**`, route => route.fulfill({json: {}}));
  await page.route(`${SUPABASE}/auth/v1/verify**`, route => route.fulfill({status: 403, json: {code: 403, error_code: 'otp_expired', msg: 'fixture'}}));
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByRole('alert')).toHaveText('That code didn’t work. Check the digits, or send a new one.');
  // The wrong code shakes, then clears for another try.
  await expect(page.getByLabel('Sign-in code')).toHaveValue('');
});

test('the code step auto-submits, accepts a pasted code, and celebrates before closing', async ({page}) => {
  let verified = 0;
  let completeVerification!: () => void;
  const pending = new Promise<void>(resolve => { completeVerification = resolve; });
  await emptyAccount(page);
  await page.route(`${SUPABASE}/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify') { verified++; await pending; return route.fulfill({json: session}); }
    if (path === '/auth/v1/token') return route.fulfill({json: session});
    if (path === '/rest/v1/rpc/account_deletion_status') return route.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
    if (path === '/auth/v1/user') return route.fulfill({json: user});
    return route.fulfill({json: []});
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const code = page.getByLabel('Sign-in code');
  await expect(code).toBeFocused();
  const cell=page.locator('.otp-cell.active');
  await expect(cell).toHaveCSS('border-top-width','0px');
  await expect(cell).toHaveCSS('box-shadow','none');
  const idle=await page.locator('.otp-cell:not(.active)').first().evaluate(el=>getComputedStyle(el).backgroundColor);
  await expect(cell).not.toHaveCSS('background-color',idle);
  await expect(page.getByRole('button', {name: /^Resend code in (1:00|0:[0-5]\d)$/})).toBeDisabled();
  // Pasted with spaces, as some mail apps copy it: digits only, six cells filled, submitted once.
  await code.fill('12 34 56');
  try {
    await expect(page.locator('.otp-cell.filled')).toHaveCount(6);
    await expect(page.locator('.otp-step [role=status]')).toHaveText('Signing you in…');
    // A read-only code stays available for review while verification is pending.
    await expect(code).toHaveAttribute('readonly');
    await expect(code).toBeEnabled();
    await expect(code).not.toBeEditable();
    await expect(page.getByRole('button', {name: 'Use a different email'})).toBeDisabled();
    await expect(page.getByRole('button', {name: /^Resend code/})).toBeDisabled();
  } finally {
    completeVerification();
  }
  // The confirmation follows the account into the setup header if setup opens.
  const celebration = page.locator('.signin-celebration');
  await expect(celebration).toContainText(/signed in/i);
  await expect(page.getByRole('dialog')).toHaveCount(0, {timeout: 3000});
  await expect(celebration).toHaveClass(/leaving/, {timeout: 3000});
  expect(verified).toBe(1);
});

test('the resend countdown displays one minute and enables only after the full interval', async ({page}) => {
  await mockSupabase(page, () => []);
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await expect(page.getByRole('button', {name: 'Resend code in 1:00'})).toBeDisabled();
  await page.clock.setFixedTime(start + 1000);
  await expect(page.getByRole('button', {name: 'Resend code in 0:59'})).toBeDisabled();
  await page.clock.setFixedTime(start + 59000);
  await expect(page.getByRole('button', {name: 'Resend code in 0:01'})).toBeDisabled();
  await page.clock.setFixedTime(start + 60000);
  await expect(page.getByRole('button', {name: 'Resend code', exact: true})).toBeEnabled();
});

test('without a plan that includes it, a saved premium design is not applied to invoices', async ({page}) => {
  const design = await builtInDesign(page);
  await mockSupabase(page, () => [{profile: {use: 'business', name: 'Altavera Consulting Group', category: 'consulting', design}}]);
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await sessionStored(page);
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#invoices/new');
  const preview = page.getByRole('complementary', {name: 'Live preview'});
  await expect(preview.locator('article.paper, .paper').first()).toBeVisible();
  await expect(preview.locator('article.pi')).toHaveCount(0);
});

test('AI designs run only after the person asks for them', async ({page}) => {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), ai_designs_configured: true}});
  });
  await mockSupabase(page, () => []);
  const asked: boolean[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/api/v1/designs/generate')) asked.push((request.postDataJSON() as {use_ai: boolean}).use_ai);
  });
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await page.getByRole('radio', {name: /For personal use/}).click();
  await continueSteps(page);
  await page.getByLabel('Your name').fill('Mara Santos');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page, 3);
  const create = page.getByRole('button', {name: 'Create with AI'});
  await expect(create).toBeVisible();
  // The smallest supported phone still shows each design's name below its preview.
  await page.setViewportSize({width: 320, height: 568});
  await expect.poll(() => page.locator('.design-card').first().evaluate(card =>
    card.querySelector('.design-meta-row')!.getBoundingClientRect().top - card.querySelector('.pi')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
  await expect(create).toHaveAccessibleDescription('Sends your category, style and logo colors to an AI provider.');
  expect(asked.every(value => value === false)).toBe(true);
  asked.length = 0;
  await create.click();
  const question = page.getByRole('region', {name: 'Let AI make the design?'});
  await question.getByRole('button', {name: 'Not now'}).click();
  await expect(create).toBeFocused();
  await create.click();
  await expect(question).toContainText('OpenRouter');
  expect(asked).toEqual([]);
  await question.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect.poll(() => asked.at(-1)).toBe(true);
  // The outcome is reported in place of the offer, including when AI could not be used.
  await expect(create).toHaveCount(0);
  await expect(page.locator('.design-source')).toContainText('showing the Vayad premium collection');
  // Browsing more built-in styles does not keep the earlier choice.
  await page.getByRole('button', {name: 'More styles'}).click();
  await expect.poll(() => asked.at(-1)).toBe(false);
});
