import {expect, test, type Locator, type Page} from '@playwright/test';
import {hasPrivateDetails} from '../src/features/chat/privateDetails';
import examples from './fixtures/private-details.json' with {type: 'json'};
import {completeEmailSignIn, emptyAccount} from './helpers';

const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');

async function liveWorkspace(page: Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), ai_assistant: true}});
  });
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    return route.fulfill({json: []});
  });
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
}

async function ask(page: Page, text: string) {
  const composer = page.locator('#composer-input');
  await composer.click();
  await composer.fill(text);
  await page.getByRole('button', {name: 'Send'}).click();
  return page.getByRole('dialog', {name: 'Chat with Aries'});
}

const CHAT = '**/api/v1/assistant/chat';
interface Asked { messages: {by: string; text: string}[]; currency: string; today: string; can: string[] }
const answer = (text: string, card: unknown = null) => ({source: 'model', text, card, nothing_done: false});
const say = async (dialog: Locator, text: string) => {
  await dialog.getByRole('textbox', {name: 'Message'}).fill(text);
  await dialog.getByRole('button', {name: 'Send'}).click();
};
/** Signed in, with a fake Aries that keeps what it was asked. */
async function chatting(page: Page, reply: (asked: Asked) => unknown = () => answer('Start with your costs, then add your time.')) {
  await liveWorkspace(page);
  const sent: Asked[] = [];
  await page.route(CHAT, route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer ' + token);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    const asked = request.postDataJSON() as Asked;
    sent.push(asked);
    return route.fulfill({json: reply(asked)});
  });
  await signIn(page);
  return sent;
}

test('nothing is sent before a clear yes, and then only the words of the chat', async ({page}) => {
  const sent = await chatting(page);
  const dialog = await ask(page, 'What should I charge for a logo?');
  const consent = dialog.getByRole('region', {name: 'Let Aries AI answer?'});
  for (const words of ['What is sent', 'Who gets it', 'OpenRouter', 'What is never added', 'Your clients']) await expect(consent).toContainText(words);
  expect(sent).toEqual([]);
  await consent.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs, then add your time.')).toBeVisible();
  await expect(consent).toHaveCount(0);
  await expect(dialog.getByText('Written by AI. Check it before you use it.')).toHaveCount(1);
  expect(sent).toEqual([{messages: [{by: 'person', text: 'What should I charge for a logo?'}], currency: 'PHP', today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), can: ['reminders']}]);

  await say(dialog, 'And for a full brand?');
  await expect.poll(() => sent.at(-1)?.messages).toEqual([{by: 'person', text: 'What should I charge for a logo?'},
    {by: 'aries', text: 'Start with your costs, then add your time.'}, {by: 'person', text: 'And for a full brand?'}]);
  await expect(dialog.getByText('Written by AI. Check it before you use it.')).toHaveCount(1); // once in a chat

  // A plain invoice stays on this device, and a bank number stops before it is sent.
  await say(dialog, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.getByRole('region', {name: 'Invoice', exact: true})).toContainText('₱4,500.00');
  await say(dialog, 'Put account number 0012 3456 789 in my terms');
  await expect(dialog.getByRole('alert')).toContainText('Nothing was sent.');
  await say(dialog, 'Thanks, what is next?');
  await expect.poll(() => sent.length).toBe(3);
  expect(JSON.stringify(sent)).not.toContain('0012');
});

