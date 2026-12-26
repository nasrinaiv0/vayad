import {expect, test, type Page} from '@playwright/test';
import {answerSender} from './helpers';
import {identity, prepare} from './sessionFixture';

/* A share sheet can stay open while the account, plan or draft behind it changes.
 * These cases use the real account gate and record only what would leave the page. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const DESTINATIONS = ['Email', 'WhatsApp', 'Telegram', 'Copy summary', 'More'] as const;
type Destination = typeof DESTINATIONS[number];
const CLIENT = 'Fictional Studio';
const draftKey = 'vayad.draft.' + identity(1);
const plan = '**/api/v1/capabilities';

const storedDraft = (clientName: string) => JSON.stringify({currency: 'PHP', clientName, issueDate: '2026-12-01',
  termsDays: 30, notes: '', lines: [{description: 'Design review', quantity: '3', unit_price: '9.25'}]});

async function openShare(page: Page) {
  await page.addInitScript(() => {
    const sent: string[] = [];
    const external = (href: string) => /^(mailto:|https:\/\/(wa|t)\.me\/)/.test(href);
    Object.assign(window, {sent, print: () => { sent.push('printed ' + document.title); window.dispatchEvent(new Event('afterprint')); }});
    HTMLAnchorElement.prototype.click = function () { sent.push(this.href); };
    window.open = url => { sent.push(String(url)); return null; };
    window.addEventListener('click', event => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (link && external(link.href) && !event.defaultPrevented) { event.preventDefault(); sent.push(link.href); }
    });
    Object.defineProperty(navigator, 'share', {configurable: true, value: async ({text}: ShareData) => { sent.push(text ?? ''); }});
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async (text: string) => { sent.push(text); },
      write: async ([item]: ClipboardItem[]) => { if (item) sent.push(await (await item.getType('text/plain')).text()); },
    }});
  });
  const fixture = await prepare(page, true);
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft(CLIENT)]);
  await fixture.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  await page.getByRole('button', {name: 'Share estimate'}).click();
  const sheet = page.getByRole('dialog', {name: 'Share invoice'});
  await expect(sheet.locator('.share-target')).toHaveCount(DESTINATIONS.length);
  return {...fixture, sheet, choose: (name: Destination) => sheet.locator('.share-target', {hasText: name}).click()};
}

const sent = (page: Page) => page.evaluate(() => (Reflect.get(window, 'sent') as string[]).map(value => {
  try { return decodeURIComponent(value); } catch { return value; }
}));

/** Another tab signed in as someone else: the shared cookie now names a different owner. */
async function switchOwner(page: Page) {
  const cookies = (await page.context().cookies()).filter(cookie => /^sb-vayad-fixture-auth-token(\.\d+)?$/.test(cookie.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}));
  const [first] = cookies;
  if (!first) throw new Error('No session cookie');
  const raw = decodeURIComponent(cookies.map(cookie => cookie.value).join(''));
  const session: {user: {id: string}} = JSON.parse(Buffer.from(raw.replace(/^base64-/, ''), 'base64url').toString());
  session.user.id = identity(2);
  await page.context().clearCookies();
  await page.context().addCookies([{name: 'sb-vayad-fixture-auth-token', domain: first.domain, path: '/',
    value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url')}]);
}

test('every destination receives the open draft while the account, plan and draft are current', async ({page}) => {
  const {sheet, choose} = await openShare(page);
  for (const [index, name] of DESTINATIONS.entries()) {
    const checked = page.waitForRequest(plan);
    await choose(name);
    await checked;
    await expect.poll(async () => (await sent(page)).length).toBe(index + 1);
    expect((await sent(page))[index]).toContain(CLIENT);
    await expect(sheet.locator('.share-target[aria-disabled="true"]')).toHaveCount(0);
  }
});

test('the open sheet holds no copyable link to the draft', async ({page}) => {
  const {sheet} = await openShare(page);
  await expect(sheet.locator('a[href]')).toHaveCount(0);
});

for (const name of ['WhatsApp', 'Copy summary', 'More'] as const) {
  test(name + ' shares nothing after the session is revoked', async ({page}) => {
    const {sheet, choose} = await openShare(page);
    await page.route(plan, route => route.fulfill({status: 401, json: {detail: 'Verified session required'}}));
    await choose(name);
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Return to sign-in'})).toBeVisible();
    expect(await sent(page)).toEqual([]);
  });

  test(name + ' shares nothing after another account becomes active', async ({page}) => {
    const {sheet, choose} = await openShare(page);
    await switchOwner(page);
    await choose(name);
    await expect(sheet).toBeHidden();
    expect(await sent(page)).toEqual([]);
  });

  test(name + ' shares nothing after the plan ends and keeps the draft', async ({page}) => {
    const {sheet, choose, setPaid} = await openShare(page);
    setPaid(false);
    await choose(name);
    await expect(sheet).toBeHidden();
    await expect(page.locator('.bill-to')).toContainText(CLIENT);
    await page.getByRole('button', {name: 'Review', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Share estimate'})).toHaveCount(0);
    expect(await sent(page)).toEqual([]);
  });

  test(name + ' shares nothing after another tab replaces the draft', async ({page}) => {
    const {sheet, choose} = await openShare(page);
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft('Newer client')]);
    await choose(name);
    await expect(sheet).toBeHidden();
    await expect(page.getByText(/changed in another tab/)).toBeVisible();
    expect(await sent(page)).toEqual([]);
  });
}

test('an access check that cannot finish shares nothing and can be retried', async ({page}) => {
  const {sheet, choose} = await openShare(page);
  await page.route(plan, route => route.fulfill({status: 503, json: {detail: 'unavailable'}}));
  for (const name of DESTINATIONS) {
    await choose(name);
    await expect(sheet.getByRole('status')).toContainText('Nothing was shared');
    await expect(sheet.locator('.share-target[aria-disabled="true"]')).toHaveCount(0);
  }
  expect(await sent(page)).toEqual([]);
  await page.unroute(plan);
  await choose('Email');
  await expect.poll(async () => (await sent(page)).length).toBe(1);
});

test('closing the sheet during the access check shares nothing', async ({page}) => {
  const {sheet, choose} = await openShare(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => { await held; await route.fallback(); });
  const started = page.waitForRequest(plan);
  await choose('WhatsApp');
  await started;
  await choose('Email');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  release();
  await page.waitForTimeout(400);
  expect(await sent(page)).toEqual([]);
});

test('an access check that stalls gives up before the browser forgets the tap', async ({page}) => {
  const {sheet, choose} = await openShare(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => { await held; await route.fallback(); });
  await choose('Telegram');
  await expect(sheet.getByRole('status')).toContainText('Checking your access');
  await expect(sheet.getByRole('status')).toContainText('Nothing was shared', {timeout: 5000});
  release();
  await page.waitForTimeout(300);
  expect(await sent(page)).toEqual([]);
});

test('a slow older plan response cannot undo a downgrade found while sharing', async ({page}) => {
  const {sheet, choose, setPaid} = await openShare(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => {
    const response = await route.fetch();
    await held;
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, ai_assistant: true}});
  }, {times: 1});
  const older = page.waitForRequest(plan);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await older;
  setPaid(false);
  await choose('WhatsApp');
  await expect(sheet).toBeHidden();
  await expect(page.locator('.bill-to')).toContainText(CLIENT);
  const settled = page.waitForResponse(plan);
  release();
  await settled;
  await page.waitForTimeout(300);
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Share estimate'})).toHaveCount(0);
  expect(await sent(page)).toEqual([]);
});

