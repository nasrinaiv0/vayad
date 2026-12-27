import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {answerSender, editLine, reviewPage, settled} from './helpers';
import type {components} from '../src/schema';
import {prepare} from './sessionFixture';

type Profile = components['schemas']['ClientProfile'];
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
const ID = 'cc000000-0000-4000-8000-000000000001';
const OPEN = 'dd000000-0000-4000-8000-000000000001';
const DONE = 'dd000000-0000-4000-8000-000000000002';

function profile(): Profile {
  return {id: ID, name: 'Amihan Studio', email: 'hello@amihan.example', design: null, estimate_count: 2,
    money: [{currency: 'PHP', collected: '12500.00', due: '4000.00', overdue: '8250.50'}],
    estimates: [
      {id: OPEN, root_id: OPEN, number: 'EST-7', issue_date: '2026-11-01', due_date: '2026-12-01', currency: 'PHP', total: '10000.00', balance: '8250.50', state: 'overdue'},
      {id: DONE, root_id: DONE, number: null, issue_date: '2026-10-01', due_date: '2026-10-31', currency: 'PHP', total: '10750.50', balance: '0.00', state: 'paid'}],
    activity: [{kind: 'saved', at: '2026-11-01T02:00:00Z', label: 'EST-7', currency: 'PHP', amount: '10000.00', paid_on: null, payment_id: null}]};
}

async function signIn(page: Page, paid: boolean) {
  const {login} = await prepare(page, paid);
  const current = profile();
  const sent: Array<{method: string; path: string; body: unknown}> = [];
  let refuse = false, broken = false;
  await page.route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route =>
    route.fulfill({json: [{id: ID, name: current.name, email: current.email}]}));
  await page.route('**/api/v1/personal/clients/**', async route => {
    const request = route.request(), url = new URL(request.url());
    expect(request.headers().authorization).toMatch(/^Bearer /);
    if (request.method() !== 'GET') sent.push({method: request.method(), path: url.pathname, body: request.postDataJSON()});
    if (broken && request.method() === 'GET') return route.fulfill({status: 503, json: {detail: 'Unavailable'}});
    if (refuse) { refuse = false; return route.fulfill({status: 409, json: {detail: 'The balance changed'}}); }
    if (url.pathname.endsWith('/design')) {
      current.design = request.postDataJSON();
      return route.fulfill({status: 204, body: ''});
    }
    expect(url.searchParams.get('today')).toMatch(/^\d{4}-\d\d-\d\d$/);
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      Object.assign(current.estimates[0]!, {balance: '7250.50', state: 'overdue'});
      Object.assign(current.money[0]!, {collected: '13500.00', overdue: '7250.50'});
      current.activity.unshift({kind: 'payment', at: '2026-12-23T03:00:00Z', label: 'EST-7', currency: 'PHP', amount: '1000.00', paid_on: body.paid_on, payment_id: body.id});
    } else if (request.method() === 'DELETE') {
      Object.assign(current, {activity: profile().activity, estimates: profile().estimates, money: profile().money});
    }
    return route.fulfill({json: current});
  });
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#clients');
  return {sent, refuseOnce: () => { refuse = true; }, breakProfile: () => { broken = true; }};
}

