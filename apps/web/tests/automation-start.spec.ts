import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';
import {DIRK, inDays, plan, today} from './planFixture';
import {choose, invoice, LIA, NOAH, ownMap} from './startFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});

test('reminders start for the chosen invoices, and say where to find them', async ({page}) => {
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, 14), invoice(2, DIRK, -5), invoice(3, NOAH, 7), invoice(4, null, 7)]});
  const dialog = page.getByRole('dialog');
  await expect(page.locator('.flow-title')).toContainText('Off');
  await choose(page, 'Dirk', 'Noah Reyes');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  const ready = dialog.getByRole('list', {name: 'Ready to start'});
  await expect(ready.getByRole('checkbox')).toHaveCount(2);
  await expect(ready).toContainText('INV-0101');
  await expect(ready).toContainText('₱4,000.00');
  // Two of the four dates of the late invoice are over.
  await expect(ready).toContainText('2 dates have passed and are left out.');
  await expect(dialog).toContainText('This client asked for no reminders.');
  await expect(dialog).not.toContainText('Walk-in');
  await dialog.getByRole('button', {name: 'Start for 2 invoices'}).click();
  await expect(dialog.getByRole('heading', {name: 'Reminders are on for 2 invoices'})).toBeVisible();
  await expect(dialog).toContainText('The first message is ready on');
  await expect(dialog).toContainText('“Ready to send” on Home, in Notifications and on the client’s page');
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(page.locator('.flow-title')).toContainText('On for 2 invoices');
  const sent = own.sent.filter(({path}) => path === '').map(({body}) => body as {id: string; estimate_id: string; steps: {send_on: string; channel: string; words: string}[]});
  expect(sent.map(({estimate_id}) => estimate_id)).toEqual([own.invoices[1]!.root_id, own.invoices[0]!.root_id]);
  expect(sent[1]!.steps.map(({send_on}) => send_on)).toEqual([inDays(11), inDays(14), inDays(21), inDays(44)]);
  expect(sent[1]!.steps[0]!.words).toMatch(/^Hi Dirk,\n\n/);
  expect(new Set(sent.map(({id}) => id)).size).toBe(2);
});

test('without chosen clients, the button asks for them first', async ({page}) => {
  await ownMap(page);
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  // Without anyone chosen the sheet stays and says what is missing.
  await dialog.getByRole('button', {name: 'Continue'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('Choose at least one client.');
  await dialog.getByLabel('Dirk', {exact: true}).check();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Continue'}).click();
  await expect(dialog.getByRole('button', {name: 'Start for 1 invoice'})).toBeEnabled();
  await dialog.getByRole('checkbox').uncheck();
  await expect(dialog.getByRole('button', {name: 'Choose an invoice'})).toBeDisabled();
});

test('a client without an address gets one here, and then the invoice can start', async ({page}) => {
  await ownMap(page, {invoices: [invoice(1, LIA, 14)]});
  const dialog = page.getByRole('dialog').first();
  await choose(page, 'Lia Cruz');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  await expect(dialog).toContainText('Nothing can start yet');
  await expect(dialog).toContainText('No email address yet.');
  await dialog.getByRole('button', {name: 'Add it for Lia Cruz'}).click();
  const edit = page.getByRole('dialog').last();
  await edit.getByRole('textbox', {name: 'Email address'}).fill('lia@example.test');
  await edit.getByRole('button', {name: 'Save'}).click();
  await expect(dialog.getByRole('button', {name: 'Start for 1 invoice'})).toBeEnabled();
});

test('an invoice that already has reminders is listed and can’t start twice', async ({page}) => {
  await ownMap(page, {invoices: [invoice(1, DIRK, 14)], plans: [plan(1, {number: 'INV-0101'})]});
  await expect(page.locator('.flow-title')).toContainText('On for 1 invoice');
  await choose(page, 'Dirk');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  await expect(page.getByRole('dialog')).toContainText('Reminders are on already.');
  await expect(page.getByRole('dialog').getByRole('checkbox')).toHaveCount(0);
});

test('a client who wants no reminders is never told that they are on', async ({page}) => {
  await ownMap(page, {invoices: [invoice(2, NOAH, 14)], plans: [plan(2, {number: 'INV-0102', client: NOAH, state: 'opted_out', ready: null})]});
  await choose(page, 'Noah Reyes');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('This client asked for no reminders.');
  await expect(dialog).not.toContainText('Reminders are on already.');
});

test('after midnight the days are worked out again before anything starts', async ({page}) => {
  await page.clock.setFixedTime(new Date(today() + 'T23:59:00'));
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, 0)]});
  await choose(page, 'Dirk');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  const dialog = page.getByRole('dialog'), days = dialog.getByRole('list', {name: /^Messages for Dirk/}).getByRole('listitem');
  await expect(days.first()).toHaveText('Today');
  await page.clock.setFixedTime(new Date(inDays(1) + 'T00:01:00'));
  await dialog.getByRole('button', {name: 'Start for 1 invoice'}).click();
  await expect(page.getByText('It’s a new day. Check the dates, then start.')).toBeVisible();
  expect(own.sent).toEqual([]);
  await expect(days.first()).not.toHaveText('Today');
  await dialog.getByRole('button', {name: 'Start for 1 invoice'}).click();
  await expect(dialog.getByRole('heading', {name: 'Reminders are on for 1 invoice'})).toBeVisible();
  expect((own.sent[0]!.body as {steps: {send_on: string}[]}).steps[0]!.send_on).toBe(inDays(7));
});

