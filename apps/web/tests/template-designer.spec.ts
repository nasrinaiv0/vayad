import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn, noHorizontalOverflow} from './helpers';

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

const designer = (page: Page) => page.getByRole('dialog', {name: 'Design your own'});
async function create(page: Page, look: string) {
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await designer(page).getByLabel('Describe the look').fill(look);
  await designer(page).getByRole('button', {name: 'Create designs'}).click();
  await expect(designer(page).getByRole('group', {name: 'Designs', exact: true}).getByRole('button')).toHaveCount(3);
}

test('a described template and its background become the invoice design', async ({page}) => {
  const sent = await studio(page);
  await create(page, 'Sage green leaves with fine gold lines');
  expect(sent.briefs).toEqual([{use: 'business', category: 'wellness', style: 'classic', palette_hint: ['#123524'], count: 3,
    description: 'Sage green leaves with fine gold lines', use_ai: true}]);
  expect(sent.backgrounds).toEqual([]); // each picture is a paid request, so it waits for its own button

  await designer(page).getByRole('button', {name: 'Add a background'}).click();
  const picture = designer(page).locator('.pi-background');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((img: HTMLImageElement) => [img.src.startsWith('blob:'), img.naturalWidth, img.naturalHeight])).toEqual([true, 1000, 1414]);
  expect(Object.keys(sent.backgrounds[0] ?? {}).sort()).toEqual(['category', 'description', 'palette']);
  // Saved business details appear on the page and never in a request.
  expect(JSON.stringify([sent.briefs, sent.backgrounds])).not.toMatch(/Altavera|altavera|555|Private Bank/);

  // A background belongs to one template.
  const options = designer(page).getByRole('group', {name: 'Designs', exact: true}).getByRole('button');
  await options.nth(1).click();
  await expect(picture).toHaveCount(0);
  await options.nth(0).click();
  await expect(picture).toBeVisible();

  await designer(page).getByRole('button', {name: 'Use for my invoices'}).click();
  await expect(designer(page)).toHaveCount(0);
  expect(sent.profile?.profile.background).toBe(image);
  expect(sent.profile?.profile.name).toBe('Altavera Studio');
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#invoices/new');
  await expect(page.getByRole('complementary', {name: 'Live preview'}).locator('.pi-background')).toBeVisible();

  // Choosing a collection design afterwards drops the picture made for the old one.
  await page.goto('/#templates');
  await page.getByRole('list', {name: 'Invoice designs'}).getByRole('button', {name: /Premium$/}).last().click();
  await page.getByRole('dialog').getByRole('button', {name: 'Use for my invoices'}).click();
  await expect.poll(() => sent.profile?.profile.background).toBe('');
});

test('private details are stopped before anything is sent', async ({page}) => {
  const sent = await studio(page);
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  for (const text of ['Invoice for ana@example.test', 'Like https://example.test', 'Call 0917 123 4567']) {
    await designer(page).getByLabel('Describe the look').fill(text);
    await expect(designer(page).getByRole('alert')).toContainText('Describe the look only.');
    await expect(designer(page).getByRole('button', {name: 'Create designs'})).toBeDisabled();
  }
  await designer(page).getByRole('button', {name: 'Art deco'}).click();
  await expect(designer(page).getByRole('button', {name: 'Create designs'})).toBeEnabled();
  expect(sent.briefs).toEqual([]);
});