test('a client opens to their details, money and history, with settings inside', async ({page}) => {
  await signIn(page, true);
  const row = page.getByRole('listitem').filter({hasText: 'Amihan Studio'});
  await expect(row.getByRole('button')).toHaveCount(1);
  await expect(row).not.toContainText('Edit');
  // Business workspaces are switched off, so nothing leads to them.
  await expect(page.getByRole('button', {name: /history/i})).toHaveCount(0);
  await row.getByRole('button').click();
  await expect(page).toHaveURL(new RegExp('#clients/' + ID));
  await expect(page.getByRole('heading', {level: 1, name: 'Amihan Studio'})).toBeVisible();
  await expect(page.getByText('hello@amihan.example')).toBeVisible();
  await expect(page.getByRole('list', {name: 'Ways to reach Amihan Studio'}).getByRole('link', {name: 'Email'})).toHaveAttribute('href', 'mailto:hello@amihan.example');
  const money = page.getByRole('region', {name: 'Money summary'});
  await expect(money.getByRole('term')).toHaveText(['Collected', 'Due', 'Overdue']);
  await expect(money.getByRole('definition')).toHaveText(['₱12,500.00', '₱4,000.00', '₱8,250.50']);
  await settled(page);
  expect((await new AxeBuilder({page}).exclude('.design-frame').analyze()).violations).toEqual([]);
  await page.getByRole('radio', {name: 'Activity'}).click();
  await expect(page.getByText('EST-7 saved')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', {name: 'Client settings'}).click();
  const settings = page.getByRole('dialog', {name: 'Client settings'});
  await expect(settings.getByLabel('Client name')).toHaveValue('Amihan Studio');
  await expect(settings.getByRole('button', {name: 'Delete client'})).toBeVisible();
});

test('a payment is recorded once, updates the totals and can be removed', async ({page}) => {
  const {sent, refuseOnce} = await signIn(page, true);
  await page.goto('/#clients/' + ID);
  await page.getByRole('button', {name: /Record a payment for EST-7/}).click();
  const dialog = page.getByRole('dialog', {name: 'Record a payment'});
  await expect(dialog.getByLabel(/Amount received/)).toHaveValue('8250.50');
  await dialog.getByLabel(/Amount received/).fill('1,000.00');
  refuseOnce();
  await dialog.getByRole('button', {name: 'Record payment'}).click();
  await expect(dialog.getByRole('alert')).toContainText('The balance changed');
  await dialog.getByRole('button', {name: 'Record payment'}).click();
  await expect(dialog).toBeHidden();
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[0]!.body).toMatchObject({estimate_id: OPEN, amount: '1000.00'});
  await expect(page.getByRole('region', {name: 'Money summary'}).getByRole('definition').first()).toHaveText('₱13,500.00');
  await page.getByRole('radio', {name: 'Activity'}).click();
  await page.getByRole('button', {name: 'Remove this payment for EST-7'}).click();
  await expect(page.getByRole('region', {name: 'Money summary'}).getByRole('definition').first()).toHaveText('₱12,500.00');
  expect(sent[2]).toMatchObject({method: 'DELETE'});
});

test('a person who writes cents after a comma records 100,50 and not 10,050', async ({page}) => {
  const {sent} = await signIn(page, true);
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: false, country: 'DE', formatLanguage: 'de'})));
  await page.goto('/#clients/' + ID);
  await page.reload();
  await page.getByRole('button', {name: /Record a payment for EST-7/}).click();
  const dialog = page.getByRole('dialog', {name: 'Record a payment'}), amount = dialog.getByLabel(/Amount received/);
  await expect(amount).toHaveValue('8250,50');
  await amount.fill('1,234');
  await expect(dialog.getByText(/will be recorded/)).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Record payment'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('Is this 1234 or 1,23? Write it that way.');
  await expect(amount).toBeFocused();
  expect(sent).toHaveLength(0);
  await amount.fill('100,50');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByText('₱100,50 will be recorded.')).toBeVisible();
  await dialog.getByRole('button', {name: 'Record payment'}).click();
  await expect(dialog).toBeHidden();
  expect(sent[0]!.body).toMatchObject({amount: '100.50'});
});

test('the design is changed from the client and new invoices start with it', async ({page}) => {
  const {sent} = await signIn(page, true);
  await page.goto('/#clients/' + ID);
  await page.getByRole('button', {name: /Invoice design/}).click();
  const dialog = page.getByRole('dialog', {name: 'Invoice design'});
  const choice = dialog.getByRole('listitem').filter({hasText: 'Imperial Navy'}).getByRole('button');
  await choice.click();
  await expect(dialog).toBeHidden();
  expect(sent[0]).toMatchObject({path: `/api/v1/personal/clients/${ID}/design`, body: {design: {name: 'Imperial Navy'}, background: null}});
  await expect(page.getByRole('button', {name: /Invoice design/})).toContainText('Default for this client');
  await page.getByRole('button', {name: 'New invoice', exact: true}).click();
  await expect(page.getByRole('button', {name: /^Bill to Amihan Studio/})).toBeVisible();
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  await expect(reviewPage(page).locator('.pi')).toBeVisible();
  await expect(reviewPage(page).locator('.pi')).toContainText('Amihan Studio');
});

