import {expect, test, type Page} from '@playwright/test';
import {DIRK, inDays, plan, step} from './planFixture';
import {invoice, LIA, ownMap} from './startFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});
const badge = (page: Page) => page.locator('.flow-title');
const rows = (page: Page) => page.locator('.running-list > li');
/** What the service has of the first invoice, and which saves were asked for. */
async function savedInvoice(page: Page) {
  const asked: string[] = [];
  const content = {client_name: 'Dirk', draft_number: 'INV-0101', payment_terms_days: 14,
    invoice: {currency: 'PHP', issue_date: inDays(-21), due_date: inDays(-7), notes: '', terms: '', items: [{description: 'Website', quantity: '1', unit: '', unit_price: '4000', discount_percent: '0', tax_percent: '0'}]}};
  const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json() as unknown;
  await page.context().route('**/api/v1/personal/drafts/**', route => {
    asked.push(new URL(route.request().url()).pathname.split('/').at(-1)!);
    return route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null}});
  });
  return asked;
}
const more = (page: Page, number: string, name = 'Dirk') => page.getByRole('button', {name: `More for ${name}, ${number}`});

test('the reminders that are on say what comes next, and can pause and continue', async ({page}) => {
  await ownMap(page, {plans: [plan(1, {number: 'INV-0101', ready: null, steps: [step(1, 4), step(2, 9)]}), plan(2, {number: 'INV-0102'}), plan(3, {number: 'INV-0103', state: 'paid', ready: null})]});
  await expect(badge(page)).toContainText('On for 2 invoices');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first()).toContainText('Ready to send · WhatsApp');
  await expect(rows(page).last()).toContainText(/Next on .*\u00a0· WhatsApp/);
  // On a phone the badge leads to them.
  await badge(page).getByRole('button', {name: 'On for 2 invoices'}).click();
  await expect(rows(page).first()).toBeInViewport();
  for (const number of ['INV-0101', 'INV-0102']) {
    await more(page, number).click();
    await page.getByRole('menuitem', {name: 'Pause'}).click();
    await expect(rows(page).filter({hasText: number})).toContainText('Paused');
    // Somebody who doesn't look at the row hears it.
    await expect(page.locator('.toasts [role=status]')).toContainText('Reminders paused');
  }
  await expect(badge(page)).toContainText('Paused');
  await more(page, 'INV-0101').click();
  await page.getByRole('menuitem', {name: 'Continue'}).click();
  await expect(badge(page)).toContainText('On for 1 invoice');
  await expect(page.locator('.toasts [role=status]')).toContainText('Reminders are on again');
});

test('reminders that wait for an account deletion say so and don’t offer another try', async ({page}) => {
  const own = await ownMap(page, {plans: [plan(1, {number: 'INV-0101', state: 'paused', ready: null, steps: [step(1, 4)]})]});
  own.leaving = true;
  await more(page, 'INV-0101').click();
  await page.getByRole('menuitem', {name: 'Continue'}).click();
  await expect(page.getByText('Reminders wait because you asked us to delete your account.')).toBeVisible();
  await expect(rows(page)).toContainText('Paused');
});

test('removing can be undone while nothing was sent, and is asked first after that', async ({page}) => {
  const own = await ownMap(page, {plans: [plan(1, {number: 'INV-0101', ready: null, steps: [step(1, 4)]}),
    plan(2, {number: 'INV-0102', ready: null, steps: [step(1, -4, {status: 'sent', settled_at: new Date().toISOString()}), step(2, 9)]})]});
  await more(page, 'INV-0101').click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('button', {name: 'Undo'}).last().click();
  await expect(rows(page)).toHaveCount(2);
  expect(own.plans).toHaveLength(2);
  await more(page, 'INV-0102').click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  const dialog = page.getByRole('dialog', {name: 'Remove these reminders?'});
  await dialog.getByRole('button', {name: 'Keep them'}).click();
  await expect(rows(page)).toHaveCount(2);
  await more(page, 'INV-0102').click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  await dialog.getByRole('button', {name: 'Remove'}).click();
  await expect(rows(page)).toHaveCount(1);
});

