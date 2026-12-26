import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';
import {noHorizontalOverflow, settled} from './helpers';
import {ANDROID, card, draftKey, estimate, openSend, outside} from './sendFixture';

/* Sending an estimate through any app. The review page opens the sheet; every case records what would leave Vayad. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, userAgent: ANDROID, hasTouch: true, isMobile: true});

const FACTS = 'EST-7: PHP 27.75, due Dec 31, 2026\n\nWallet 0900 000 0009\n\nNasrinAI Software Development';
const titles = (rows: string[]) => rows.map(row => row.split('\n')[0]);

test('the list starts with the app the client likes, and the message says exactly what goes out', async ({page}) => {
  const {sheet, app, asked} = await openSend(page, {cards: [card({phone: '+639000000001', channel: 'whatsapp'})]});
  expect(titles(await sheet.getByRole('listitem').allInnerTexts())).toEqual(['WhatsApp', 'Telegram', 'Text message', 'Viber', 'LINE', 'Email', 'Messenger', 'Instagram', 'Another app']);
  await expect(sheet.getByRole('button', {name: /^WhatsApp/})).toContainText('+63 900 000 0001');
  await expect(sheet.getByRole('button', {name: /^WhatsApp/})).toContainText('Preferred');
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);

  await sheet.getByRole('button', {name: /^WhatsApp/}).click();
  const letter = app('WhatsApp');
  await expect(letter.getByRole('group', {name: 'Added by Vayad'})).toContainText('EST-7: PHP 27.75, due Dec 31, 2026');
  await letter.getByLabel('Your message').fill('Hi Dirk, here it is.');
  expect(await outside(page)).toEqual({opened: [], copied: [], shared: []});
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await letter.getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(asked).toContainText('Opened in WhatsApp. Vayad can’t see what happens there.');
  expect((await outside(page)).opened).toEqual(['https://wa.me/639000000001?text=' + encodeURIComponent('Hi Dirk, here it is.\n\n' + FACTS)]);
  expect(await noHorizontalOverflow(page)).toBe(true);
  await asked.getByRole('button', {name: 'Yes, sent'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a missing username is asked once, read from a pasted link and kept for the client', async ({page}) => {
  const {sheet, app, asked, saved} = await openSend(page);
  await sheet.getByRole('button', {name: /^Messenger/}).click();
  const step = app('Messenger');
  await expect(step.getByLabel('Messenger username')).toBeFocused();
  await step.getByRole('button', {name: 'Continue'}).click();
  await expect(step.getByRole('alert')).toHaveText('Paste their profile link or type their username.');
  await step.getByLabel('Messenger username').fill('https://www.facebook.com/dirk.example?ref=1');
  await step.getByRole('button', {name: 'Continue'}).click();
  await expect(step.getByText('Messenger can’t take the text from Vayad. It’s copied for you, so paste it in the chat.')).toBeVisible();
  await step.getByRole('button', {name: 'Copy and open Messenger'}).click();
  await expect(asked).toBeVisible();
  const {opened, copied} = await outside(page);
  expect(opened).toEqual(['https://m.me/dirk.example']);
  expect(copied[0]).toContain(FACTS);
  expect(saved).toEqual([{method: 'PATCH', body: {messenger: 'dirk.example'}}]);
  // Back returns to the message, and "Not yet" says nothing was sent.
  await asked.getByRole('button', {name: 'Back'}).click();
  await expect(step.getByLabel('Your message')).toBeVisible();
  await step.getByRole('button', {name: 'Back'}).click();
  await expect(sheet.getByRole('button', {name: /^Messenger/})).toContainText('dirk.example');
});

test('a client who isn’t in the list yet is added with the number that was asked', async ({page}) => {
  const {sheet, app, saved} = await openSend(page, {cards: []});
  await sheet.getByRole('button', {name: /^Text message/}).click();
  const step = app('Text message');
  await expect(step.getByLabel('Country of the number')).toHaveValue('PH');
  await step.getByLabel('Phone number').fill('0900 000 0001');
  await step.getByRole('button', {name: 'Continue'}).click();
  await step.getByRole('button', {name: 'Open your messages'}).click();
  await expect(page.getByRole('dialog', {name: 'Did you send it?'})).toBeVisible();
  expect((await outside(page)).opened[0]).toMatch(/^sms:\+639000000001\?body=/);
  expect(saved).toEqual([{method: 'POST', body: expect.objectContaining({name: 'Dirk', phone: '+639000000001'})}]);
});

test('Viber gets a message that fits, and the client’s version is shown when words are cut', async ({page}) => {
  const {sheet, app} = await openSend(page);
  await sheet.getByRole('button', {name: /^Viber/}).click();
  const letter = app('Viber');
  await expect(letter.getByRole('group', {name: 'Added by Vayad'})).not.toContainText('Wallet');
  await expect(letter).toContainText('It takes 200 characters, so your payment details stay out.');
  await expect(letter.getByText('Your client reads')).toHaveCount(0);
  await letter.getByLabel('Your message').fill('Thank you for the good work together. '.repeat(8));
  await expect(letter.getByLabel('Your client reads')).toContainText('…');
  await letter.getByRole('button', {name: 'Open Viber'}).click();
  await expect(page.getByRole('dialog', {name: 'Did you send it?'})).toBeVisible();
  const [link = ''] = (await outside(page)).opened;
  expect(decodeURIComponent(link.replace('viber://forward?text=', '')).length).toBeLessThanOrEqual(200);
});

test('another app gets the PDF itself, on the tap', async ({page}) => {
  const {sheet, app, asked} = await openSend(page);
  await sheet.getByRole('button', {name: /^Another app/}).click();
  const step = app('Another app');
  await step.getByRole('button', {name: 'Choose an app'}).click();
  await expect(asked).toContainText('Vayad can’t see what happens there.');
  expect((await outside(page)).shared).toEqual(['EST-7-Dirk.pdf']);
});

test('without a share window the message can be copied', async ({page}) => {
  const {sheet, app, asked} = await openSend(page, {share: false});
  await expect(sheet.getByRole('button', {name: /^Another app/})).toHaveCount(0);
  await sheet.getByRole('button', {name: /^Copy the message/}).click();
  await app('Copy the message').getByRole('button', {name: 'Copy the message'}).click();
  await expect(asked).toContainText('The message is copied.');
  expect((await outside(page)).copied[0]).toContain(FACTS);
});

test('nothing leaves when the plan ended or another tab replaced the estimate', async ({page}) => {
  const {sheet, app, setPaid} = await openSend(page, {cards: [card({phone: '+639000000001'})]});
  await sheet.getByRole('button', {name: /^WhatsApp/}).click();
  const letter = app('WhatsApp');
  await expect(letter.getByRole('button', {name: 'Open WhatsApp'})).toBeEnabled();
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, estimate('Newer client')]);
  await letter.getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(letter).toBeHidden();
  await expect(page.getByText(/changed in another tab/)).toBeVisible();
  setPaid(false);
  expect((await outside(page)).opened).toEqual([]);
});

test('after "Yes, sent" a saved estimate can get reminders, and "Not now" is as easy', async ({page}) => {
  const started: Array<{estimate_id: string}> = [], saved: string[] = [];
  const {sheet, app, asked} = await openSend(page, {cards: [card({phone: '+639000000001', channel: 'whatsapp'})]});
  await page.context().route('**/api/v1/personal/messages?*', route => { if (route.request().method() === 'POST') started.push(route.request().postDataJSON()); return route.fulfill({json: []}); });
  await page.context().route('**/api/v1/personal/clients/design', route => route.fulfill({json: {id: card().id, name: 'Dirk', created: false}}));
  await page.context().route('**/api/v1/personal/drafts/*', async route => {
    const content = route.request().postDataJSON();
    saved.push(route.request().url().split('/').at(-1)!);
    const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json();
    return route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null}});
  });
  const review = page.getByRole('region', {name: 'Review', exact: true}), offer = page.getByRole('dialog', {name: 'Plan reminders?'});
  const send = async () => {
    await sheet.getByRole('button', {name: /^WhatsApp/}).click();
    await app('WhatsApp').getByRole('button', {name: 'Open WhatsApp'}).click();
    await asked.getByRole('button', {name: 'Yes, sent'}).click();
  };
  // Vayad reminds about saved work only, so an unsaved estimate gets no offer.
  await send();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await review.getByRole('button', {name: 'Save draft'}).click();
  await expect(review.getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
  await review.getByRole('button', {name: 'Send'}).click();
  await send();
  await offer.getByRole('button', {name: 'Not now'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await review.getByRole('button', {name: 'Send'}).click();
  await send();
  await offer.getByRole('button', {name: 'Plan reminders'}).click();
  await page.getByRole('dialog', {name: 'Plan reminders', exact: true}).getByRole('button', {name: 'Start reminders'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(/^Reminders planned\./)).toBeVisible();
  expect(started.map(({estimate_id}) => estimate_id)).toEqual(saved.slice(-1));
});