test('Not now keeps everything on this device, with a way back', async ({page}) => {
  const sent = await chatting(page);
  const dialog = await ask(page, 'What should I charge for a logo?');
  await dialog.getByRole('button', {name: 'Not now'}).click();
  await expect(dialog.getByText(/^On this device I can/)).toBeVisible();
  await say(dialog, 'And for a full brand?');
  await expect(dialog.getByText(/^On this device I can/)).toHaveCount(2);
  await expect(dialog.getByRole('button', {name: 'Allow', exact: true})).toHaveCount(0); // asked once, not on every message
  expect(sent).toEqual([]);
  await dialog.getByRole('button', {name: 'Ask Aries AI'}).click();
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs, then add your time.')).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('advice that needs AI is not answered with a page, and the way to AI stays under every such answer', async ({page}) => {
  const sent = await chatting(page);
  const dialog = await ask(page, 'How do I raise my price with an old client?');
  await dialog.getByRole('button', {name: 'Not now'}).click();
  await expect(dialog.getByText('Other questions need Aries AI.', {exact: false})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Show clients'})).toHaveCount(0);
  const toAi = dialog.getByRole('button', {name: 'Ask Aries AI'});
  await expect(toAi).toBeVisible();
  // Ready-made wording is a start, not an answer to the question.
  await say(dialog, 'Should I ask new clients for a deposit?');
  await expect(dialog.getByRole('button', {name: /^Use this/})).toHaveCount(3);
  await expect(toAi).toBeVisible();
  // What this device does in full needs no AI.
  await say(dialog, 'Show my clients');
  await expect(dialog.getByRole('button', {name: 'Show clients'})).toBeVisible();
  await expect(toAi).toHaveCount(0);
  await say(dialog, 'Design a sage green template with leaves');
  await expect(dialog.getByText('I can’t make new designs right now.', {exact: false})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Browse templates'})).toBeVisible();
  await expect(toAi).toHaveCount(0);
  await say(dialog, 'My old client pays late every time');
  await toAi.click();
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs, then add your time.')).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('the choice is remembered after a reload, and a slow answer still arrives', async ({page}) => {
  const sent = await chatting(page);
  let dialog = await ask(page, 'What should I charge for a logo?');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs')).toBeVisible();
  await page.reload();
  await page.route(CHAT, async route => { await new Promise(done => setTimeout(done, 9000)); await route.fulfill({json: answer('Worth the wait.')}); });
  dialog = await ask(page, 'And for a full brand?');
  await expect(dialog.getByText('Worth the wait.')).toBeVisible({timeout: 15_000});
  await expect(dialog.getByRole('button', {name: 'Allow', exact: true})).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test('AI answers can be turned off in the chat menu and in Settings', async ({page}) => {
  const sent = await chatting(page);
  const dialog = await ask(page, 'What should I charge for a logo?');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs')).toBeVisible();
  await dialog.getByRole('button', {name: 'Menu'}).click();
  const choice = dialog.getByRole('menuitemcheckbox', {name: 'AI answers'});
  await expect(choice).toBeChecked();
  await choice.click();
  await expect(choice).not.toBeChecked();
  await page.keyboard.press('Escape');
  await say(dialog, 'And for a full brand?');
  await expect(dialog.getByRole('region', {name: 'Let Aries AI answer?'})).toBeVisible();
  expect(sent).toHaveLength(1);
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect.poll(() => sent.length).toBe(2);
  await page.keyboard.press('Escape');
  await page.goto('/#settings/ai');
  const setting = page.getByRole('switch', {name: /AI/}).first();
  await expect(setting).toBeChecked();
  await setting.click();
  await page.goto('/#home');
  await ask(page, 'One more question about prices');
  await expect(dialog.getByRole('button', {name: 'Allow', exact: true})).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('an answer in progress can be stopped, and its late reply is dropped', async ({page}) => {
  await liveWorkspace(page);
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(CHAT, async route => { await held; await route.fulfill({json: answer('Too late.')}).catch(() => undefined); }, {times: 1});
  await signIn(page);
  const dialog = await ask(page, 'What should I charge for a logo?');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByRole('status').filter({hasText: 'Thinking'})).toBeVisible();
  await dialog.getByRole('textbox', {name: 'Message'}).fill('My next question');
  await dialog.getByRole('button', {name: 'Stop'}).click();
  await expect(dialog.getByText('Stopped.')).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Send'})).toBeEnabled();
  await expect(dialog.getByRole('textbox', {name: 'Message'})).toHaveValue('My next question');
  release();
  await page.route(CHAT, route => route.fulfill({json: answer('Here you go.')}));
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(dialog.getByText('Here you go.')).toBeVisible();
  await expect(dialog.getByText('Too late.')).toHaveCount(0);
});

for (const [status, label] of [[401, 'Sign in again'], [429, 'has reached its limit'], [503, 'unavailable right now'], [200, 'unavailable right now']] as const) {
  test('help from this device takes over after a wrong answer or status ' + status, async ({page}) => {
    await liveWorkspace(page);
    await page.route(CHAT, route => route.fulfill({status, json: {source: 'model', proposal: {kind: 'navigate', target: 'clients'}}}));
    await signIn(page);
    const dialog = await ask(page, 'Can you write refund terms for my shop?');
    await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
    await expect(dialog).toContainText(label);
    await expect(dialog).toContainText('This comes from your device.');
    await expect(dialog.getByRole('button', {name: /^Use this/})).toHaveCount(3);
    await expect(dialog.getByRole('button', {name: 'Show clients'})).toHaveCount(0);
    await say(dialog, 'What should I charge for a logo?');
    await expect(dialog.getByRole('alert')).toContainText(label);
    await expect(dialog.getByRole('button', {name: 'Try again'})).toBeVisible();
  });
}

test('every kind of suggestion has one button, and a claim that something was done is corrected', async ({page}) => {
  const cards = [
    {kind: 'draft', client: 'Horizon Studio', description: 'Logo design', quantity: '3', unit: 'hr', unit_price: '1500'},
    {kind: 'terms', options: [{title: 'Deposit first', text: 'We start after a 50% deposit.'}, {title: 'Friendly', text: 'Please pay within 14 days.'}]},
    {kind: 'reminders', steps: [{when: 'before', days: 1}, {when: 'on', days: 0}, {when: 'after', days: 5}]},
    {kind: 'page', page: 'clients'},
    {kind: 'send_email', to: 'someone'},
  ];
  let at = 0;
  await chatting(page, () => ({...answer('Here is an idea.', cards[at]), nothing_done: at++ === 4}));
  const dialog = await ask(page, 'Help me with the first thing');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByRole('button', {name: 'Use this'})).toBeVisible();
  await say(dialog, 'Help me with the next thing');
  await expect(dialog.getByRole('button', {name: /^Use this: /})).toHaveCount(2);
  await say(dialog, 'Help me with the third thing');
  await expect(dialog.getByRole('region', {name: 'Reminder plan'}).getByRole('listitem').first()).toHaveText('1 day before the due date');
  await expect(dialog.getByText('Nothing is scheduled from this chat.')).toBeVisible();
  await say(dialog, 'Help me with the fourth thing');
  await expect(dialog.getByRole('button', {name: 'Show clients'})).toBeVisible();
  await say(dialog, 'Help me with the last thing');
  await expect(dialog.getByText('Aries can’t send, issue, pay or delete anything. Nothing was changed.')).toBeVisible(); // an unknown card is left out
  await expect(dialog.locator('.button.primary')).toHaveCount(0); // only the newest card has the main button
  await dialog.getByRole('button', {name: 'Open Automation'}).click();
  await expect(page).toHaveURL(/#automation$/);
});

test('an invoice written by AI keeps the currency the person named', async ({page}) => {
  await chatting(page, () => answer('Here is an idea.', {kind: 'draft', client: 'Dirk', description: 'Logo design', quantity: '3', unit: 'hr', unit_price: '1500'}));
  const dialog = await ask(page, 'Could a logo for Dirk cost €1,500 an hour?');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  const card = dialog.getByRole('region', {name: 'Invoice', exact: true});
  await expect(card.last()).toContainText('€4,500.00');
  await say(dialog, 'And with dollars, so $1,500?');
  await expect(card.last()).toContainText('Which currency? I kept your usual one.');
});

test('an answer written by AI can be reported, with the answer itself', async ({page}) => {
  await chatting(page);
  const reports: unknown[] = [];
  let works = false;
  await page.route('**/api/v1/assistant/report', route => {
    reports.push(route.request().postDataJSON());
    return works ? route.fulfill({json: {saved: true}}) : route.fulfill({status: 503, json: {detail: 'down'}});
  });
  const dialog = await ask(page, 'What should I charge for a logo?');
  await dialog.getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(dialog.getByText('Start with your costs')).toBeVisible();
  const more = dialog.getByRole('button', {name: 'More for this answer'});
  await more.press('Enter');
  await dialog.getByRole('menuitem', {name: 'Report this'}).press('Enter');

  const report = page.getByRole('dialog', {name: 'Report this answer'});
  await expect(report.getByText('We send this answer with your report. We delete both after 180 days.')).toBeVisible();
  await expect(report.getByRole('button', {name: 'Send report'})).toBeDisabled(); // a reason comes first
  await report.getByRole('radio', {name: 'Wrong or misleading'}).check();
  await report.getByRole('textbox', {name: 'Anything to add? (optional)'}).fill(' Too low for a logo ');
  await report.getByRole('button', {name: 'Send report'}).click();
  await expect(report.getByRole('alert')).toContainText('Your report wasn’t sent. Try again. You can also write to support@nasrinai.com.');
  works = true;
  await report.getByRole('button', {name: 'Send report'}).click();
  const thanks = page.getByRole('dialog', {name: 'Report sent'});
  await expect(thanks.getByRole('status')).toHaveText('Thank you. We read every report.');
  await expect(thanks.getByRole('button', {name: 'Done'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(thanks).toHaveCount(0);
  await expect(more).toBeFocused();
  const sent = {feature: 'chat', reason: 'wrong', note: 'Too low for a logo', answer: 'Start with your costs, then add your time.'};
  expect(reports).toEqual([sent, sent]);

  // What this device wrote is no AI answer.
  await say(dialog, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.getByRole('region', {name: 'Invoice', exact: true})).toBeVisible();
  await expect(more).toHaveCount(1);
});

test('signed out, nothing is sent to the AI service', async ({page}) => {
  await liveWorkspace(page);
  let called = false;
  await page.route('**/api/v1/assistant/**', route => { called = true; return route.abort(); });
  await page.goto('/');
  const dialog = await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.getByRole('region', {name: 'Invoice', exact: true})).toContainText('Horizon Studio');
  await say(dialog, 'What should I charge for a logo?');
  await expect(dialog.getByText(/^On this device I can/)).toBeVisible();
  expect(called).toBe(false);
});

test('the app and the service agree on what counts as a private detail', () => {
  expect(examples.private.filter(text => !hasPrivateDetails(text))).toEqual([]);
  expect(examples.fine.filter(text => hasPrivateDetails(text))).toEqual([]);
});