test('a lost connection keeps what started, and trying again makes no second plan', async ({page}) => {
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, 14), invoice(2, DIRK, 20)]});
  const dialog = page.getByRole('dialog');
  await choose(page, 'Dirk');
  await page.getByRole('button', {name: 'Start reminders'}).click();
  const ids: string[] = [];
  page.context().on('request', request => { if (request.method() === 'POST' && /\/personal\/messages\/?$/.test(new URL(request.url()).pathname)) ids.push((request.postDataJSON() as {id: string}).id); });
  own.failing = 1;
  await dialog.getByRole('button', {name: 'Start for 2 invoices'}).click();
  await expect(dialog.getByRole('heading', {name: 'Nothing started'})).toBeVisible();
  await expect(dialog).toContainText('2 invoices didn’t start.');
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(dialog).toContainText('Reminders are on for 2 invoices');
  expect(ids).toHaveLength(3);
  expect(ids[0]).toBe(ids[1]);
  expect(own.plans).toHaveLength(2);
});

test('one reminder takes its own words, and one app can go to every reminder', async ({page}) => {
  const own = await ownMap(page, {invoices: [invoice(1, DIRK, 14)]});
  const map = page.getByRole('group', {name: 'Reminder plan'}), dialog = page.getByRole('dialog');
  await choose(page, 'Dirk');
  await map.getByRole('button', {name: /^3 days before/}).click();
  await dialog.getByRole('spinbutton', {name: 'Days'}).fill('5');
  await dialog.getByRole('combobox', {name: 'App'}).selectOption('whatsapp');
  await dialog.getByRole('switch', {name: 'Use this app for every message'}).click();
  await dialog.getByRole('textbox', {name: 'Message'}).fill('Your invoice is due on Friday.');
  await dialog.getByRole('button', {name: 'Save changes'}).click();
  await expect(map.getByRole('button', {name: /^5 days before/})).toContainText('WhatsApp');
  await expect(map.getByRole('button', {name: /^Due today/})).toContainText('WhatsApp');
  // A reminder added now takes the app all the others use.
  await map.getByRole('button', {name: 'Add a step after 30 days overdue'}).click();
  await expect(map.getByRole('button', {name: /^37 days overdue/})).toContainText('WhatsApp');
  // Two reminders can't share a day.
  await map.getByRole('button', {name: /^7 days overdue/}).click();
  await dialog.getByRole('combobox', {name: 'Before or after'}).selectOption('on');
  await dialog.getByRole('button', {name: 'Save changes'}).click();
  await expect(dialog.getByRole('alert')).toContainText('There is already a reminder on this day.');
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  await page.getByRole('button', {name: 'Start reminders'}).click();
  await dialog.getByRole('button', {name: 'Start for 1 invoice'}).click();
  await expect(dialog.getByRole('button', {name: 'Done'})).toBeVisible();
  const {steps} = own.sent.at(-1)!.body as {steps: {send_on: string; channel: string; words: string}[]};
  expect(steps[0]).toEqual({send_on: inDays(9), channel: 'whatsapp', words: 'Hi Dirk,\n\nYour invoice is due on Friday.'});
  expect(steps.map(({channel}) => channel)).toEqual(Array(5).fill('whatsapp'));
});

