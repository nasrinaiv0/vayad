import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {identity, prepare} from './sessionFixture';

/* A person's own mailboxes: what connecting says, what is sent to the service, and how it ends. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const PROVIDERS = ['gmail', 'outlook', 'yahoo', 'icloud', 'other'];
const box = (n: number, provider: string, address: string, ready = true) =>
  ({id: identity(600 + n), provider, address, ready, connected_at: '2026-12-23T08:00:00+00:00'});
type Box = ReturnType<typeof box>;

async function open(page: Page, {items = [] as Box[], paid = true, available = PROVIDERS, configured = true} = {}) {
  const world = {items: [...items], calls: [] as {path: string; body: unknown}[], withdrawn: false, reply: null as {status: number; detail: string} | null};
  const fixture = await prepare(page, paid);
  await page.context().route('**/api/v1/settings/status', async route => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({response, json: {...body, capabilities: {...body.capabilities, mailboxes_configured: configured}}});
  });
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: paid, complete_drafts_configured: true,
      personal_summary_configured: true, mailboxes_configured: configured}});
  });
  await page.context().route(/\/api\/v1\/mailboxes(\/.*)?$/, route => {
    const request = route.request();
    expect(request.headers().authorization).toMatch(/^Bearer /);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    const path = new URL(request.url()).pathname.replace('/api/v1/mailboxes', '');
    const list = () => ({providers: PROVIDERS.map(id => ({id, available: available.includes(id)})), items: world.items});
    if (request.method() === 'GET') return route.fulfill({json: list()});
    const body: unknown = request.postDataJSON();
    world.calls.push({path, body});
    if (world.reply) return route.fulfill({status: world.reply.status, json: {detail: world.reply.detail}});
    if (path === '/gmail/authorize') return route.fulfill({json: {authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?state=' + 'S'.repeat(43)}});
    if (path.endsWith('/disconnect')) {
      world.items = world.items.filter(item => !path.includes(item.id));
      return route.fulfill({json: {...list(), withdrawn: world.withdrawn}});
    }
    const added = path === '/password' ? box(9, (body as Box).provider, (body as Box).address) : box(8, 'gmail', 'studio@example.test');
    world.items.push(added);
    return route.fulfill({json: added});
  });
  await fixture.login();
  await page.getByText('Skip for now').click();
  return world;
}

const email = (page: Page) => page.getByRole('region', {name: 'Email', exact: true});
async function choose(page: Page, name: RegExp) {
  await page.goto('/#settings/connected');
  await email(page).getByRole('button', {name: 'Connect a mailbox'}).click();
  await page.getByRole('dialog', {name: 'Connect a mailbox'}).getByRole('button', {name}).click();
}

test('an app password mailbox says what the password can do, then connects', async ({page}) => {
  const world = await open(page);
  await choose(page, /Yahoo/);
  const sheet = page.getByRole('dialog', {name: 'Connect Yahoo Mail'});
  await expect(sheet).toContainText('can usually read your mail as well as send it');
  await expect(sheet).toContainText('deletes it when you disconnect');
  const password = sheet.getByLabel('App password');
  await expect(password).toHaveAttribute('type', 'password');
  await expect(password).toHaveAttribute('autocomplete', 'off');
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(sheet.getByRole('alert').first()).toContainText('Enter your email address');
  expect(world.calls).toEqual([]);
  await sheet.getByLabel('Email address').fill('studio@yahoo.com');
  await password.fill('abcd efgh ijkl mnop');
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'studio@yahoo.com is connected'})).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(email(page).getByRole('button', {name: /studio@yahoo\.com/})).toContainText('Yahoo Mail');
  expect(world.calls).toEqual([{path: '/password', body: {provider: 'yahoo', address: 'studio@yahoo.com', password: 'abcd efgh ijkl mnop'}}]);
  expect(await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}]))).not.toContain('abcd');
});

