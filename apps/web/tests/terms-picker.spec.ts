import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';
import {prepare} from './sessionFixture';

// Ready-made wording is for everyone. Aries writes more of it for Premium, from choices only and after a clear yes.
test.use({baseURL: 'http://127.0.0.1:4174'});
const picker = (page: Page) => page.getByRole('dialog', {name: /^(?:Terms & policies|Write mine with Aries)$/});
const OPTIONS = [{title: 'Deposit first', text: 'We start after a 50% deposit. The other 50% is due when we deliver.'},
  {title: 'Warm and short', text: 'Half before we start, half when you are happy with the work.'}];

async function open(page: Page, paid = true) {
  const session = await prepare(page, paid);
  const sent: unknown[] = [];
  await page.context().route('**/api/v1/assistant/terms', route => { sent.push(route.request().postDataJSON()); return route.fulfill({json: {source: 'model', options: OPTIONS}}); });
  await page.context().route('**/api/v1/assistant/report', route => route.fulfill({json: {saved: true}}));
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#home');
  return {sent};
}
/** The chat is the shortest way to the picker that belongs to this feature. */
async function fromChat(page: Page) {
  await page.locator('#composer-input').fill('Write an invoice');
  await page.getByRole('form', {name: 'Assistant'}).getByRole('button', {name: 'Send'}).click();
  const chat = page.getByRole('dialog', {name: 'Chat with Aries'});
  await chat.getByRole('button', {name: 'Menu'}).click();
  await chat.getByRole('menuitem', {name: 'Terms and policies'}).click();
  await expect(picker(page)).toBeVisible();
}