/* Printing hands over the whole document, so it needs the same check as sharing its summary. */
for (const from of ['share sheet', 'review sheet'] as const) {
  const openPrint = async (page: Page) => {
    const opened = await openShare(page);
    if (from === 'share sheet') return {...opened, print: opened.sheet.getByRole('button', {name: 'Save as PDF or print'})};
    await page.keyboard.press('Escape');
    await expect(opened.sheet).toBeHidden();
    await page.getByRole('button', {name: 'Review', exact: true}).click();
    const sheet = page.getByRole('dialog', {name: 'Review draft'});
    return {...opened, sheet, print: sheet.getByRole('button', {name: 'Print estimate'})};
  };

  test('printing from the ' + from + ' checks access, then prints once', async ({page}) => {
    const {sheet, print} = await openPrint(page);
    const checked = page.waitForRequest(plan);
    await print.click();
    await checked;
    await expect(sheet).toBeHidden();
    await expect.poll(() => sent(page)).toEqual(['printed draft-estimate']);
  });

  for (const change of ['the session is revoked', 'another account becomes active', 'the plan ends', 'another tab replaces the draft'] as const) {
    test('printing from the ' + from + ' does nothing after ' + change, async ({page}) => {
      const {sheet, print, setPaid} = await openPrint(page);
      if (change === 'the session is revoked') await page.route(plan, route => route.fulfill({status: 401, json: {detail: 'Verified session required'}}));
      if (change === 'another account becomes active') await switchOwner(page);
      if (change === 'the plan ends') setPaid(false);
      if (change === 'another tab replaces the draft') await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft('Newer client')]);
      await print.click();
      await expect(sheet).toBeHidden();
      await page.waitForTimeout(300);
      expect(await sent(page)).toEqual([]);
    });
  }

  test('a failed check from the ' + from + ' prints nothing and can be retried', async ({page}) => {
    const {sheet, print} = await openPrint(page);
    await page.route(plan, route => route.fulfill({status: 503, json: {detail: 'unavailable'}}));
    await print.click();
    await expect(sheet.getByRole('status').filter({hasText: 'Nothing was printed'})).toBeVisible();
    expect(await sent(page)).toEqual([]);
    await page.unroute(plan);
    await print.click();
    await expect.poll(() => sent(page)).toEqual(['printed draft-estimate']);
  });

  test('closing the ' + from + ' during the check prints nothing', async ({page}) => {
    const {sheet, print} = await openPrint(page);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(plan, async route => { await held; await route.fallback(); });
    const started = page.waitForRequest(plan);
    await print.click();
    await started;
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    release();
    await page.waitForTimeout(400);
    expect(await sent(page)).toEqual([]);
  });
}
