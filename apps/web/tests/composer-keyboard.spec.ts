import {test, expect} from '@playwright/test';

// Mobile keyboards shrink only the visual viewport. A controllable stand-in replaces window.visualViewport
// so the test can open and close a "keyboard" the way iOS Safari and Chrome for Android report it.
test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    const fake = new EventTarget() as EventTarget & {height: number; offsetTop: number; width: number; scale: number};
    Object.assign(fake, {height: window.innerHeight, offsetTop: 0, width: window.innerWidth, scale: 1});
    Object.defineProperty(window, 'visualViewport', {configurable: true, get: () => fake});
    (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard = (px: number) => {
      fake.height = window.innerHeight - px;
      fake.dispatchEvent(new Event('resize'));
    };
  });
});

test('the compact composer is 48px tall with 44px tap targets', async ({browser}) => {
  // Phones render at 2x or more, where the 0.5px hairline border is exact (1x rounds it up to 1px).
  const page = await browser.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 2});
  await page.goto('/#home');
  const composer = page.getByRole('form', {name: 'Assistant'});
  expect((await composer.boundingBox())?.height).toBeCloseTo(48, 0);
  const plus = page.getByRole('button', {name: 'Create'});
  const hit = await plus.evaluate(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el, '::after'); return r.width - 2 * parseFloat(s.left); });
  expect(hit).toBeGreaterThanOrEqual(44);
  await page.close();
});

test('tapping the composer lifts it onto the keyboard before any typing', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  const dock = page.getByRole('navigation', {name: 'Primary'});
  await expect(dock).toBeVisible();
  await page.getByLabel('Ask AI or create an invoice').click();
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(320));

  await expect(page.locator('html')).toHaveAttribute('data-keyboard', 'open');
  await expect(dock).toBeHidden();
  const composer = page.getByRole('form', {name: 'Assistant'});
  await expect.poll(async () => Math.round(((await composer.boundingBox())?.y ?? 0) + ((await composer.boundingBox())?.height ?? 0)))
    .toBeLessThanOrEqual(844 - 320);
  await expect(page.getByLabel('Ask AI or create an invoice')).toHaveValue('');

  // Closing the keyboard puts the bar and the dock back.
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(0));
  await expect(page.locator('html')).not.toHaveAttribute('data-keyboard', 'open');
  await expect(dock).toBeVisible();
});

test('collapsing browser toolbars is not mistaken for a keyboard', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(60));
  await page.waitForTimeout(100);
  await expect(page.locator('html')).not.toHaveAttribute('data-keyboard', 'open');
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
});
