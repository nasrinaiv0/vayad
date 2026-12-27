import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity, prepare} from './sessionFixture';
import {noHorizontalOverflow} from './helpers';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
const email = 'person1@example.test';
const example = '  text from a test fixture  ';
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});
const field = (page: Page) => page.getByLabel('Password', {exact: true});
const endpoint = 'https://vayad-fixture.supabase.co/auth/v1/token?grant_type=password';

async function openPassword(page: Page) {
  await page.getByLabel('Email address').fill(email);
  await button(page, 'Use a password').click();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute('type', 'password');
  await expect(field(page)).toHaveAttribute('autocomplete', 'current-password');
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await expect(page.getByLabel('Email address')).toHaveAttribute('autocomplete', 'username');
  await expect(page.locator('.signin-fine')).toContainText('Passwords work for existing accounts. By continuing you agree to the Terms of Service.');
  await field(page).fill(example);
}

function grant() {
  const id = identity(1);
  const access_token = ['eyJhbGciOiJIUzI1NiJ9',
    Buffer.from(JSON.stringify({sub: id, aal: 'aal1', exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  return {access_token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600,
    user: {id, email, role: 'authenticated', aud: 'authenticated', app_metadata: {}, user_metadata: {}}};
}

for (const android of [false, true]) {
  test((android ? 'Android' : 'Web') + ' signs in with a password through the normal identity and plan checks', async ({page}) => {
    if (android) await page.addInitScript(() => {
      let saved: string | null = null;
      const VayadSecureSession = {read: async () => ({value: saved}),
        write: async ({value}: {value: string}) => {saved = value;}, clear: async () => {saved = null;}};
      Object.assign(window, {Capacitor: {getPlatform: () => 'android', Plugins: {VayadSecureSession}}});
    });
    const paths: string[] = [];
    const submitted: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/auth/') || url.pathname.endsWith('/capabilities')) paths.push(url.pathname);
      if (request.url().includes(encodeURIComponent(example)) || request.postData()?.includes(example)) submitted.push(request.url());
    });
    await prepare(page);
    await page.route(endpoint, async route => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toMatchObject({email, password: example});
      await route.fulfill({json: grant()});
    });
    await openPassword(page);
    await expect(button(page, 'Continue with Apple')).toHaveCount(android ? 0 : 1);
    await field(page).press('Enter');
    await expect(button(page, 'Skip for now')).toBeVisible();
    await button(page, 'Skip for now').click();
    await expect(page.locator('.app-header')).toBeVisible();
    expect(paths).toContain('/auth/v1/user');
    expect(paths).toContain('/api/v1/capabilities');
    expect(paths).not.toContain('/auth/v1/otp');
    expect(paths).not.toContain('/auth/v1/signup');
    expect(submitted).toEqual([endpoint]);
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href]))).not.toContain(example);
    await button(page, 'New invoice').click();
    await expect(page.locator('.bill-to')).toBeVisible();
    await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Home', exact: true}).click();
    await page.getByRole('banner').getByRole('button', {name: /account/i}).click();
    await page.getByRole('dialog', {name: 'Your account'}).getByRole('button', {name: 'Log out'}).click();
    await expect(page.getByLabel('Email address')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.bill-to, .app-header')).toHaveCount(0);
    await page.goto('/#invoices/new');
    await expect(page.getByLabel('Email address')).toBeVisible();
    await expect(page.locator('.bill-to, .app-header')).toHaveCount(0);
    await button(page, 'Use a password').click();
    await expect(field(page)).toHaveValue('');
  });
}

test('switching methods, hiding the app and leaving the sign-in screen clear the password', async ({page}) => {
  await prepare(page);
  await openPassword(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
  });
  await expect(field(page)).toHaveValue('');
  await field(page).fill(example);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect(field(page)).toHaveValue('');
  await field(page).fill(example);
  await button(page, 'Use an email code').click();
  await expect(page.getByLabel('Email address')).toBeFocused();
  await expect(page.locator('.signin-fine')).toContainText('New here? Signing in creates your account.');
  await expect(field(page)).toHaveCount(0);
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await expect(button(page, 'Email me a sign-in code')).toBeEnabled();
  await button(page, 'Use a password').click();
  await expect(field(page)).toHaveValue('');
  await field(page).fill(example);
  await page.goto('/#settings/delete');
  await expect(page.getByRole('heading', {name: 'Verify your account'})).toBeVisible();
  await expect(button(page, 'Use a password')).toHaveCount(0);
  await expect(field(page)).toHaveCount(0);
  await expect(button(page, 'Email me a sign-in code')).toBeVisible();
});