test('another mailbox needs a real server name and one of two secure ports', async ({page}) => {
  const world = await open(page);
  await choose(page, /Another mailbox/);
  const sheet = page.getByRole('dialog', {name: 'Connect another mailbox'});
  await sheet.getByLabel('Email address').fill('me@studio.example');
  await sheet.getByLabel('Password', {exact: false}).fill('secret');
  for (const wrong of ['', 'localhost', '192.168.1.1', 'https://smtp.studio.example']) {
    await sheet.getByLabel('Outgoing mail server').fill(wrong);
    await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
    await expect(sheet.getByRole('alert')).toContainText('smtp.example.com');
  }
  expect(world.calls).toEqual([]);
  await sheet.getByLabel('Outgoing mail server').fill('smtp.studio.example');
  await sheet.getByRole('radio', {name: '587'}).click();
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(email(page).getByRole('button', {name: /me@studio\.example/})).toBeVisible();
  expect(world.calls[0]?.body).toEqual({provider: 'other', address: 'me@studio.example', password: 'secret', server: {host: 'smtp.studio.example', port: 587}});
});

test('a refused password keeps the sheet and the address, and clears the password', async ({page}) => {
  const world = await open(page);
  world.reply = {status: 422, detail: 'iCloud didn\'t accept that address and app password. Check both, or make a new app password.'};
  await choose(page, /iCloud/);
  const sheet = page.getByRole('dialog', {name: 'Connect iCloud Mail'});
  await sheet.getByLabel('Email address').fill('me@icloud.com');
  await sheet.getByLabel('App password').fill('wrong');
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(sheet.getByRole('alert')).toContainText('didn\'t accept that address');
  await expect(sheet.getByLabel('Email address')).toHaveValue('me@icloud.com');
  await expect(sheet.getByLabel('App password')).toHaveValue('');
});