test('words typed for a reminder wait in its sheet until they are saved or cancelled', async ({page}) => {
  await ownMap(page, {invoices: [invoice(1, DIRK, 14)]});
  const step = page.getByRole('group', {name: 'Reminder plan'}).getByRole('button', {name: /^3 days before/}), dialog = page.getByRole('dialog');
  const words = dialog.getByRole('textbox', {name: 'Message'});
  await step.click();
  const usual = await words.inputValue();
  await words.fill('Your invoice is due on Friday.');
  await dialog.getByRole('button', {name: 'Close'}).click();
  await step.click();
  await expect(words).toHaveValue('Your invoice is due on Friday.');
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  await step.click();
  await expect(words).toHaveValue(usual);
});

test('an email reminder says that the person sends it, where Vayad can also email for them', async ({page}) => {
  await ownMap(page);
  const dates = page.getByRole('group', {name: 'Reminder dates'}), dialog = page.getByRole('dialog');
  await dates.getByRole('button', {name: /^Due today/}).click();
  await expect(dialog).not.toContainText('You send this email yourself.');
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, complete_drafts_configured: true, personal_summary_configured: true, follow_ups_configured: true}});
  });
  await page.context().route(/\/api\/v1\/(mailboxes|follow-ups)$/, route => route.fulfill({status: 503, json: {detail: 'Not in this test'}}));
  await page.reload();
  await dates.getByRole('button', {name: /^Due today/}).click();
  await expect(dialog.getByRole('combobox', {name: 'App'})).toHaveAccessibleDescription(/^You send this email yourself\./);
  await dialog.getByRole('combobox', {name: 'App'}).selectOption('viber');
  await expect(dialog).not.toContainText('You send this email yourself.');
});

for (const colorScheme of ['light', 'dark'] as const) test.describe('in ' + colorScheme, () => {
  test.use({colorScheme});
  test('the map and its sheet can be read, and work by keyboard alone', async ({page}) => {
    test.slow(); // A full check of the page, twice.
    const check = async (what: string) => expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations, what).toEqual([]);
    await ownMap(page, {invoices: [invoice(1, DIRK, 14), invoice(2, DIRK, -60)], plans: [plan(4, {number: 'INV-0104'})]});
    await choose(page, 'Dirk');
    await expect(page.locator('.running-list > li')).toHaveCount(1);
    await check('map');
    const start = page.getByRole('button', {name: 'Start reminders'}), sheet = page.getByRole('dialog');
    await start.focus();
    await page.keyboard.press('Enter');
    const first = sheet.getByRole('checkbox').first();
    await expect(first).toBeChecked();
    await check('sheet');
    for (let steps = 0; steps < 8 && !await first.evaluate(el => el === document.activeElement); steps++) await page.keyboard.press('Tab');
    await expect(first).toBeFocused();
    await page.keyboard.press('Space');
    await expect(first).not.toBeChecked();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(start).toBeFocused();
  });
});
