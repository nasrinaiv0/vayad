import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn, emptyAccount, noHorizontalOverflow, slides} from './helpers';

const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
// Locally drawn stand-in for provider artwork, passed through the service's own preparation step.
const image = 'data:image/webp;base64,' + readFileSync(fileURLToPath(new URL('./fixtures/invoice-background.webp', import.meta.url))).toString('base64');
const PROFILE = {use: 'business', name: 'Altavera Studio', category: 'wellness', email: 'private@altavera.example', phone: '+63 917 555 1234',
  bankName: 'Private Bank', brandColours: ['#123524'], logo: ''};

interface Options { premium?: boolean; backgrounds?: boolean; source?: 'openrouter' | 'built_in'; hold?: Promise<void> }
async function studio(page: Page, {premium = true, backgrounds = true, source = 'openrouter', hold}: Options = {}) {
  const sent = {briefs: [] as Record<string, unknown>[], backgrounds: [] as Record<string, unknown>[], profile: undefined as {profile: Record<string, unknown>} | undefined};
  const collection: {designs: {name: string}[]} = await (await page.request.get('/api/v1/designs/collection')).json();
  const designs = ['Emerald', 'Imperial', 'Terracotta'].map(name => collection.designs.find(d => d.name.includes(name)) ?? collection.designs[0]!);
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), premium_designs: premium, ai_designs_configured: true, ai_backgrounds_configured: backgrounds}});
  });
  await page.route('**/api/v1/designs/generate', async route => {
    sent.briefs.push(route.request().postDataJSON() as Record<string, unknown>);
    await hold;
    await route.fulfill({json: {source, designs, note: source === 'built_in' ? 'The AI service has reached its limit; showing the Vayad premium collection' : 'Made from your description'}});
  });
  await page.route('**/api/v1/designs/background', route => {
    sent.backgrounds.push(route.request().postDataJSON() as Record<string, unknown>);
    return route.fulfill({json: {image}});
  });
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (path === '/rest/v1/business_profiles') {
      if (request.method() === 'GET') return route.fulfill({json: [{profile: PROFILE}]});
      sent.profile = request.postDataJSON() as typeof sent.profile;
      return route.fulfill({status: 201, json: []});
    }
    return route.fulfill({json: path.startsWith('/rest/') ? [] : {}});
  });
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page, {onboarding: false});
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/#templates');
  return sent;
}

const aries = (page: Page) => page.getByRole('dialog', {name: 'Chat with Aries'});
const field = (page: Page) => aries(page).getByRole('textbox', {name: 'Message'});
const options = (page: Page) => aries(page).getByRole('group', {name: 'Designs', exact: true}).last().getByRole('button');
async function say(page: Page, text: string) {
  await field(page).fill(text);
  await aries(page).getByRole('button', {name: 'Send'}).click();
}
const question = (page: Page) => aries(page).getByRole('region', {name: 'Let AI make the design?'});
const allow = (page: Page) => question(page).getByRole('button', {name: 'Allow', exact: true}).click();
async function create(page: Page, look: string) {
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await say(page, look);
  await allow(page);
  await expect(options(page)).toHaveCount(3);
}

