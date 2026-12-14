import {test, expect} from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Templates'}).click();
  await expect(page.getByRole('article', {name: 'Fictional invoice preview'})).toBeVisible();
});

test('phone visitors can compare filtered designs from the first screen', async ({page}) => {
  await expect(page.getByLabel('Page layout')).toBeInViewport();
  const type = page.getByRole('combobox', {name: 'Template type'});
  await expect(type).toBeInViewport();
  await expect(type.getByRole('option')).toHaveText(['All templates (30)', 'Free (10)', 'Premium (20)']);
  await type.focus();
  await page.keyboard.press('ArrowDown');
  await expect(type).toHaveValue('free');
  await expect(page.locator('.template-tile')).toHaveCount(10);
  const tiles = page.locator('.template-tile');
  const previous = page.getByRole('button', {name: 'Previous template'});
  await expect(previous).toBeDisabled();
  await page.getByLabel('Page layout').selectOption('landscape');
  await page.getByRole('button', {name: 'Next template'}).click();
  await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.invoice-paper.landscape')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Download sample PDF'})).toHaveAttribute('href', /orientation=landscape$/);
  await previous.click();
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(previous).toBeDisabled();
});

test('mobile grid lets visitors inspect a design and return to the same result', async ({page}) => {
  await page.getByRole('button', {name: 'Grid view'}).click();
  const tile = page.locator('.template-tile').nth(12);
  await tile.evaluate(target => target.scrollIntoView({block: 'center'}));
  await tile.click();
  await expect(page.getByLabel('Page layout')).toBeInViewport();
  await page.getByRole('button', {name: 'Back to templates'}).click();
  await expect(tile).toBeFocused();
  await expect(tile).toBeInViewport();
  await page.getByRole('button', {name: 'Compact view'}).click();
  await expect(tile).toBeInViewport();
});

test('template rows and landscape invoices stay within their available space', async ({page}) => {
  await page.getByLabel('Page layout').selectOption('landscape');
  const paper = page.locator('.invoice-paper.landscape');
  await expect(paper).toBeVisible();
  for (const width of [320, 390, 600, 834, 1440]) {
    await page.setViewportSize({width, height: 844});
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(await paper.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBeTruthy();
    if (width <= 780) {
      const visibleCards = await page.locator('.library-catalog').evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return Array.from(el.children, card => card.getBoundingClientRect())
          .filter(box => box.right > bounds.left && box.left < bounds.right)
          .map(box => box.left >= bounds.left && box.right <= bounds.right);
      });
      expect(visibleCards.length).toBeGreaterThanOrEqual(2);
      expect(visibleCards.every(Boolean)).toBeTruthy();
    }
  }
});
