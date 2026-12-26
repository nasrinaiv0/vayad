import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

const boxOf = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;

test('a long sheet keeps its title, Close and buttons in reach while it scrolls', async ({page}) => {
  await page.setViewportSize({width: 390, height: 480});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#home');
  await page.getByRole('button', {name: 'New invoice'}).click();
  await page.getByRole('button', {name: /^Sender and references/}).click();
  const sheet = page.getByRole('dialog', {name: 'Sender and references'});
  const close = sheet.getByRole('button', {name: 'Close'});
  const action = sheet.getByRole('button', {name: 'Done'});
  await expect(action).toBeInViewport({ratio: 1});
  const before = (await close.boundingBox())!;
  const frame = await boxOf(page, 'dialog[open]');
  expect(before.width).toBeGreaterThanOrEqual(44);
  expect(before.height).toBeGreaterThanOrEqual(44);
  expect(frame.x + frame.width - before.x - before.width).toBeLessThan(16);
  expect(await sheet.evaluate(element => { element.scrollTo(0, 120); return element.scrollTop; }), 'the sheet is long enough to scroll').toBeGreaterThan(40);
  expect((await close.boundingBox())!.y).toBeCloseTo(before.y, 0);
  await expect(sheet.getByRole('heading', {name: 'Sender and references'}).first()).toBeInViewport();
  await expect(action).toBeInViewport({ratio: 1});
  await sheet.evaluate(element => element.scrollTo(0, element.scrollHeight));
  await expect(close).toBeInViewport({ratio: 1});
  await expect(action).toBeInViewport({ratio: 1});
});

for (const scheme of ['light', 'dark'] as const) test(`the page stays visible behind a sheet, and focus returns to it (${scheme})`, async ({page}) => {
  await page.emulateMedia({colorScheme: scheme});
  await page.goto('/#home');
  const opener = page.getByRole('button', {name: 'Search', exact: true});
  await opener.click();
  const behind = () => page.locator('dialog[open]').evaluate(element => getComputedStyle(element, '::backdrop').backgroundColor);
  expect(await behind()).toMatch(/^rgba\(0, 0, 0, 0\.\d+\)$/);
  await page.getByRole('dialog', {name: 'Search'}).getByRole('button', {name: 'Close'}).click();
  await expect(opener).toBeFocused();
  // Someone who asked for less transparency gets a plain page colour instead.
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}, {name: 'prefers-color-scheme', value: scheme}]});
  await opener.click();
  expect(await behind()).toMatch(/^rgb\(/);
});

test('Add client in the plus menu opens the form where you are, then the new client', async ({browser}) => {
  const page = await browser.newPage({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
  const session = await prepare(page, true);
  let saved: Record<string, unknown> | null = null;
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', async route => {
    if (route.request().method() === 'POST') saved = route.request().postDataJSON() as Record<string, unknown>;
    const one = route.request().headers().accept?.includes('vnd.pgrst.object') === true;
    await route.fulfill({json: one ? saved : saved ? [saved] : []});
  });
  await page.context().route('**/api/v1/personal/clients/*', route => route.fulfill({json: {...saved, design: null, estimate_count: 0, money: [], estimates: [], activity: []}}));
  await session.login();
  await page.getByText('Skip for now').click();
  await expect(page).toHaveURL(/#home$/);
  await page.getByRole('button', {name: 'Create', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Add client'}).click();
  const form = page.getByRole('dialog', {name: 'Add client'});
  await expect(form).toBeVisible();
  await expect(page).toHaveURL(/#home$/);
  await form.getByLabel('Client name').fill('River Lane Studio');
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'River Lane Studio'})).toBeVisible();
  await page.close();
});