test('Design opens a chat where a described template and its background become the invoice design', async ({page}) => {
  const sent = await studio(page);
  await create(page, 'Sage green leaves with fine gold lines');
  expect(sent.briefs).toEqual([{use: 'business', category: 'wellness', style: 'classic', palette_hint: ['#123524'], count: 3,
    description: 'Sage green leaves with fine gold lines', use_ai: true}]);
  expect(sent.backgrounds).toEqual([]); // each picture is a paid request, so it waits for its own button

  await aries(page).getByRole('button', {name: 'Add a background'}).click();
  const picture = aries(page).locator('.pi-background');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((img: HTMLImageElement) => [img.src.startsWith('blob:'), img.naturalWidth, img.naturalHeight])).toEqual([true, 1000, 1414]);
  expect(Object.keys(sent.backgrounds[0] ?? {}).sort()).toEqual(['category', 'description', 'palette']);
  // Saved business details appear on the page and never in a request.
  expect(JSON.stringify([sent.briefs, sent.backgrounds])).not.toMatch(/Altavera|altavera|555|Private Bank/);

  // A background belongs to one template.
  await slides(page, aries(page).getByRole('group', {name: 'Designs', exact: true}), options(page).nth(1));
  await expect(picture).toHaveCount(0);
  await options(page).nth(0).click();
  await expect(picture).toBeVisible();

  await aries(page).getByRole('button', {name: 'Use for my invoices'}).click();
  await expect(aries(page).getByText(/is now your invoice design/)).toBeVisible();
  expect(sent.profile?.profile.background).toBe(image);
  expect(sent.profile?.profile.name).toBe('Altavera Studio');
  await page.keyboard.press('Escape');
  await expect(aries(page)).toBeHidden();
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#invoices/new');
  await expect(page.getByRole('complementary', {name: 'Live preview'}).locator('.pi-background')).toBeVisible();

  // Choosing a collection design afterwards drops the picture made for the old one.
  await page.goto('/#templates');
  const caption = page.locator('.carousel-caption p');
  await expect(caption).toContainText('In use');
  await page.locator('.carousel-track').press('End');
  await expect(page.getByText(/^Replaces your own design/)).toBeVisible();
  await page.getByRole('button', {name: 'Use this'}).click();
  await expect.poll(() => sent.profile?.profile.background).toBe('');
  // The replaced design stays first in the row for this visit, and comes back with its picture.
  await expect(caption).toContainText('In use');
  await page.locator('.carousel-track').press('Home');
  await expect(caption).toContainText('1 of');
  await page.getByRole('button', {name: 'Use this'}).click();
  await expect.poll(() => sent.profile?.profile.background === image).toBe(true);
});

test('a follow-up changes the look, and a finished design is kept in history', async ({page}) => {
  const sent = await studio(page);
  await create(page, 'Sage green leaves');
  await say(page, 'Make it darker');
  await expect(aries(page).getByRole('group', {name: 'Designs', exact: true})).toHaveCount(2);
  expect(sent.briefs.map(brief => brief.description)).toEqual(['Sage green leaves', 'Sage green leaves. Make it darker']);
  await page.reload();
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await expect(aries(page).getByRole('heading', {name: 'Describe your invoice'})).toBeVisible();
  await aries(page).getByRole('region', {name: 'Chat history'}).getByRole('button', {name: /^Sage green leaves/}).click();
  await expect(options(page)).toHaveCount(3);
});

test('private details are stopped before anything is sent', async ({page}) => {
  const sent = await studio(page);
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  for (const [i, text] of ['Invoice for ana@example.test', 'Like https://example.test', 'Call 0917 123 4567'].entries()) {
    await say(page, text);
    await expect(aries(page).getByText(/^Describe the look only\./)).toHaveCount(i + 1);
    await expect(aries(page).getByRole('alert')).toHaveCount(1); // only the newest is read out
  }
  expect(sent.briefs).toEqual([]);
  // A real invoice typed in a design chat is drafted on this device.
  await say(page, 'Create an invoice for Rivermere 3 hours x 500');
  await expect(aries(page).locator('.answer-card')).toContainText('Rivermere');
  expect(sent.briefs).toEqual([]);
  await aries(page).getByRole('button', {name: 'New chat'}).click();
  await aries(page).getByRole('button', {name: 'Art deco'}).click();
  await allow(page);
  await expect(options(page)).toHaveCount(3);
  expect(sent.briefs).toHaveLength(1);
});

test('the message bar never continues a design chat', async ({page}) => {
  const sent = await studio(page);
  await create(page, 'Sage green leaves');
  await page.keyboard.press('Escape');
  await expect(aries(page)).toBeHidden();
  await page.locator('#composer-input').fill('Ana Reyes owes me money');
  await page.getByRole('button', {name: 'Send'}).click();
  await expect(aries(page).getByText(/^On this device I can/)).toBeVisible();
  expect(sent.briefs).toHaveLength(1);
});

