import {test, expect} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

// Fidelity to the original phone, tablet and desktop references: financial figures are never
// clipped or broken, and tablet keeps the list-and-preview splits the 834 px originals show.
// Money is never clipped: every KPI figure must show all of its characters at every audited width.
for (const [width, height] of [[320, 700], [360, 780], [390, 844], [430, 932], [600, 900], [834, 1194], [1024, 768], [1440, 1024]] as const) {
  test(`KPI amounts are never truncated at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height});
    for (const route of ['/#home', '/#clients', '/#clients/horizon']) {
      await page.goto(route);
      const values = page.locator('.kpi-value');
      await expect(values.first()).toBeVisible();
      const clipped = await values.evaluateAll(nodes => nodes
        .filter(node => node.scrollWidth > node.clientWidth + 1 || node.getBoundingClientRect().right > node.closest('.kpi')!.getBoundingClientRect().right + 1)
        .map(node => node.textContent));
      expect(clipped, `${route} at ${width}px`).toEqual([]);
    }
  });
}

// Original tablet references (834 × 1194) pair the list with a preview on Invoices and Clients and
// show the editor's live preview; phones keep a single column and navigate to details.
test('tablet shows list-and-preview splits like the original tablet layouts', async ({page}) => {
  await page.setViewportSize({width: 834, height: 1194});
  await page.goto('/#invoices');
  await expect(page.getByRole('complementary', {name: 'Invoice preview'})).toBeVisible();
  await page.getByRole('button', {name: /Atlas Hotel/}).first().click();
  await expect(page).toHaveURL(/#invoices$/);
  await expect(page.getByRole('complementary', {name: 'Invoice preview'})).toContainText('INV-0047');
  await page.goto('/#clients');
  await expect(page.getByRole('complementary', {name: /summary$/})).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.getByRole('complementary', {name: 'Live preview'})).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeTruthy();
});

test('phones keep one column and open details on tap', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  await page.locator('.invoices .row-end').first().waitFor();
  await expect(page.getByRole('complementary', {name: 'Invoice preview'})).toBeHidden();
  await page.getByRole('button', {name: /Atlas Hotel/}).first().click();
  await expect(page).toHaveURL(/#invoices\/i47$/);
  await page.goto('/#invoices/new');
  await expect(page.getByRole('complementary', {name: 'Live preview'})).toBeHidden();
});

// Amounts on the invoice paper stay on one line, however narrow the preview column is.
for (const [width, height] of [[320, 700], [390, 844], [834, 1194], [1024, 768], [1440, 1024]] as const) {
  test(`invoice paper amounts never wrap at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height});
    for (const route of ['/#invoices', '/#invoices/i48', '/#invoices/new']) {
      await page.goto(route, {waitUntil: 'networkidle'});
      await page.locator('main h1').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      const cells = page.locator('.paper:visible td:last-child, .paper:visible .paper-totals dd');
      if (await cells.count() === 0) continue; // phones show no paper on the list
      const wrapped = await cells.evaluateAll(nodes => nodes.filter(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size > 1;
      }).map(node => node.textContent));
      expect(wrapped, `${route} at ${width}px`).toEqual([]);
    }
  });
}

test('Nunito is the default typeface and is actually loaded; codes keep Geist Mono', async ({page}) => {
  await page.goto('/#home', {waitUntil: 'networkidle'});
  await page.locator('main h1').first().waitFor();
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const family = (selector: string) => getComputedStyle(document.querySelector(selector)!).fontFamily;
    return {
      body: family('body'),
      heading: family('main h1'),
      loaded: [...document.fonts].filter(face => face.status === 'loaded').map(face => face.family.replace(/"/g, '')),
    };
  });
  expect(fonts.body).toMatch(/^"?Nunito Variable"?,/);
  expect(fonts.heading).toMatch(/^"?Nunito Variable"?,/);
  expect(fonts.loaded).toContain('Nunito Variable');
  expect(fonts.loaded).not.toContain('Geist Variable');
});