test('a failed background leaves the template usable, and the provider limit is explained', async ({page}) => {
  await studio(page, {source: 'built_in'});
  await create(page, 'Soft blue watercolor');
  await expect(designer(page).getByText(/The AI service has reached its limit/)).toBeVisible();
  await page.route('**/api/v1/designs/background', route => route.fulfill({status: 429, json: {detail: 'The AI service has reached its limit. Try again later.'}}));
  await designer(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(designer(page).getByRole('alert')).toContainText('has reached its limit');
  await expect(designer(page).getByRole('button', {name: 'Use for my invoices'})).toBeEnabled();
});

test('a request that is not about an invoice is declined, and the monthly count is shown', async ({page}) => {
  await studio(page);
  const refused = {status: 422, json: {detail: 'Vayad only designs invoices. Describe the look you want for your invoice, such as its colors, pattern or style.'}};
  await page.route('**/api/v1/designs/generate', route => route.fulfill(refused), {times: 1});
  await page.getByRole('button', {name: 'Design', exact: true}).click();
  await designer(page).getByLabel('Describe the look').fill('A cat riding a skateboard');
  await designer(page).getByRole('button', {name: 'Create designs'}).click();
  await expect(designer(page).getByRole('alert')).toContainText('Vayad only designs invoices.');
  await designer(page).getByLabel('Describe the look').fill('Sage leaves with gold lines');
  await designer(page).getByRole('button', {name: 'Create designs'}).click();
  await expect(designer(page).getByText('You can make 10 AI backgrounds a month.')).toBeVisible();
  await page.route('**/api/v1/designs/background', route => route.fulfill({json: {image, remaining: 9}}), {times: 1});
  await designer(page).getByRole('button', {name: 'Add a background'}).click();
  await expect(designer(page).getByText('9 of 10 AI backgrounds left this month.')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/designer-left.png'});
  const used = 'You have used all 10 AI backgrounds for this month. You get more on the 1st.';
  await page.route('**/api/v1/designs/background', route => route.fulfill({status: 429, json: {detail: used}}));
  await designer(page).getByRole('button', {name: 'Try another background'}).click();
  await expect(designer(page).getByRole('alert')).toHaveText(used);
});

test('a free account can preview designs, and Premium applies them', async ({page}) => {
  const sent = await studio(page, {premium: false});
  await create(page, 'Clean geometric grid');
  await expect(designer(page).getByRole('button', {name: 'Add a background'})).toHaveCount(0);
  await designer(page).getByRole('button', {name: 'Unlock with Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
  expect(sent.backgrounds).toEqual([]);
});

test('Aries opens the designer with the description, and still drafts invoices', async ({page}) => {
  const sent = await studio(page);
  const ask = async (text: string) => {
    const composer = page.locator('#composer-input');
    await composer.click();
    await composer.fill(text);
    await composer.press('Enter');
  };
  const aries = page.getByRole('dialog', {name: 'Aries assistant'});
  await ask('Create a logo design invoice for Rivermere 3 hours x 500');
  await expect(aries).toContainText('I prepared a draft for your review.');
  await aries.getByRole('button', {name: 'Close'}).click();
  await ask('Design a botanical template in sage green');
  await aries.getByRole('button', {name: 'Open the designer'}).click();
  await expect(designer(page).getByLabel('Describe the look')).toHaveValue('botanical template in sage green');
  expect(sent.briefs).toEqual([]);
});

for (const [width, height] of [[320, 568], [390, 844], [834, 1112], [1440, 900]] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the designer fits and is accessible at ${width} ${colorScheme}`, async ({page}, info) => {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
      await page.setViewportSize({width, height});
      let release = () => {};
      await studio(page, {hold: new Promise(resolve => { release = resolve; })});
      const start = page.getByRole('button', {name: 'Design', exact: true});
      await expect(start).toBeVisible();
      await page.screenshot({path: info.outputPath('entry.png')});
      await start.click();
      await designer(page).getByLabel('Describe the look').fill('Sage green leaves with fine gold lines');
      await page.screenshot({path: info.outputPath('describe.png')});
      await designer(page).getByRole('button', {name: 'Create designs'}).click();
      await expect(designer(page).getByRole('button', {name: 'Creating designs…'})).toBeDisabled();
      release();
      await designer(page).getByRole('button', {name: 'Add a background'}).click();
      await expect(designer(page).locator('.pi-background')).toBeVisible();
      expect(await noHorizontalOverflow(page)).toBe(true);
      expect(await designer(page).evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
      for (const button of await designer(page).getByRole('button').all()) expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
      expect((await new AxeBuilder({page}).include('dialog').exclude('.pi').analyze()).violations).toEqual([]);
      await page.screenshot({path: info.outputPath('result.png')});
    });
  }
}