test('a design and its background made by AI can be reported', async ({page}) => {
  await studio(page);
  const reports: Record<string, unknown>[] = [];
  await page.route('**/api/v1/assistant/report', route => { reports.push(route.request().postDataJSON() as Record<string, unknown>); return route.fulfill({json: {saved: true}}); });
  await create(page, 'Quiet green invoice');
  const report = async (item: string, title: string) => {
    await aries(page).getByRole('button', {name: 'More for this design'}).click();
    await aries(page).getByRole('menuitem', {name: item}).click();
    const dialog = page.getByRole('dialog', {name: title});
    await dialog.getByRole('radio', {name: 'Rude or hateful'}).check();
    await dialog.getByRole('button', {name: 'Send report'}).click();
    await page.getByRole('dialog', {name: 'Report sent'}).getByRole('button', {name: 'Done'}).click();
  };
  await report('Report this design', 'Report this design');
  await aries(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(aries(page).getByText('This background was made with AI.')).toBeVisible();
  await report('Report this background', 'Report this background');
  expect(reports.map(({feature, reason}) => [feature, reason])).toEqual([['design', 'offensive'], ['background', 'offensive']]);
  for (const {answer} of reports) expect(answer).toMatch(/^\S.*\nAsked for: Quiet green invoice\nLayout: \w+\nColors: #/);
  expect(JSON.stringify(reports)).not.toMatch(/Altavera|altavera|555|Private Bank|base64/);
});

test('a failed background leaves the template usable, and the provider limit is explained', async ({page}) => {
  await studio(page, {source: 'built_in'});
  await create(page, 'Soft blue watercolor');
  await expect(aries(page).getByText(/The AI service has reached its limit/)).toBeVisible();
  await page.route('**/api/v1/designs/background', route => route.fulfill({status: 429, json: {detail: 'The AI service has reached its limit. Try again later.'}}));
  await aries(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(aries(page).getByRole('alert')).toContainText('has reached its limit');
  await expect(aries(page).getByRole('button', {name: 'Use for my invoices'})).toBeEnabled();
});

test('a request that is not about an invoice is declined, and the monthly count is shown', async ({page}) => {
  const sent = await studio(page);
  const refused = {status: 422, json: {detail: 'Vayad only designs invoices. Describe the look you want for your invoice, such as its colors, pattern or style.'}};
  await page.route('**/api/v1/designs/generate', route => route.fulfill(refused), {times: 1});
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await say(page, 'A cat riding a skateboard');
  await allow(page);
  await expect(aries(page).getByRole('alert')).toContainText('Vayad only designs invoices.');
  await say(page, 'Sage leaves with gold lines');
  await expect(aries(page).getByText('You can make 10 AI backgrounds a month.')).toBeVisible();
  // The declined description is not carried into the next one.
  expect(sent.briefs.map(brief => brief.description)).toEqual(['Sage leaves with gold lines']);
  await page.route('**/api/v1/designs/background', route => route.fulfill({json: {image, remaining: 9}}), {times: 1});
  await aries(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(aries(page).getByText('9 of 10 AI backgrounds left this month.')).toBeVisible();
  const used = 'You have used all 10 AI backgrounds for this month. You get more on the 1st.';
  await page.route('**/api/v1/designs/background', route => route.fulfill({status: 429, json: {detail: used}}));
  await aries(page).getByRole('button', {name: 'Try another background'}).click();
  await expect(aries(page).getByText(used)).toBeVisible();
});

test('a free account can preview designs, and Premium applies them', async ({page}) => {
  const sent = await studio(page, {premium: false});
  await create(page, 'Clean geometric grid');
  await expect(aries(page).getByRole('button', {name: 'Add a background'})).toHaveCount(0);
  await aries(page).getByRole('button', {name: 'Unlock with Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
  expect(sent.backgrounds).toEqual([]);
});

test('a design request in a normal chat waits for a yes, and Aries still drafts invoices', async ({page}) => {
  const sent = await studio(page);
  const ask = async (text: string) => {
    await page.locator('#composer-input').fill(text);
    await page.getByRole('button', {name: 'Send'}).click();
  };
  await ask('Create a logo design invoice for Rivermere 3 hours x 500');
  await expect(aries(page)).toContainText('Here is your invoice. Check it before you use it.');
  await page.keyboard.press('Escape');
  await expect(aries(page)).toBeHidden();
  await ask('Design a botanical template in sage green');
  await expect(aries(page).getByRole('button', {name: 'See designs'})).toBeVisible();
  expect(sent.briefs).toEqual([]);
  await aries(page).getByRole('button', {name: 'See designs'}).click();
  await expect(question(page)).toBeVisible();
  expect(sent.briefs).toEqual([]);
  await allow(page);
  await expect(options(page)).toHaveCount(3);
  expect(sent.briefs.map(brief => brief.description)).toEqual(['botanical template in sage green']);
});

test('no look leaves the device before a clear yes, and the switch in Settings takes it back', async ({page}) => {
  const sent = await studio(page);
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await say(page, 'Sage green leaves');
  for (const words of ['What is sent', 'main colors of your logo', 'Who gets it', 'OpenRouter', 'What is never added', 'Your name']) await expect(question(page)).toContainText(words);
  await question(page).getByRole('button', {name: 'Not now'}).click();
  await expect(question(page)).toHaveCount(0);
  await expect(aries(page).getByText('Nothing was sent. You can look at the ready-made designs instead.')).toBeVisible();
  expect(sent.briefs).toEqual([]);

  // Another description asks again. After a yes it is asked no more, not for a background either.
  await say(page, 'Sage green leaves with gold');
  await allow(page);
  await expect(options(page)).toHaveCount(3);
  await aries(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(aries(page).getByText('This background was made with AI.')).toBeVisible();
  await expect(question(page)).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(aries(page)).toBeHidden();
  await page.goto('/#settings/ai');
  const designs = page.getByRole('switch', {name: 'AI designs'});
  await expect(designs).toBeChecked();
  await expect(page.getByRole('switch', {name: 'AI answers'})).not.toBeChecked();
  await designs.click();
  await expect(designs).not.toBeChecked();

  await page.goto('/#templates');
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await say(page, 'Navy lines');
  await expect(question(page)).toBeVisible();
  // So does a background in an earlier chat. Its button can stand far above the question.
  await page.setViewportSize({width: 390, height: 700});
  await aries(page).getByRole('button', {name: 'Chat history'}).click();
  await aries(page).getByRole('button', {name: /^Sage green leaves/}).first().click();
  await expect(question(page)).toHaveCount(0);
  await aries(page).getByRole('button', {name: 'Try another background'}).click();
  await expect(question(page)).toBeFocused();
  await expect(question(page).getByRole('button', {name: 'Allow', exact: true})).toBeInViewport({ratio: 1});
  await question(page).getByRole('button', {name: 'Not now'}).click();
  await expect(aries(page).locator('.chat-log')).toBeFocused();
  expect([sent.briefs.length, sent.backgrounds.length]).toEqual([1, 1]);
});

for (const [width, height] of [[320, 568], [390, 844], [834, 1112], [1440, 900]] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the design chat fits and is accessible at ${width} ${colorScheme}`, async ({page}, info) => {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
      await page.setViewportSize({width, height});
      let release = () => {};
      await studio(page, {hold: new Promise(resolve => { release = resolve; })});
      await page.getByRole('button', {name: 'Design', exact: true}).click();
      await expect(field(page)).toBeVisible();
      await page.screenshot({path: info.outputPath('describe.png')});
      await say(page, 'Sage green leaves with fine gold lines');
      await expect(question(page).getByRole('button', {name: 'Not now'})).toBeInViewport();
      await page.screenshot({path: info.outputPath('question.png')});
      expect((await new AxeBuilder({page}).include('.chat-sheet').analyze()).violations).toEqual([]);
      await allow(page);
      await expect(aries(page).getByText('Creating designs…')).toBeVisible();
      await expect(aries(page).getByRole('button', {name: 'Stop'})).toBeEnabled(); // Send comes back when the designs are ready
      release();
      await aries(page).getByRole('button', {name: 'Add a background'}).click();
      await expect(aries(page).locator('.pi-background')).toBeVisible();
      expect(await noHorizontalOverflow(page)).toBe(true);
      expect(await aries(page).locator('.chat-log').evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
      for (const button of await aries(page).getByRole('button').all()) expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
      expect((await new AxeBuilder({page}).include('.chat-sheet').exclude('.pi').analyze()).violations).toEqual([]);
      await page.screenshot({path: info.outputPath('result.png')});
    });
  }
}
