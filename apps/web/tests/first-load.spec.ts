import {expect, test, type Page} from '@playwright/test';
import documents from '../../../contracts/policies/documents.json' with {type: 'json'};
import {POLICIES} from '../src/features/settings/policyNames';
import {settled} from './helpers';
import {DIRK, plan, world} from './planFixture';
import {LIA} from './startFixture';

test('the short names of the policies match the documents', () => {
  for (const {id, title} of POLICIES) expect(documents[id].title).toBe(title);
});

test('the legal texts load only when one is opened', async ({page}) => {
  const texts: string[] = [];
  page.on('request', request => { if (request.url().includes('policies/documents.json')) texts.push(request.url()); });
  await page.goto('http://127.0.0.1:4174/');
  await expect(page.getByRole('button', {name: 'Privacy Policy', exact: true})).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(texts).toEqual([]);
  await page.getByRole('button', {name: 'Privacy Policy', exact: true}).click();
  await expect(page.getByRole('article', {name: 'Privacy Policy'})).toBeVisible();
  expect(texts).toHaveLength(1);
});

for (const [online, title] of [[true, 'This didn’t load'], [false, 'You’re offline']] as const) {
  test(`a policy that can’t load offers the public page when the device is ${online ? 'online' : 'offline'}`, async ({page}) => {
    // The browser reports the network of the machine that runs the test, and the checks run without one.
    await page.addInitScript(value => Object.defineProperty(navigator, 'onLine', {get: () => value}), online);
    await page.route('**/policies/documents.json*', route => route.abort());
    await page.goto('http://127.0.0.1:4174/');
    await page.getByRole('button', {name: 'Terms of Service', exact: true}).click();
    const failed = page.getByRole('dialog', {name: title});
    await expect(failed.getByRole('link', {name: 'Read it on the website'})).toHaveAttribute('href', '/terms');
    await failed.getByRole('button', {name: 'Close', exact: true}).last().click();
    await expect(failed).toBeHidden();
  });
}

test('an amount in pesos doesn’t fetch every accented letter', async ({page}) => {
  const fonts: string[] = [];
  page.on('request', request => { if (request.resourceType() === 'font') fonts.push(request.url()); });
  await page.goto('/#invoices');
  await expect(page.getByText('₱').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(fonts.filter(url => url.includes('nunito-currency'))).toHaveLength(1);
  expect(fonts.filter(url => url.includes('nunito-latin-ext'))).toEqual([]);
});

test.describe('a signed-in visitor on a phone', () => {
  test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});
  const ready = (page: Page) => page.getByRole('region', {name: 'Ready to send'});
  /** Answers wait until the test lets them go. */
  const gate = () => { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); return {open, wait}; };
  async function twoReady(page: Page) {
    await world(page, {plans: [plan(1), plan(2, {client: {...DIRK, id: LIA.id, name: LIA.name}})]});
    await expect(ready(page).getByRole('listitem')).toHaveCount(2);
  }

  test('Home’s code is asked for while the account and the first answers are on their way', async ({page}) => {
    await twoReady(page);
    const asked: string[] = [], account = gate(), answers = gate();
    page.on('request', request => asked.push(new URL(request.url()).pathname));
    const code = (file: string) => expect.poll(() => asked.some(path => path.endsWith(file)), file + ' is asked for');
    await page.context().route('https://vayad-fixture.supabase.co/auth/v1/user', async route => { await account.wait; await route.fallback(); });
    await page.context().route('**/api/v1/personal/invoices*', async route => { await answers.wait; await route.fallback(); });
    await page.reload();
    await code('/auth/v1/user').toBe(true);
    await code('/home/Home.tsx').toBe(true);
    account.open();
    await code('/send/ReadyList.tsx').toBe(true);
    await expect(ready(page)).toHaveCount(0);
    answers.open();
    await expect(ready(page).getByRole('listitem')).toHaveCount(2);
  });

  test('nothing moves when the list of what is ready arrives', async ({page}) => {
    await twoReady(page);
    const code = gate();
    await page.route(/\/send\/ReadyList\.tsx/, async route => { await code.wait; await route.continue(); });
    await page.reload();
    await expect(ready(page).getByRole('status').filter({hasText: 'Loading what is ready'})).toBeVisible();
    await settled(page);
    const kept = (await ready(page).boundingBox())!.height;
    code.open();
    await expect(ready(page).getByRole('listitem')).toHaveCount(2);
    await settled(page);
    expect(Math.abs((await ready(page).boundingBox())!.height - kept)).toBeLessThanOrEqual(2);
  });
});
