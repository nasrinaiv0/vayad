import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';

type Choice = components['schemas']['ReminderChoice'];
const TOKEN = 'r'.repeat(43);
const ASKED: Choice = {way: 'telegram', business: 'NasrinAI Software Development', sender: 'NasrinAI reminders', address: '@example_bot', number: '', state: 'asked', open: true, link: null, code: null};

/** The client's page with a stand-in for the service. Nothing else may be asked, and no account is sent along. */
async function visit(page: Page, first: Partial<Choice> = {}) {
  const state = {now: {...ASKED, ...first}, after: {} as Partial<Choice>, asked: [] as Array<{path: string; body: Record<string, unknown>}>, fail: 0, others: [] as string[]};
  page.on('request', request => { if (/\/(api|auth|rest)\//.test(request.url()) && !request.url().includes('/api/v1/reminders/')) state.others.push(request.url()); });
  await page.route('**/api/v1/reminders/*', route => {
    const path = new URL(route.request().url()).pathname.split('/').at(-1)!;
    expect(route.request().headers().authorization).toBeUndefined();
    state.asked.push({path, body: route.request().postDataJSON() as Record<string, unknown>});
    if (state.fail) return route.fulfill({status: state.fail, json: {detail: 'The service says why.'}});
    if (path === 'stop') state.now = {...state.now, state: 'stopped', link: null, code: null};
    if (path === 'agree') state.now = {...state.now, state: state.now.number ? 'agreed' : 'waiting'};
    return route.fulfill({json: path === 'agree' ? {...state.now, ...state.after} : state.now});
  });
  await page.goto('/#reminders/' + TOKEN);
  return state;
}
/** Colours are checked once the page stands still, not while it fades in. */
const clean = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every(({playState, timeline, effect}) => playState !== 'running' || timeline !== document.timeline ||
    effect?.getComputedTiming().iterations === Infinity));
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
};

test('a client says yes, opens the chat and can always stop', async ({page}) => {
  const state = await visit(page);
  await expect(page.getByRole('heading', {level: 1, name: 'Get invoice reminders by Telegram?'})).toBeVisible();
  for (const said of ['NasrinAI Software Development would like to remind you', 'At most 3 messages in 7 days', 'Between 9:00 and 20:00', 'Reply STOP']) await expect(page.getByRole('main')).toContainText(said);
  expect(state.asked.map(({path}) => path)).not.toContain('agree');
  await clean(page);

  state.after = {link: 'https://t.me/example_bot?start=abc'};
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'One more step'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Open Telegram'})).toHaveAttribute('href', 'https://t.me/example_bot?start=abc');
  expect(state.asked.at(-1)).toEqual({path: 'agree', body: {token: TOKEN, time_zone: expect.any(String)}});
  await clean(page);
  await page.getByRole('button', {name: 'I’ve done this'}).click();
  await expect(page.getByText('Telegram hasn’t told us that you pressed Start yet.')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Open Telegram'})).toBeVisible();

  state.now = {...state.now, state: 'agreed'};
  await page.getByRole('button', {name: 'I’ve done this'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'You’re all set'})).toBeVisible();
  await page.getByRole('button', {name: 'Stop these reminders'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'These reminders are off'})).toBeVisible();
  await expect(page.getByRole('main')).toContainText('in any app or by email');
  await clean(page);
  await page.getByRole('button', {name: 'Start them again'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'One more step'})).toBeVisible();
  expect(state.others).toEqual([]);
});

test('LINE shows a code to send, and coming back finishes it', async ({page, context, browserName}) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = await visit(page, {way: 'line'});
  state.after = {link: 'https://line.me/R/ti/p/%40123abcde', code: 'ABCD2345'};
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByLabel('Your code')).toHaveText('ABCD2345');
  if (browserName === 'chromium') {
    await page.getByRole('button', {name: 'Copy'}).click();
    await expect(page.getByRole('button', {name: 'Copied'})).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('ABCD2345');
  }
  state.now = {...state.now, state: 'agreed'};
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('heading', {level: 1, name: 'You’re all set'})).toBeVisible();
});

test('a phone number shows only its ends and needs one tap', async ({page}) => {
  await visit(page, {way: 'sms', number: '+63 ••• 001'});
  await expect(page.getByRole('main')).toContainText('+63 ••• 001');
  await expect(page.getByRole('main')).toContainText('Say yes only if this is your number.');
  await expect(page.getByRole('main')).toContainText('On this page, at any time');
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'You’re all set'})).toBeVisible();
});

test('no is an answer, and stopping works while nothing can be sent', async ({page}) => {
  const state = await visit(page);
  await page.getByRole('button', {name: 'No, thanks'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'These reminders are off'})).toBeVisible();
  state.now = {...ASKED, state: 'agreed', open: false, sender: '', address: ''};
  await page.reload();
  await page.getByRole('button', {name: 'Stop these reminders'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'These reminders are off'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Start them again'})).toHaveCount(0);
  state.now = {...ASKED, open: false};
  await page.reload();
  await expect(page.getByRole('heading', {level: 1, name: 'This isn’t possible right now'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Stop these reminders'})).toBeVisible();
});

test('a wrong link, a refusal and a lost connection are explained', async ({page}) => {
  const state = await visit(page);
  await expect(page.getByRole('button', {name: 'Yes, remind me here'})).toBeVisible();
  state.fail = 409;
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByRole('alert')).toHaveText('The service says why.');
  await expect(page.getByRole('button', {name: 'Yes, remind me here'})).toBeEnabled();
  state.fail = 404;
  await page.reload();
  await expect(page.getByRole('heading', {level: 1, name: 'This link is no longer open'})).toBeVisible();
  state.fail = 503;
  await page.reload();
  await expect(page.getByRole('heading', {level: 1, name: 'This page didn’t load'})).toBeVisible();
  state.fail = 0;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByRole('button', {name: 'Yes, remind me here'})).toBeVisible();
  // A link from anywhere else is never followed.
  state.after = {link: 'https://example.test/steal'};
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('a[href*="example.test"]')).toHaveCount(0);
});

test('the page fits a small phone and large text', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  const state = await visit(page, {way: 'line', business: 'NasrinAI Software Development and Consulting International'});
  await expect(page.getByRole('button', {name: 'Yes, remind me here'})).toBeVisible();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await wide()).toBe(0);
  state.after = {link: 'https://line.me/R/ti/p/%40123abcde', code: 'ABCD2345'};
  await page.getByRole('button', {name: 'Yes, remind me here'}).click();
  await expect(page.getByLabel('Your code')).toBeVisible();
  expect(await wide()).toBe(0);
});
