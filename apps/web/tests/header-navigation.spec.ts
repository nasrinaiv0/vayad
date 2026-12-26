import {expect, test, type Page} from '@playwright/test';
import {editLine} from './helpers';

test('header search and settings remain reachable at 320px and remember the selected theme', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await page.goto('/');
  const header = page.getByRole('banner');
  const search = header.getByRole('button', {name: 'Search'});
  await search.click();
  const dialog = page.getByRole('dialog', {name: 'Search'});
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  await header.getByRole('button', {name: 'Settings'}).click();
  await expect(page).toHaveURL(/#settings$/);
  await page.getByRole('button', {name: 'Appearance'}).click();
  await page.getByRole('radio', {name: 'Dark'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', {name: 'Dark'})).toHaveAttribute('aria-checked', 'true');
  // Settings is full screen (no app header); its back buttons lead back to the header.
  await expect(page.getByRole('banner')).toHaveCount(0);
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await page.getByRole('button', {name: /^Back to (home|invoices|clients|templates|automation)/}).click();
  expect(await header.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
});

test('the header shows an open magnifying glass, an outline bell and a solid gear, each drawn whole', async ({page}) => {
  await page.goto('/');
  // The painted shape, line width included, as a share of the 24px drawing.
  const icon = (button: string) => page.getByRole('banner').getByRole('button', {name: button}).locator('svg').evaluate(svg => {
    const painted = [...svg.querySelectorAll<SVGGeometryElement>('circle, path')].map(shape => {
      const box = shape.getBBox(), line = parseFloat(getComputedStyle(shape).strokeWidth) / 2 * Number(getComputedStyle(shape).stroke !== 'none');
      return {left: box.x - line, top: box.y - line, right: box.x + box.width + line, bottom: box.y + box.height + line};
    });
    return {width: painted[0]!.right - painted[0]!.left, solid: getComputedStyle(svg.querySelector('circle, path')!).fill !== 'none', inside: painted.every(box => Math.min(box.left, box.top) >= 0 && Math.max(box.right, box.bottom) <= 24)};
  });
  const icons = [await icon('Search'), await icon('Notifications'), await icon('Settings')];
  expect(icons.map(({solid}) => solid)).toEqual([false, false, true]);
  for (const {width, inside} of icons) {
    expect(width).toBeGreaterThanOrEqual(15);
    expect(inside).toBe(true);
  }
});

test('direct links, Back and Forward retain the draft and current dock selection', async ({page}) => {
  await page.goto('/#invoices/new');
  await editLine(page, 1, {quantity: '3'});
  const nav = page.getByRole('navigation', {name: 'Primary'});
  await nav.getByRole('button', {name: 'Home'}).click();
  await expect(page).toHaveURL(/#home$/);
  await page.goBack();
  await expect(page.getByRole('button', {name: /^Edit line 1: Item 1\W+3 ×/})).toBeVisible();
  await expect(nav.getByRole('button', {name: 'Invoices'})).toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await expect(nav.getByRole('button', {name: 'Home'})).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await page.goto('/#invoices/new');
  await expect(page.getByRole('button', {name: /^Edit line 1: Item 1\W+3 ×/})).toBeVisible();
});

test('settings search filters groups and unavailable features are labelled', async ({page}) => {
  await page.goto('/#settings');
  await page.getByRole('searchbox', {name: 'Search settings'}).fill('remind');
  await expect(page.getByRole('button', {name: 'Automated reminders'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Theme'})).toHaveCount(0);
  await page.getByRole('searchbox', {name: 'Search settings'}).fill('two-factor');
  await page.getByRole('button', {name: 'Two-factor authentication'}).click();
  await expect(page.getByRole('heading', {name: 'Sign in to manage two-factor authentication'})).toBeVisible();
});

test('corner style is a user choice and defaults to rounded corners', async ({page}) => {
  await page.goto('/#settings/corners');
  await expect(page.locator('html')).toHaveAttribute('data-corners', 'default');
  const card = page.locator('.panel-card').first();
  expect(await card.evaluate(el => getComputedStyle(el).getPropertyValue('corner-shape') || 'round')).toMatch(/^(round|superellipse\(1\))$/);
  await page.getByRole('radio', {name: 'Squircle'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-corners', 'squircle');
  const supported = await page.evaluate(() => CSS.supports('corner-shape', 'squircle'));
  if (supported) expect(await card.evaluate(el => getComputedStyle(el).getPropertyValue('corner-shape'))).toMatch(/^(squircle|superellipse\(2\))$/);
  await page.reload();
  await expect(page.getByRole('radio', {name: 'Squircle'})).toHaveAttribute('aria-checked', 'true');
});

test('pagehide flushes the pending draft before the debounce expires', async ({page}) => {
  await page.goto('/#invoices/new');
  await editLine(page, 1, {quantity: '7'});
  const saved = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return Object.keys(localStorage).filter(key => key.startsWith('vayad.draft.'))
      .map(key => JSON.parse(localStorage.getItem(key)!).lines[0].quantity);
  });
  expect(saved).toContain('7');
});

const bar = (page: Page) => page.locator('.app-header, .back-header');
const shift = (page: Page) => bar(page).locator(':scope > :not(.edge-blur)').evaluateAll(parts => parts.map(part => part.getBoundingClientRect().toJSON() as DOMRect).map(({left, width}) => [left, width]));

test('the page title moves into the header once it has scrolled away, and nothing else moves', async ({page}) => {
  await page.setViewportSize({width: 390, height: 640});
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  const small = page.locator('.passed-title');
  await expect(small).toHaveCSS('opacity', '0');
  const before = await shift(page);
  await page.locator('main').evaluate(main => main.scrollTo(0, 240));
  await expect(small).toHaveCSS('opacity', '1');
  await expect(small).toHaveText('Invoices');
  // The large title is the one that is read out.
  await expect(page.getByRole('heading', {name: 'Invoices', exact: true})).toHaveCount(1);
  expect(await shift(page)).toEqual(before);
  await page.locator('main').evaluate(main => main.scrollTo(0, 0));
  await expect(small).toHaveCSS('opacity', '0');
});

test('every page has a bar of the same height, and inner pages keep Back in it', async ({page}) => {
  await page.setViewportSize({width: 390, height: 640});
  for (const [hash, back] of [['home', null], ['clients', null], ['clients/atlas', /^Back to/], ['invoices/new', /^Back to/], ['settings', /^Back to/], ['settings/appearance', /^Back to/]] as const) {
    await page.goto('/#' + hash);
    await page.getByRole('heading', {level: 1}).first().waitFor();
    await expect(bar(page)).toHaveCount(1);
    expect(await bar(page).evaluate((element: HTMLElement) => element.offsetHeight), hash).toBe(56);
    if (!back) continue;
    await page.locator('main, .settings-scroll').evaluateAll(all => all.forEach(one => one.scrollTo(0, one.scrollHeight)));
    await expect(bar(page).getByRole('button', {name: back})).toBeInViewport({ratio: 1});
  }
});

test('Back is there while a client loads and after it could not be loaded', async ({page}) => {
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  await page.route('**/api/v1/demo/workspace*', async route => { await held; await route.abort(); });
  await page.goto('/#clients/atlas');
  const back = page.getByRole('banner').getByRole('button', {name: 'Back to clients'});
  await expect(back).toBeVisible();
  answer();
  await expect(page.getByRole('alert')).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/#clients$/);
});

test('the tab and the history name every page without naming a client', async ({page}) => {
  await page.goto('/#start');
  await expect(page).toHaveTitle('Vayad · Invoicing, minus the fuss');
  for (const [hash, name] of [['#home', 'Home'], ['#invoices', 'Invoices'], ['#invoices/new', 'New invoice'], ['#clients', 'Clients'],
    ['#clients/lumen', 'Client'], ['#templates', 'Templates'], ['#settings', 'Settings'],
    ['#settings/appearance', 'Appearance'], ['#settings/data', 'Data & storage'], ['#settings/clear', 'Data & storage'], ['#settings', 'Settings'], ['#premium', 'Plans']] as const) {
    await page.goto('/' + hash);
    await expect(page).toHaveTitle(name + ' · Vayad');
  }
});
