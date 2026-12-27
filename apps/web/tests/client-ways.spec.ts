import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow, settled} from './helpers';
import {identity, prepare} from './sessionFixture';

/* How to reach a client: asked in one short form, kept in one place, and one tap away on the client's page. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
const DIRK = {id: 'cc000000-0000-4000-8000-000000000001', name: 'Dirk', email: 'dirk@example.test', phone: '+639000000001', messenger: 'dirk.example', instagram: '', telegram: '',
  channel: 'whatsapp', opted_out: false};

async function clients(page: Page, {paid = true, unread = false} = {}) {
  const saved: Array<Record<string, unknown>> = [];
  let card: Record<string, unknown> | null = DIRK;
  const fixture = await prepare(page, paid);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => {
    const request = route.request(), one = request.headers().accept?.includes('vnd.pgrst.object') === true;
    if (request.method() !== 'GET') { const body = request.postDataJSON() as Record<string, unknown>; saved.push(body); card = {...card, ...body}; }
    else if (unread && request.url().includes('messenger')) return route.fulfill({status: 503, json: {message: 'Unavailable'}});
    return route.fulfill({json: one ? card : [card]});
  });
  await page.context().route('**/api/v1/personal/clients/**', route => route.fulfill({json: {id: card!.id, name: card!.name, email: card!.email, design: null, estimate_count: 0, money: [], estimates: [], activity: []}}));
  await fixture.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#clients');
  return {saved};
}

test('a client is reached with one tap, the app they like best first', async ({page}) => {
  await clients(page);
  await page.getByRole('button', {name: /Dirk/}).click();
  const ways = page.getByRole('list', {name: 'Ways to reach Dirk'}).getByRole('link');
  await expect(ways).toHaveText(['WhatsApp', 'Email', 'Messenger']);
  expect(await ways.evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(['https://wa.me/639000000001', 'mailto:dirk@example.test', 'https://m.me/dirk.example']);
  await expect(page.getByText('+63 900 000 0001')).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await settled(page);
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
});

test('the form checks the number and reads usernames from pasted links', async ({page}) => {
  const {saved} = await clients(page);
  await page.getByRole('button', {name: 'Add client'}).click();
  const form = page.getByRole('dialog', {name: 'Add client'});
  await expect(form.getByLabel('Messenger username')).toBeHidden();
  await form.getByLabel('Client name').fill('Amihan Studio');
  await form.getByLabel('Phone (optional)').fill('12');
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(form.getByRole('alert')).toHaveText('Check the phone number and its country.');
  await form.getByLabel('Phone (optional)').fill('0900 000 0002');
  await form.getByRole('button', {name: 'More ways to reach them'}).click();
  await form.getByLabel('Messenger username').fill('not a name');
  await form.getByLabel('Instagram username').fill('https://www.instagram.com/amihan.example/');
  await form.getByLabel('Telegram username').fill('@amihan_example');
  await form.getByLabel('They like best').selectOption({label: 'Telegram'});
  await form.getByRole('switch', {name: 'Don’t send reminders'}).click();
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(form.getByRole('alert')).toHaveText('Paste their profile link or type their username.');
  expect(saved).toEqual([]);
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await form.getByLabel('Messenger username').fill('m.me/amihan.example');
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Amihan Studio'})).toBeVisible();
  expect(saved).toEqual([{id: expect.any(String), name: 'Amihan Studio', email: '', phone: '+639000000002', messenger: 'amihan.example', instagram: 'amihan.example',
    telegram: 'amihan_example', channel: 'telegram', opted_out: true}]);
});

for (const [width, height] of [[320, 568], [844, 390]] as const) {
  test(`a username that can’t be right comes into view at ${width}x${height}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await clients(page);
    await page.getByRole('button', {name: 'Add client'}).first().click();
    const form = page.getByRole('dialog', {name: 'Add client'}), wrong = form.getByLabel('Messenger username');
    await form.getByLabel('Client name').fill('Amihan Studio');
    await form.getByRole('button', {name: 'More ways to reach them'}).click();
    await wrong.fill('not a name');
    await form.getByLabel('Client name').scrollIntoViewIfNeeded();
    await form.getByRole('button', {name: 'Save client'}).click();
    await expect(wrong).toBeFocused();
    const title = await form.locator('.sheet-head').boundingBox(), foot = await form.locator('.sheet-foot').boundingBox();
    const field = await wrong.boundingBox(), line = await form.getByRole('alert').boundingBox();
    expect(field!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
    expect(line!.y + line!.height).toBeLessThanOrEqual(foot!.y);
  });
}

test('ways that couldn’t be read are never replaced by empty ones', async ({page}) => {
  const {saved} = await clients(page, {unread: true});
  await page.getByRole('button', {name: /Dirk/}).click();
  await page.getByRole('button', {name: 'Client settings'}).click();
  const form = page.getByRole('dialog', {name: 'Client settings'});
  await expect(form.getByText('The phone number and other ways couldn’t be loaded. They stay as they are.')).toBeVisible();
  await form.getByLabel('Client name').fill('Dirk Example');
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(form).toBeHidden();
  expect(saved).toEqual([{name: 'Dirk Example', email: 'dirk@example.test'}]);
});

test('a Free account keeps the same details on this device, and the list stays where it was', async ({page}) => {
  await clients(page, {paid: false});
  await page.getByRole('button', {name: 'Add client'}).click();
  await page.getByLabel('Client name').fill('Dirk');
  await page.getByLabel('Phone (optional)').fill('0900 000 0001');
  await page.getByRole('button', {name: 'Save client'}).click();
  await expect(page.getByRole('list', {name: 'Ways to reach Dirk'}).getByRole('link', {name: 'WhatsApp'})).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), 'vayad.contacts.' + identity(1))).toContain('"phone":"+639000000001"');
  await page.goBack();
  await page.getByLabel('Find a client').fill('dir');
  await page.getByRole('button', {name: /Dirk/}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Dirk'})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('searchbox', {name: 'Find a client'})).toHaveValue('dir');
});