test('the provider response cannot reveal who has an account or turn into a code request', async ({page}) => {
  await prepare(page);
  let count = 0;
  const responses = [
    {status: 400, code: 'invalid_credentials', expected: /Check your email and password/},
    {status: 400, code: 'email_not_confirmed', expected: /Check your email and password/},
    {status: 429, code: 'over_request_rate_limit', expected: /Too many attempts/},
    {status: 422, code: 'email_provider_disabled', expected: /Password sign-in is unavailable/},
  ];
  await page.route(endpoint, route => {
    const response = responses[count++]!;
    return route.fulfill({status: response.status, json: {code: response.code, error_code: response.code, msg: 'details stay private'}});
  });
  await openPassword(page);
  for (const [index, response] of responses.entries()) {
    if (index > 0) await field(page).fill(example);
    await button(page, 'Sign in').click();
    const alert = page.locator('#signin-error');
    await expect(alert).toHaveText(response.expected);
    await expect(alert).not.toContainText('details stay private');
    await expect(field(page)).toHaveValue('');
    await expect(page.locator('.app-header')).toHaveCount(0);
    expect(count).toBe(index + 1);
  }
});

test('one attempt locks the controls and a temporary failure allows a safe retry', async ({page}) => {
  await prepare(page);
  let finish!: () => void;
  const ready = new Promise<void>(resolve => {finish = resolve;});
  const grants: string[] = [];
  await page.route(endpoint, async route => {
    grants.push(route.request().method());
    await ready;
    await route.fulfill({status: 500, json: {msg: 'unavailable upstream'}});
  });
  await openPassword(page);
  await button(page, 'Sign in').click();
  try {
    await expect(button(page, 'Signing in…')).toBeDisabled();
    await expect(button(page, 'Use an email code')).toBeDisabled();
    await expect(page.getByLabel('Email address')).toBeDisabled();
    await expect(field(page)).toHaveValue('');
    await page.locator('.signin form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  } finally { finish(); }
  await expect(page.locator('#signin-error')).toHaveText(/Password sign-in is unavailable/);
  await expect(button(page, 'Sign in')).toBeEnabled();
  await expect(page.getByLabel('Email address')).toBeEnabled();
  expect(grants).toEqual(['POST']);
});

test('a password cannot skip a verified authenticator', async ({page}) => {
  await prepare(page);
  const user = {...grant().user, factors: [{id: identity(2), factor_type: 'totp', status: 'verified'}]};
  await page.route(endpoint, route => route.fulfill({json: grant()}));
  await page.route('**/auth/v1/user', route => route.fulfill({json: user}));
  await openPassword(page);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('heading', {name: 'Verify your sign-in'})).toBeVisible();
  await expect(page.locator('.app-header, .bottom, .signin-celebration')).toHaveCount(0);
});

test('a password session denied by the current user check keeps account data locked', async ({page}) => {
  await prepare(page);
  await page.route(endpoint, route => route.fulfill({json: grant()}));
  await page.route('**/auth/v1/user', route => route.fulfill({json: {...grant().user, id: identity(2)}}));
  await openPassword(page);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toContainText(/couldn’t verify/);
  await expect(page.locator('.app-header, .bottom, .signin-celebration')).toHaveCount(0);
});

test('existing-account controls fit a small screen and have accessible names', async ({page}) => {
  await page.setViewportSize({width: 320, height: 568});
  await prepare(page);
  await button(page, 'Use a password').click();
  await expect(page.getByLabel('Email address')).toBeFocused();
  await expect(button(page, 'Sign in')).toBeVisible();
  await expect(field(page)).toHaveAccessibleName('Password');
  expect(await noHorizontalOverflow(page)).toBe(true);
  const scan = await new AxeBuilder({page}).include('.access-form').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(scan.violations.map(v => v.id)).toEqual([]);
});

test('password controls and the legal links stay in view on short phones and laptops', async ({page}) => {
  await prepare(page);
  await button(page, 'Use a password').click();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[320, 568], [390, 664], [430, 764], [1280, 720]] as const) {
    await page.setViewportSize({width, height});
    for (const name of ['Vayad home', 'Sign in', 'Use an email code', 'Privacy Policy']) {
      await expect(button(page, name)).toBeInViewport({ratio: 1});
    }
    expect(await noHorizontalOverflow(page)).toBe(true);
  }
});
