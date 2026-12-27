import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow, settled} from './helpers';
import {DIRK, estimate, inDays, plan, step, world} from './planFixture';
import {ANDROID, block, outside} from './sendFixture';

/* Reminders a person sends themselves: planned on the client's page, ready on Home, in the bell and there. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, userAgent: ANDROID, hasTouch: true, isMobile: true});
const ready = (page: Page) => page.getByRole('region', {name: 'Ready to send'});
const asked = (page: Page) => page.getByRole('dialog', {name: 'Did you send it?'});
const facts = `EST-1: PHP 4,000.00, due `;
const clean = async (page: Page) => {
  await settled(page);
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
};

test('a reminder that is ready goes out from Home with one tap, and only counts as sent when the person says so', async ({page}) => {
  const state = await world(page, {plans: [plan(1)]});
  const row = ready(page).getByRole('listitem');
  await expect(row).toContainText('Dirk');
  await expect(row).toContainText('EST-1 · ₱4,000.00 · was due');
  // The line above the name never says that nothing is left to do.
  await expect(page.getByRole('banner')).toContainText('1 ready to send', {timeout: 8000});
  await clean(page);
  await row.getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(asked(page)).toContainText('Opened in WhatsApp. Vayad can’t see what happens there.');
  const [link = ''] = (await outside(page)).opened;
  expect(link).toMatch(/^https:\/\/wa\.me\/639000000001\?text=/);
  expect(decodeURIComponent(link)).toContain(facts);
  expect(decodeURIComponent(link)).toContain('Account no.: 0000 0000 00\n\nNasrinAI Software Development');
  await asked(page).getByRole('button', {name: 'Not yet'}).click();
  expect(state.sent).toEqual([]);
  await expect(row).toBeVisible();

  await row.getByRole('button', {name: 'Open WhatsApp'}).click();
  state.failing = 1;
  await asked(page).getByRole('button', {name: 'Yes, sent'}).click();
  await expect(page.getByText('Vayad couldn’t save that you sent it. Try again.')).toBeVisible();
  await asked(page).getByRole('button', {name: 'Yes, sent'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ready(page)).toHaveCount(0);
  await expect(page.getByRole('banner')).toContainText('All caught up');
  expect(state.sent).toEqual([{path: `/${plan(1).id}/steps/1`, body: {channel: 'whatsapp', sent: true}}]);
});

test('the bell lists the same reminders, and one can be edited, sent another way or skipped', async ({page}) => {
  const state = await world(page, {plans: [plan(1, {steps: [step(1, 0, {channel: 'messenger'}), step(2, 7)]})]});
  await page.getByRole('banner').getByRole('button', {name: /^Notifications, 1 new/}).click();
  const row = ready(page).getByRole('listitem');
  await expect(row.getByRole('button', {name: 'Open Messenger'})).toBeVisible();
  await clean(page);
  // A username is missing, so the sheet asks for it and keeps it.
  await row.getByRole('button', {name: 'Open Messenger'}).click();
  const step1 = page.getByRole('dialog', {name: 'Messenger'});
  await step1.getByLabel('Messenger username').fill('dirk.example');
  await step1.getByRole('button', {name: 'Continue'}).click();
  await expect(step1.getByRole('button', {name: 'Copy and open Messenger'})).toBeEnabled();
  expect(state.sent).toEqual([{path: 'client', body: {messenger: 'dirk.example'}}]);
  await step1.getByRole('button', {name: 'Back'}).click();
  await page.getByRole('dialog', {name: 'Send'}).getByRole('button', {name: /^WhatsApp/}).click();
  const letter = page.getByRole('dialog', {name: 'WhatsApp'});
  await letter.getByLabel('Your message').fill('Good morning Dirk');
  await letter.getByRole('button', {name: 'Open WhatsApp'}).click();
  await asked(page).getByRole('button', {name: 'Yes, sent'}).click();
  await expect(page.getByText(/^Marked as sent\. The next one is ready on/)).toBeVisible();
  expect(state.sent.at(-1)).toEqual({path: `/${plan(1).id}/steps/1`, body: {channel: 'whatsapp', sent: true}});
  expect(decodeURIComponent((await outside(page)).opened[0]!)).toContain('Good morning Dirk\n\n' + facts);
  await expect(page.getByText('You’re all caught up')).toBeVisible();
});

test('a skip and "Mark as sent" are in the menu', async ({page}) => {
  const state = await world(page, {plans: [plan(1), plan(2, {client: {...DIRK, id: 'cc000000-0000-4000-8000-000000000002', name: 'Amihan Studio'}})]});
  await ready(page).getByRole('button', {name: 'More for Dirk'}).click();
  await page.getByRole('menuitem', {name: 'Skip this one'}).click();
  await expect(ready(page).getByRole('listitem')).toHaveCount(1);
  await ready(page).getByRole('button', {name: 'More for Amihan Studio'}).click();
  await page.getByRole('menuitem', {name: 'Mark as sent'}).click();
  await expect(ready(page)).toHaveCount(0);
  await expect.poll(() => state.sent.map(({body}) => body), {timeout: 15_000}).toEqual([{channel: 'whatsapp', sent: false}, {channel: 'whatsapp', sent: true}]);
});

test('a skip and "Mark as sent" can be undone before the service hears of them', async ({page}) => {
  const state = await world(page, {plans: [plan(1)]});
  const row = ready(page).getByRole('listitem');
  for (const [choice, said] of [['Skip this one', 'Skipped'], ['Mark as sent', 'Marked as sent']] as const) {
    await row.getByRole('button', {name: 'More for Dirk'}).click();
    await page.getByRole('menuitem', {name: choice}).click();
    await expect(ready(page)).toHaveCount(0);
    const note = page.getByRole('status').filter({hasText: said});
    await note.getByRole('button', {name: 'Undo'}).click();
    await expect(row).toBeVisible();
    await expect(note).toHaveCount(0);
  }
  expect(state.sent).toEqual([]);
  // Without Undo it counts, and a failure brings the reminder back.
  state.failing = 1;
  await row.getByRole('button', {name: 'More for Dirk'}).click();
  await page.getByRole('menuitem', {name: 'Skip this one'}).click();
  await expect(page.getByRole('alert').filter({hasText: 'Vayad couldn’t save this. Try again.'})).toBeVisible({timeout: 15_000});
  await expect(row).toBeVisible();
});

test('own words stay with a reminder until it is sent, also when its app is opened from the list', async ({page}) => {
  const state = await world(page, {plans: [plan(1)]});
  const row = ready(page).getByRole('listitem'), letter = page.getByRole('dialog', {name: 'WhatsApp'});
  const edit = async () => { await row.getByRole('button', {name: 'More for Dirk'}).click(); await page.getByRole('menuitem', {name: 'Edit the message'}).click(); };
  await edit();
  await letter.getByLabel('Your message').fill('Good morning Dirk');
  await letter.getByRole('button', {name: 'Close'}).click();
  await edit();
  await expect(letter.getByLabel('Your message')).toHaveValue('Good morning Dirk');
  await letter.getByRole('button', {name: 'Close'}).click();
  await page.reload();
  await row.getByRole('button', {name: 'Open WhatsApp'}).click();
  await asked(page).getByRole('button', {name: 'Yes, sent'}).click();
  await expect(ready(page)).toHaveCount(0);
  expect(decodeURIComponent((await outside(page)).opened[0]!)).toContain('Good morning Dirk\n\n' + facts);
  expect(state.sent).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('vayad.unsaved.')))).toEqual([]);
});

test('own words go with a reminder that is skipped, and stay when the skip is undone', async ({page}) => {
  const state = await world(page, {plans: [plan(1)]});
  const row = ready(page).getByRole('listitem'), letter = page.getByRole('dialog', {name: 'WhatsApp'});
  const waiting = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('vayad.unsaved.')).map(([, value]) => value).join());
  const skip = async () => { await row.getByRole('button', {name: 'More for Dirk'}).click(); await page.getByRole('menuitem', {name: 'Skip this one'}).click(); };
  await row.getByRole('button', {name: 'More for Dirk'}).click();
  await page.getByRole('menuitem', {name: 'Edit the message'}).click();
  await letter.getByLabel('Your message').fill('Good morning Dirk');
  await letter.getByRole('button', {name: 'Close'}).click();
  await skip();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(row).toBeVisible();
  expect(await waiting()).toContain('Good morning Dirk');
  await skip();
  await expect.poll(() => state.sent, {timeout: 15_000}).toHaveLength(1);
  await expect.poll(waiting).toBe('');
});

test('nothing opens when a payment arrived meanwhile', async ({page}) => {
  const state = await world(page, {plans: [plan(1)]});
  await expect(ready(page)).toBeVisible();
  state.plans = [plan(1, {state: 'paid', balance: '0.00', ready: null})];
  await ready(page).getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(page.getByText('This reminder isn’t needed anymore.')).toBeVisible();
  await expect(ready(page)).toHaveCount(0);
  expect((await outside(page)).opened).toEqual([]);
});

test('a paid invoice closes its message, and the person hears why and not that copying failed', async ({page}) => {
  const other = {...DIRK, id: 'cc000000-0000-4000-8000-000000000009', name: 'Lia Cruz'};
  const byMessenger = plan(1, {client: {...DIRK, messenger: 'dirk.example'}, steps: [step(1, 0, {channel: 'messenger'})]});
  const state = await world(page, {plans: [byMessenger, plan(2, {client: other})]});
  const row = ready(page).getByRole('listitem').filter({hasText: 'Dirk'}), letter = page.getByRole('dialog', {name: 'Messenger'});
  const edit = async () => { await row.getByRole('button', {name: 'More for Dirk'}).click(); await page.getByRole('menuitem', {name: 'Edit the message'}).click(); };
  await edit();
  // A part payment on another device: the message has to be read again.
  state.plans = [{...byMessenger, balance: '1000.00'}, plan(2, {client: other})];
  await letter.getByRole('button', {name: 'Copy and open Messenger'}).click();
  await expect(letter.getByRole('status').filter({hasText: 'This reminder just changed. Look at it again before you send it.'})).toBeVisible();
  await expect(letter).toContainText('1,000.00');
  // Then the rest is paid, while the other client's message is still ready.
  state.plans = [{...byMessenger, state: 'paid', balance: '0.00', ready: null}, plan(2, {client: other})];
  await letter.getByRole('button', {name: 'Copy and open Messenger'}).click();
  await expect(page.getByText('This reminder isn’t needed anymore.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ready(page).getByRole('listitem')).toHaveCount(1);
  const {opened, copied} = await outside(page);
  expect({opened, copied}).toEqual({opened: [], copied: []});
});

test('a reminder that the browser kept closed opens with one more tap', async ({page}) => {
  await world(page, {plans: [plan(1)]});
  await block(page);
  await ready(page).getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(page.getByRole('dialog', {name: 'Open WhatsApp'}).getByRole('link', {name: 'Open WhatsApp'})).toHaveAttribute('href', /^https:\/\/wa\.me\/639000000001\?text=/);
  await expect(asked(page)).toHaveCount(0);
});

test('reminders are planned from a ready-made plan, changed by the day, and stopped with a way back', async ({page}) => {
  const state = await world(page, {estimates: [estimate(1)]});
  await page.goto('/#clients/' + DIRK.id);
  const card = page.getByRole('region', {name: 'Reminders', exact: true});
  await card.getByRole('button', {name: 'Start reminders'}).click();
  const sheet = page.getByRole('dialog', {name: 'Start reminders'});
  const days = sheet.getByRole('list', {name: 'Reminders in order'}).getByRole('listitem');
  await expect(days).toHaveCount(4);
  await expect(days.first()).toContainText('3 days before the due date · WhatsApp');
  await sheet.getByRole('radio', {name: 'Gentle'}).click();
  await expect(days).toHaveCount(3);
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await days.nth(1).getByRole('button').click();
  const one = page.getByRole('dialog', {name: 'Change this reminder'});
  await one.getByLabel('Day').fill(inDays(14));
  await one.getByRole('button', {name: 'Done'}).click();
  await expect(one.getByRole('alert')).toHaveText('Send one message a day at most.');
  await one.getByLabel('Day').fill(inDays(16));
  await one.getByLabel('App').selectOption({label: 'Instagram'});
  await expect(one.getByText('Vayad asks how to reach Dirk there when this one is ready.')).toBeVisible();
  await one.getByLabel('Message').fill('Hi Dirk, how are you?');
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await one.getByRole('button', {name: 'Done'}).click();
  await days.nth(2).getByRole('button').click();
  await one.getByRole('button', {name: 'Remove'}).click();
  await expect(days).toHaveCount(2);

  // A retry keeps the plan's ID, so it can't start twice.
  state.failing = 1;
  await sheet.getByRole('button', {name: 'Start reminders'}).click();
  await expect(sheet.getByRole('alert')).toHaveText('Vayad couldn’t start these reminders. Your days are still here.');
  await sheet.getByRole('button', {name: 'Start reminders'}).click();
  await expect(sheet).toBeHidden();
  const body = state.sent[0]!.body as Record<string, unknown>;
  expect(body).toEqual({id: expect.any(String), estimate_id: estimate(1).id, time_zone: expect.any(String), steps: [
    {send_on: inDays(14), channel: 'whatsapp', words: 'Hi Dirk,\n\nA friendly reminder about this one.'}, {send_on: inDays(16), channel: 'instagram', words: 'Hi Dirk, how are you?'}]});

  const running = card.getByRole('article', {name: 'Reminders for EST-1'});
  await expect(running).toContainText('Reminders stop when nothing is left to pay.');
  await expect(running.getByRole('listitem')).toHaveCount(1);
  await running.getByRole('button', {name: 'Show all 2'}).click();
  await expect(running.getByRole('listitem')).toHaveCount(2);
  await clean(page);
  const more = running.getByRole('button', {name: 'More for the reminders of EST-1'});
  await more.click();
  await page.getByRole('menuitem', {name: 'Pause'}).click();
  await expect(running).toContainText('Nothing gets ready until you continue.');
  await expect(page.locator('.toasts [role=status]')).toContainText('Reminders paused');
  await more.click();
  await page.getByRole('menuitem', {name: 'Continue'}).click();
  await expect(page.locator('.toasts [role=status]')).toContainText('Reminders are on again');
  await more.click();
  await page.getByRole('menuitem', {name: 'Pause'}).click();
  await expect(running).toContainText('Nothing gets ready until you continue.');
  await more.click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  await expect(running).toHaveCount(0);
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(running).toContainText('Paused');
  expect(state.sent.map(({path}) => path.split('/').at(-1))).toEqual(['', 'pause', 'continue', 'pause', 'remove', '', 'pause']);
  expect(state.sent[5]!.body).toEqual({...body, id: expect.not.stringContaining(String(body.id)), estimate_id: estimate(1).root_id});
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('a plan with a history asks before it is removed, and says why it stopped', async ({page}) => {
  const past = [step(1, -7, {status: 'sent', settled_at: inDays(-7) + 'T03:00:00Z'}), step(2, -1, {status: 'skipped', settled_at: inDays(-1) + 'T03:00:00Z'}), step(3, 7)];
  const state = await world(page, {plans: [plan(1, {state: 'paid', balance: '0.00', ready: null, steps: past})]});
  await page.goto('/#clients/' + DIRK.id);
  const stopped = page.getByRole('article', {name: 'Reminders for EST-1'});
  await expect(stopped).toContainText('Nothing is left to pay, so the reminders stopped.');
  await stopped.getByRole('button', {name: 'Show all 3'}).click();
  await expect(stopped.getByRole('listitem').first()).toContainText('You sent it on');
  await expect(stopped.getByRole('listitem').nth(1)).toContainText('Skipped');
  await stopped.getByRole('button', {name: 'More for the reminders of EST-1'}).click();
  await page.getByRole('menuitem', {name: 'Remove'}).click();
  const question = page.getByRole('dialog', {name: 'Remove these reminders?'});
  await expect(question.getByRole('button', {name: 'Keep them'})).toBeFocused();
  expect(state.sent).toEqual([]);
  await question.getByRole('button', {name: 'Remove'}).click();
  await expect(page.getByText('Reminders removed')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Undo'})).toHaveCount(0);
});

test('a client who doesn’t want reminders gets none', async ({page}) => {
  await world(page, {estimates: [estimate(1)], client: {...DIRK, opted_out: true}});
  await page.goto('/#clients/' + DIRK.id);
  const card = page.getByRole('region', {name: 'Reminders', exact: true});
  await expect(card).toContainText('Dirk doesn’t want reminders, so Vayad prepares none.');
  await expect(card.getByRole('button', {name: 'Start reminders'})).toHaveCount(0);
});

test('reminders that couldn’t be checked are never shown as none', async ({page}) => {
  const state = await world(page, {broken: true});
  await expect(ready(page).getByRole('alert')).toContainText('Your reminders couldn’t be loaded.');
  await page.getByRole('banner').getByRole('button', {name: /^Notifications/}).click();
  await expect(page.getByRole('alert')).toContainText('Vayad couldn’t check which reminders are ready. Check your connection.');
  await expect(page.getByText('You’re all caught up')).toHaveCount(0);
  state.broken = false;
  state.plans = [plan(1, {ready: 1, steps: [step(1, 0)]})];
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(ready(page).getByRole('listitem')).toHaveCount(1);
});