test('Gmail hands over to Google and finishes on return', async ({page}) => {
  const world = await open(page);
  await page.context().route('https://accounts.google.com/**', route => route.fulfill({contentType: 'text/html', body: '<title>Google</title>Consent'}));
  await choose(page, /Gmail/);
  const sheet = page.getByRole('dialog', {name: 'Connect Gmail'});
  await expect(sheet).toContainText('can’t read, search or delete');
  await sheet.getByRole('button', {name: 'Continue to Google'}).click();
  await page.waitForURL(/accounts\.google\.com/);
  await page.goto('/?mail_provider=gmail&mail_code=one&mail_state=' + 'S'.repeat(43) + '#settings/email-gmail');
  await expect(page.getByRole('status').filter({hasText: 'studio@example.test is connected'})).toBeVisible();
  await expect(page).toHaveURL(/#settings\/connected$/);
  expect(page.url()).not.toContain('mail_code');
  expect(world.calls.map(call => call.path)).toEqual(['/gmail/authorize', '/gmail/complete']);
  expect(world.calls[1]?.body).toEqual({code: 'one', state: 'S'.repeat(43)});
});

test('a cancelled Google sign-in connects nothing and says so', async ({page}) => {
  const world = await open(page);
  await page.context().route('https://accounts.google.com/**', route => route.fulfill({contentType: 'text/html', body: 'Consent'}));
  await choose(page, /Gmail/);
  await page.getByRole('button', {name: 'Continue to Google'}).click();
  await page.waitForURL(/accounts\.google\.com/);
  await page.goto('/?mail_provider=gmail&mail_result=denied#settings/email-gmail');
  await expect(page.getByRole('alert')).toContainText('Nothing was connected');
  expect(world.calls).toHaveLength(1);
});

test('disconnecting asks first and removes the mailbox', async ({page}) => {
  const world = await open(page, {items: [box(1, 'yahoo', 'studio@yahoo.com', false)]});
  await page.goto('/#settings/connected');
  const row = email(page).getByRole('button', {name: /studio@yahoo\.com/});
  await expect(row).toContainText('Connect again');
  await row.click();
  const sheet = page.getByRole('dialog', {name: 'studio@yahoo.com'});
  await expect(sheet.getByRole('button', {name: 'Connect again'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Disconnect'}).click();
  const confirm = page.getByRole('dialog', {name: 'Disconnect studio@yahoo.com?'});
  await expect(confirm).toContainText('deletes the stored app password');
  expect(world.calls).toEqual([]);
  await confirm.getByRole('button', {name: 'Disconnect', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'studio@yahoo.com is disconnected'})).toBeVisible();
  await expect(row).toHaveCount(0);
});

for (const provider of ['gmail', 'outlook'] as const) test(`${provider}: when the provider still lists Vayad, the last step is shown`, async ({page}) => {
  const world = await open(page, {items: [box(1, provider, 'studio@example.test')]});
  await page.goto('/#settings/connected');
  const row = email(page).getByRole('button', {name: /studio@example\.test/});
  await row.click();
  await page.getByRole('dialog').getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('dialog', {name: /^Disconnect/}).getByRole('button', {name: 'Disconnect', exact: true}).click();
  const last = page.getByRole('dialog', {name: 'One step is left'});
  await expect(last.getByRole('link')).toBeFocused();
  await expect(last.getByRole('link', {name: provider === 'gmail' ? 'Open Google Account' : 'Open Microsoft account'}))
    .toHaveAttribute('href', provider === 'gmail' ? 'https://myaccount.google.com/connections' : 'https://account.live.com/consent/Manage');
  await last.getByRole('button', {name: 'Done'}).click();
  await expect(page.getByText('studio@example.test is disconnected.')).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(world.calls).toHaveLength(1);
});

test('Gmail that Google confirmed needs no more steps', async ({page}) => {
  const world = await open(page, {items: [box(1, 'gmail', 'studio@example.test')]});
  world.withdrawn = true;
  await page.goto('/#settings/connected');
  await email(page).getByRole('button', {name: /studio@example\.test/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByText('Vayad also asks Google to end its access.')).toBeVisible();
  await page.getByRole('dialog', {name: /^Disconnect/}).getByRole('button', {name: 'Disconnect', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'studio@example.test is disconnected.'})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a provider that is not set up says so, and business rows are not mixed in', async ({page}) => {
  await open(page, {available: ['yahoo', 'icloud', 'other']});
  await page.goto('/#settings/connected');
  await expect(page.getByText('Not set up yet')).toHaveCount(0);
  await email(page).getByRole('button', {name: 'Connect a mailbox'}).click();
  const sheet = page.getByRole('dialog', {name: 'Connect a mailbox'});
  await expect(sheet.getByRole('button', {name: /Gmail/})).toBeDisabled();
  await expect(sheet.getByRole('button', {name: /Gmail/})).toContainText('Not available yet');
  await expect(sheet.getByRole('button', {name: /Yahoo/})).toBeEnabled();
});

test('without Premium, a mailbox connected earlier can still be disconnected', async ({page}) => {
  const world = await open(page, {items: [box(1, 'yahoo', 'studio@yahoo.com')], paid: false});
  await page.goto('/#settings/privacy');
  const group = page.getByRole('region', {name: 'Connected mailboxes'});
  await group.getByRole('button', {name: /studio@yahoo\.com/}).click();
  const sheet = page.getByRole('dialog', {name: 'studio@yahoo.com'});
  await expect(sheet.getByRole('button', {name: 'Connect again'})).toHaveCount(0);
  await sheet.getByRole('button', {name: 'Disconnect'}).click();
  await page.getByRole('dialog', {name: /Disconnect studio/}).getByRole('button', {name: 'Disconnect', exact: true}).click();
  await expect(group).toHaveCount(0);
  expect(world.calls).toHaveLength(1);
});

for (const [width, theme] of [[320, 'light'], [390, 'dark'], [834, 'light'], [1440, 'dark']] as const) {
  test(`the mailbox screens fit and are accessible at ${width}, ${theme}`, async ({page}) => {
    await page.setViewportSize({width, height: width < 800 ? 700 : 1000});
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
    await open(page, {items: [box(1, 'gmail', 'a-very-long-studio-address-for-invoices@river-lane-studio.example.test'), box(2, 'yahoo', 'studio@yahoo.com', false)]});
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/mailboxes-${name}-${width}-${theme}.png`});
    };
    await page.goto('/#settings/connected');
    await expect(email(page).getByRole('button', {name: /studio@yahoo\.com/})).toBeVisible();
    await shot('list');
    expect((await new AxeBuilder({page}).include('.panel-body').analyze()).violations).toEqual([]);
    await email(page).getByRole('button', {name: 'Connect a mailbox'}).click();
    await shot('choose');
    for (const row of await page.getByRole('dialog').getByRole('listitem').all()) expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('dialog').getByRole('button', {name: /Another mailbox/}).click();
    await expect(page.getByRole('dialog', {name: 'Connect another mailbox'})).toBeVisible();
    await shot('password');
    expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  });
}