test('a Free account sees the details and settings it keeps on this device', async ({page}) => {
  await signIn(page, false);
  await page.getByRole('button', {name: 'Add client'}).click();
  await page.getByLabel('Client name').fill('Local Baker');
  await page.getByRole('button', {name: 'Save client'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Local Baker'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'See what they paid and owe'})).toBeVisible();
  await expect(page.getByRole('region', {name: 'Money summary'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Client settings'}).click();
  await page.getByRole('button', {name: 'Delete client'}).click();
  await page.getByRole('button', {name: 'Delete client'}).click();
  await expect(page).toHaveURL(/#clients$/);
  await expect(page.getByRole('heading', {name: 'No clients yet'})).toBeVisible();
});

test('the whole estimate and its buttons fit one phone screen, and saving sets the client design', async ({page}) => {
  const {sent} = await signIn(page, true);
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const content = route.request().postDataJSON();
    const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json();
    await route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null}});
  });
  await page.route('**/api/v1/personal/clients/design', route => {
    sent.push({method: 'POST', path: 'design', body: route.request().postDataJSON()});
    return route.fulfill({json: {id: ID, name: 'Amihan Studio', created: false}});
  });
  await page.goto('/#clients/' + ID);
  await page.getByRole('button', {name: /Invoice design/}).click();
  await page.getByRole('dialog').getByRole('listitem').filter({hasText: 'Imperial Navy'}).getByRole('button').click();
  await page.getByRole('button', {name: 'New invoice', exact: true}).click();
  // Without an item the review first says what is missing, and the page starts lower.
  await editLine(page, 1, {description: 'Website', unit_price: '1500.00'});
  for (const height of [844, 667]) {
    await page.setViewportSize({width: height === 667 ? 375 : 390, height});
    if (height === 844) {
      await page.getByRole('button', {name: 'Review', exact: true}).click();
      await answerSender(page);
    }
    const review = reviewPage(page);
    await expect(review.locator('.pi')).toBeVisible();
        const paper = (await review.locator('.pi').boundingBox())!, save = (await review.getByRole('button', {name: 'Save', exact: true}).boundingBox())!;
    expect(paper.y + paper.height).toBeLessThanOrEqual(save.y);
    expect(save.y + save.height).toBeLessThan(height);
    // Both in one look: the page may still be settling into the new size.
    const send = await review.getByRole('button', {name: 'Send', exact: true}).elementHandle();
    const tops = await review.getByRole('button', {name: 'Save', exact: true}).evaluate((button, other) => [button, other!].map(one => one.getBoundingClientRect().top), send);
    expect(tops[0]).toBe(tops[1]);
  }
  const review = reviewPage(page);
  await expect(review).toContainText('Saving also makes this design the default for Amihan Studio.');
  await review.getByRole('button', {name: 'Save', exact: true}).click();
  await expect(review.getByRole('status')).toContainText('New invoices for Amihan Studio start with this design.');
  expect(sent.at(-1)!.body).toMatchObject({client_name: 'Amihan Studio', client_email: 'hello@amihan.example', design: {design: {name: 'Imperial Navy'}}});
});

test('saving never replaces a client’s design that could not be read', async ({page}) => {
  const {sent, breakProfile} = await signIn(page, true);
  breakProfile();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: /^Bill to/}).click();
  await page.getByRole('dialog').getByRole('button', {name: /Amihan Studio/}).click();
  await expect(page.getByRole('button', {name: /^Bill to Amihan Studio/})).toBeVisible();
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  const review = reviewPage(page);
  await expect(review.getByRole('article').first()).toBeVisible();
  await expect(review).not.toContainText('Saving also makes this design the default');
  await review.getByRole('button', {name: 'Save', exact: true}).click();
  await expect(review.getByRole('status')).toContainText('Invoice saved.');
  expect(sent.filter(({path}) => path.endsWith('/design'))).toEqual([]);
});
