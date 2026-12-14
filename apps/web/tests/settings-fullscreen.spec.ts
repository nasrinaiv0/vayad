import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {noHorizontalOverflow} from './helpers';

// Owner direction: Settings is a full-screen page. The app header, composer and dock are hidden,
// and the title row with its back button stays pinned while the page scrolls.
const chromeHidden = async (page: Page) => {
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeHidden();
  await expect(page.getByRole('form', {name: 'Assistant'})).toBeHidden();
};
const chromeShown = async (page: Page) => {
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await expect(page.getByRole('form', {name: 'Assistant'})).toBeVisible();
};
const scrollToEnd = (page: Page) => page.locator('#content').evaluate(main => main.scrollTo(0, main.scrollHeight));
const pinnedTop = async (page: Page, name: string) => {
  const back = page.getByRole('button', {name});
  await expect(back).toBeVisible();
  await back.evaluate(async button => {
    for (let el: Element | null = button; el; el = el.parentElement) {
      await Promise.allSettled(el.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished));
    }
  });
  const box = await back.boundingBox();
  expect(box, name).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeLessThan(40);
  // Scrolled content must never show through the pinned row (Liquid Glass is on by default).
  const {background, alpha} = await back.evaluate(button => {
    const color = getComputedStyle(button.closest('.back-header')!).backgroundColor;
    const pixel = document.createElement('canvas').getContext('2d')!; // any CSS colour syntax
    pixel.fillStyle = color;
    pixel.fillRect(0, 0, 1, 1);
    return {background: color, alpha: pixel.getImageData(0, 0, 1, 1).data[3]};
  });
  expect(alpha, `opaque pinned header (${background})`).toBe(255);
};

for (const [width, height] of [[390, 844], [834, 1194], [1440, 1024]] as const) {
  test(`settings opens full screen with a pinned back header at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.goto('/#invoices');
    await chromeShown(page);
    await page.getByRole('banner').getByRole('button', {name: 'Settings'}).click();
    await expect(page).toHaveURL(/#settings$/);
    await chromeHidden(page);
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();

    await scrollToEnd(page);
    await pinnedTop(page, 'Close settings');
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeInViewport();
    expect(await noHorizontalOverflow(page)).toBeTruthy();

    await page.goto('/#settings/theme');
    await chromeHidden(page);
    await scrollToEnd(page);
    await pinnedTop(page, 'Back to settings');
    await page.getByRole('button', {name: 'Back to settings'}).click();
    await expect(page).toHaveURL(/#settings$/);

    await page.getByRole('button', {name: 'Close settings'}).click();
    await expect(page).toHaveURL(/#invoices$/);
    await chromeShown(page);
  });
}

test('composer text survives a trip through settings', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  await page.locator('#composer-input').fill('Remind Atlas Hotel');
  await page.getByRole('banner').getByRole('button', {name: 'Settings'}).click();
  await chromeHidden(page);
  await page.getByRole('button', {name: 'Close settings'}).click();
  await expect(page.locator('#composer-input')).toHaveValue('Remind Atlas Hotel');
});

for (const theme of ['light', 'dark'] as const) {
  test(`full-screen settings passes accessibility checks (${theme})`, async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
    await page.goto('/#settings');
    await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();
    await scrollToEnd(page);
    const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations).toEqual([]);
  });
}