test('ready-made wording goes on the open invoice and can be added below what is there', async ({page}) => {
  const {sent} = await open(page);
  await fromChat(page);
  await expect(picker(page).getByRole('listitem')).toHaveCount(7);
  await picker(page).getByRole('button', {name: 'Use this: Deposit first'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  await expect(page.getByRole('dialog', {name: 'Chat with Aries'})).toBeHidden();
  await fromChat(page);
  await expect(picker(page).getByRole('button', {name: 'In use: Deposit first'})).toBeVisible();
  await picker(page).getByRole('button', {name: 'Add below mine: Late payment'}).click();
  await fromChat(page);
  await expect(picker(page).getByRole('button', {name: /^Add below mine/})).toHaveCount(5);
  expect(sent).toEqual([]);
});

test('Aries writes terms from three choices, only after Allow', async ({page}) => {
  const {sent} = await open(page);
  await fromChat(page);
  await picker(page).getByRole('button', {name: /^Write mine with Aries/}).click();
  await expect(picker(page).getByRole('region', {name: 'Write mine with Aries'})).toBeFocused();
  await picker(page).getByRole('radio', {name: '25%'}).click();
  await picker(page).getByRole('button', {name: 'Refunds'}).click();
  await picker(page).getByRole('radio', {name: 'Formal'}).click();
  await picker(page).getByRole('button', {name: 'Write my terms'}).click();
  await expect(picker(page).getByText('Who gets it')).toBeVisible();
  expect(sent).toEqual([]);
  await picker(page).getByRole('button', {name: 'Not now'}).click();
  await expect(picker(page).getByRole('radio', {name: 'Formal'})).toBeChecked(); // the choices are still there
  await picker(page).getByRole('button', {name: 'Write my terms'}).click();
  await picker(page).getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(picker(page).getByRole('listitem')).toHaveCount(2);
  await expect(picker(page).getByText('Written by AI. Check it before you use it.')).toBeVisible();
  expect(sent).toEqual([{business: 'other', country: 'PH', deposit: 'quarter', subjects: ['late_payment', 'changes', 'refunds'], tone: 'formal'}]);
  await picker(page).getByRole('button', {name: 'Report this wording'}).click();
  const report = page.getByRole('dialog', {name: 'Report this wording'});
  await report.getByRole('radio', {name: 'Harmful or unsafe'}).check();
  const request = page.waitForRequest('**/api/v1/assistant/report');
  await report.getByRole('button', {name: 'Send report'}).click();
  expect((await request).postDataJSON()).toEqual({feature: 'terms', reason: 'unsafe', note: '', answer: OPTIONS.map(({title, text}) => title + '\n' + text).join('\n\n')});
  await page.getByRole('dialog', {name: 'Report sent'}).getByRole('button', {name: 'Done'}).click();
  await picker(page).getByRole('button', {name: 'Back'}).click();
  await picker(page).getByRole('button', {name: 'Write my terms'}).click(); // allowed once is allowed
  await picker(page).getByRole('button', {name: 'Use this: Warm and short'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  expect(sent).toHaveLength(2);
});

test('a failed request keeps the choices, and Back leaves one step at a time', async ({page}) => {
  await open(page);
  await page.context().route('**/api/v1/assistant/terms', route => route.fulfill({status: 429, json: {detail: 'busy'}}));
  await fromChat(page);
  await picker(page).getByRole('button', {name: /^Write mine with Aries/}).click();
  await picker(page).getByRole('radio', {name: 'Nothing'}).click();
  for (const name of ['Late payment', 'Changes']) await picker(page).getByRole('button', {name, exact: true}).click();
  await expect(picker(page).getByRole('button', {name: 'Write my terms'})).toBeDisabled();
  await picker(page).getByRole('button', {name: 'Delivery'}).click();
  await picker(page).getByRole('button', {name: 'Write my terms'}).click();
  await picker(page).getByRole('button', {name: 'Allow', exact: true}).click();
  await expect(picker(page).getByRole('alert')).toContainText('has reached its limit');
  await expect(picker(page).getByRole('button', {name: 'Delivery'})).toHaveAttribute('aria-pressed', 'true');
  await picker(page).getByRole('button', {name: 'Back'}).click();
  await expect(picker(page).getByRole('listitem')).toHaveCount(7);
});

test('a free account sees what Premium adds and keeps the ready-made wording', async ({page}) => {
  const session = await prepare(page, false);
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, ai_assistant: true, ai_designs_configured: true}});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#templates');
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  const chat = page.getByRole('dialog', {name: 'Chat with Aries'});
  await chat.getByRole('button', {name: 'Menu'}).click();
  await expect(chat.getByRole('menuitemcheckbox')).toHaveCount(0); // AI answers belong to Premium
  await chat.getByRole('menuitem', {name: 'Terms and policies'}).click();
  await expect(picker(page).getByRole('button', {name: /^Use this/})).toHaveCount(7);
  await picker(page).getByRole('button', {name: 'Write mine with Aries Part of Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
  await expect(chat).toBeHidden();
});

for (const [width, height] of [[320, 568], [390, 844], [1440, 900]] as const) for (const colorScheme of ['light', 'dark'] as const) {
  test(`the terms sheet fits and is accessible at ${width} ${colorScheme}`, async ({page}, info) => {
    await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
    await page.setViewportSize({width, height});
    await open(page);
    await fromChat(page);
    const sound = async (name: string) => {
      await page.waitForTimeout(250);
      await page.screenshot({path: info.outputPath(name + '.png')});
      expect(await noHorizontalOverflow(page), name).toBe(true);
      expect((await new AxeBuilder({page}).include('dialog.sheet[open]').analyze()).violations, name).toEqual([]);
    };
    await sound('ready');
    await picker(page).getByRole('button', {name: /^Write mine with Aries/}).click();
    await sound('choices');
    await picker(page).getByRole('button', {name: 'Write my terms'}).click();
    await sound('consent');
    await picker(page).getByRole('button', {name: 'Allow', exact: true}).click();
    await expect(picker(page).getByRole('listitem')).toHaveCount(2);
    await sound('written');
  });
}