test('a row opens its invoice, and the menu opens the client', async ({page}) => {
  const running = plan(1, {number: 'INV-0101'});
  await ownMap(page, {plans: [running]});
  const asked = await savedInvoice(page);
  await rows(page).getByRole('button', {name: /^Dirk/}).click();
  await expect(page).toHaveURL(/#invoices\/new/);
  expect(asked[0]).toBe(running.estimate_id);
  await page.goto('/#automation');
  await more(page, 'INV-0101').click();
  await page.getByRole('menuitem', {name: 'Open client'}).click();
  await expect(page).toHaveURL(new RegExp(`#clients/${DIRK.id}`));
});

test('an open invoice says how its reminders stand, and starts them for itself alone', async ({page}) => {
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, -7), invoice(2, DIRK, 14)], plans: [plan(1, {number: 'INV-0101', ready: null, steps: [step(1, 0)]})]});
  await savedInvoice(page);
  const reminders = page.getByRole('list', {name: 'After you send it'}).getByRole('button', {name: /^Reminders/}), dialog = page.getByRole('dialog');
  await rows(page).getByRole('button', {name: /^Dirk/}).click();
  await expect(reminders).toContainText('Today · WhatsApp');
  await reminders.click();
  await expect(page).toHaveURL(new RegExp(`#clients/${DIRK.id}`));
  await page.goto('/#automation');
  await more(page, 'INV-0101').click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  await expect(rows(page)).toHaveCount(0);
  await page.goto('/#invoices/new');
  await expect(reminders).toContainText('Plan messages until it’s paid');
  await reminders.click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog).not.toContainText('INV-0102');
  await dialog.getByRole('button', {name: 'Start for 1 invoice'}).click();
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(reminders).toContainText(/Ready to send|Today|Next on/);
  expect(own.plans.map(({estimate_id}) => estimate_id)).toEqual([invoice(1, DIRK, -7).root_id]);
});

test('a changed map reaches running reminders only after a question', async ({page}) => {
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, 2), invoice(2, DIRK, -8), invoice(3, LIA, 20)], plans: [
    // Its first message is sent, so its day never comes again.
    plan(1, {number: 'INV-0101', due_date: inDays(2), ready: null, steps: [step(1, -1, {status: 'sent', settled_at: new Date().toISOString()}), step(2, 9)]}),
    // Its message of yesterday still waits, so it stays ready with the new words.
    plan(2, {number: 'INV-0102', due_date: inDays(-8), ready: 1, steps: [step(1, -1), step(2, 23)]}),
    plan(3, {number: 'INV-0103', client: LIA, due_date: inDays(20), ready: null, steps: [step(1, 20)]})]});
  await expect(page.locator('.running-foot')).toContainText('Changing the map doesn’t change these reminders.');
  const sent = own.sent.length;
  await page.getByRole('button', {name: 'Use for running reminders'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('replace every message you haven’t sent yet');
  await expect(dialog).toContainText('These stay as they are');
  await expect(dialog).toContainText('No email address yet.');
  expect(own.sent).toHaveLength(sent);
  await dialog.getByRole('button', {name: 'Use for 2 invoices'}).click();
  await expect(dialog.getByRole('heading', {name: 'Changed for 2 invoices'})).toBeVisible();
  const bodies = own.sent.slice(sent).map(({body}) => body as {replaces: string; estimate_id: string; steps: {send_on: string}[]});
  const first = bodies.find(({replaces}) => replaces === plan(1).id)!, second = bodies.find(({replaces}) => replaces === plan(2).id)!;
  expect(first.steps.map(({send_on}) => send_on)).toEqual([inDays(2), inDays(9), inDays(32)]);
  expect(second.steps.map(({send_on}) => send_on)).toEqual([inDays(0), inDays(22)]);
  await dialog.getByRole('button', {name: 'Done'}).click();
  // Nothing is left to change for these two, and the third one can't.
  await expect(page.getByRole('button', {name: 'Use for running reminders'})).toHaveCount(0);
});
