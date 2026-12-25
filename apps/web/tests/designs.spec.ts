import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

// Owner direction (25 December): the designs stand side by side. Swipe or use the arrows, then "Use this".
// "See all" shows every design at once. Only a plan that includes the premium designs can apply one.
async function collection(page: Page): Promise<string[]> {
  const body: {designs: {name: string}[]} = await (await page.request.get('/api/v1/designs/collection')).json();
  return body.designs.map(design => design.name);
}

async function premiumPlan(page: Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), premium_designs: true}});
  });
}

const designs = (page: Page) => page.getByRole('region', {name: 'Invoice designs'});
const track = (page: Page) => page.locator('.carousel-track');
const shown = (page: Page) => page.locator('.carousel-caption p');
const next = (page: Page) => page.getByRole('button', {name: 'Next design'});

test('Templates shows one design at a time, and the premium ones are locked without a plan', async ({page}) => {
  const names = await collection(page);
  await page.goto('/#templates');
  await expect(page.locator('.carousel-page')).toHaveCount(names.length + 1);
  await expect(shown(page)).toHaveText(`Standard1 of ${names.length + 1} · In use`);
  await expect(page.getByText(`Standard is free. Premium adds ${names.length} more.`)).toBeVisible();
  await next(page).click();
  await expect(shown(page)).toHaveText(`${names[0]}2 of ${names.length + 1} · Premium`);
  await expect(page.getByRole('button', {name: 'Use this'})).toHaveCount(0);
  await designs(page).getByRole('button', {name: 'Unlock with Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
});

test('the standard design is free and starts an invoice', async ({page}) => {
  await page.goto('/#templates');
  await page.locator('.carousel').getByRole('button', {name: 'New invoice'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
});

test('a plan that includes premium designs offers each of them', async ({page}) => {
  await premiumPlan(page);
  await page.goto('/#templates');
  await next(page).click();
  await expect(page.getByRole('button', {name: 'Unlock with Premium'})).toHaveCount(0);
  await expect(page.locator('.carousel [data-locked=true]')).toHaveCount(0);
  // A design belongs to the business profile; a guest without one is taken to set it up.
  await page.getByRole('button', {name: 'Use this'}).click();
  await expect(page).toHaveURL(/#welcome$/);
});

test('arrow keys, a swipe and the arrows move through the designs, and only the near pages are drawn', async ({page}) => {
  const names = await collection(page), last = names.length;
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#templates');
  await track(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(shown(page)).toContainText(names[0]!);
  // Two quick presses go two pages further, also while the first is still moving.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(shown(page)).toContainText(names[2]!);
  await page.keyboard.press('ArrowLeft');
  await expect(shown(page)).toContainText(names[1]!);
  await page.keyboard.press('End');
  await expect(shown(page)).toContainText(names[last - 1]!);
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Home');
  await expect(shown(page)).toContainText('Standard');
  await expect(page.locator('.carousel-frame > *')).toHaveCount(3);

  // The browser scrolls the row itself, and stops with a page in the middle.
  await track(page).evaluate(row => row.scrollBy({left: 210}));
  await expect(shown(page)).toContainText(names[0]!);
  await expect.poll(() => page.evaluate(() => {
    const page = document.querySelector('.carousel-page[aria-hidden=false]')!.getBoundingClientRect();
    return Math.abs(page.left + page.width / 2 - innerWidth / 2);
  })).toBeLessThan(2);
  // A turned phone keeps the same design.
  await page.setViewportSize({width: 844, height: 390});
  await expect(shown(page)).toContainText(names[0]!);
});

test('See all shows every design at once, and one opens in its place', async ({page}) => {
  const names = await collection(page);
  await page.goto('/#templates');
  await page.getByRole('button', {name: 'See all'}).click();
  const grid = page.getByRole('list', {name: 'All designs'});
  await expect(grid.getByRole('listitem')).toHaveCount(names.length + 1);
  await expect(grid.getByRole('button', {name: 'Standard In use'})).toBeVisible();
  await expect(grid.getByRole('button', {name: 'Premium locked'})).toHaveCount(names.length);
  await grid.getByRole('button', {name: names[4]!}).click();
  await expect(shown(page)).toContainText(names[4]!);
  await expect(track(page)).toBeFocused();
});

test('a failed design load is explained, keeps Standard and can be retried', async ({page}) => {
  let fail = true;
  await page.route('**/api/v1/designs/collection', route => fail ? route.fulfill({status: 503, body: '{}'}) : route.fallback());
  await page.goto('/#templates');
  await expect(page.getByText('More designs couldn’t load.')).toBeVisible();
  await expect(shown(page)).toContainText('Standard');
  fail = false;
  await page.getByRole('button', {name: /Retry|Try again/}).click();
  await expect(page.locator('.carousel-page').nth(1)).toBeAttached();
});

for (const width of [320, 390, 834, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`designs fit without sideways scrolling at ${width} ${theme}`, async ({page}) => {
      await page.emulateMedia({colorScheme: theme});
      await page.setViewportSize({width, height: width < 600 ? 844 : 900});
      await page.goto('/#templates');
      await expect(page.locator('.carousel-page').nth(1)).toBeAttached();
      await noHorizontalOverflow(page);
      const frame = await page.locator('.carousel-page').first().boundingBox();
      expect(frame?.width).toBeGreaterThan(180);
      const audit = await new AxeBuilder({page}).include('.designs').analyze();
      expect(audit.violations.flatMap(v => v.nodes.map(node => v.id + ' ' + node.html.slice(0, 160) + ' ' + node.failureSummary?.slice(0, 200)))).toEqual([]);
      // The button stays clear of the bar at the bottom.
      const button = await page.locator('.carousel-actions .button').boundingBox(), bar = await page.locator('.bottom').boundingBox();
      expect(button!.y + button!.height).toBeLessThanOrEqual(bar!.y);
      await page.getByRole('button', {name: 'See all'}).click();
      await noHorizontalOverflow(page);
      const tiles = await page.locator('.designs-grid .design-frame').evaluateAll(frames => frames.map(f => f.getBoundingClientRect().width));
      expect(Math.min(...tiles)).toBeGreaterThan(120);
    });
  }
}

test('locked designs are gray with a small flat lock, and an included design has no mark', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#templates');
  await next(page).click();
  await expect(page.locator('.carousel-page[aria-hidden=false] .pi')).toHaveCSS('filter', 'grayscale(1)');
  await expect(page.locator('.carousel-caption p svg')).toHaveCSS('width', '13px');
  await page.getByRole('button', {name: 'See all'}).click();
  const locked = page.locator('.designs-grid [data-locked=true] .design-frame > .pi');
  await expect(page.locator('.designs-grid [data-locked=true] .design-state svg')).toHaveCount((await collection(page)).length);
  await expect(locked).toHaveCount((await collection(page)).length);
  expect(await locked.evaluateAll(items => items.every(el => getComputedStyle(el).filter === 'grayscale(1)'))).toBe(true);
  await expect(page.locator('.designs-grid .is-standard > .paper')).toHaveCSS('filter', 'none');
  await premiumPlan(page);
  await page.reload();
  await page.getByRole('button', {name: 'See all'}).click();
  await expect(page.locator('.designs-grid .design-frame > .pi').first()).toHaveCSS('filter', 'none');
  await expect(page.locator('.designs-grid [data-locked=true], .designs-grid li:not(:first-child) .design-state')).toHaveCount(0);
});
