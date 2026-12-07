import {test, expect} from '@playwright/test';
import {editLine, noHorizontalOverflow} from './helpers';

const geometry = (page: import('@playwright/test').Page) => page.evaluate(() => ({
  mainBottom: document.querySelector('main')!.getBoundingClientRect().bottom,
  dockTop: document.querySelector('.bottom')!.getBoundingClientRect().top,
}));

for (const width of [320, 390]) {
  test(`content passes behind the dock and the last action clears it at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 844});
    await page.goto('/');
    const home = await geometry(page);
    expect(home.mainBottom).toBeGreaterThan(home.dockTop + 90);
    await page.getByRole('button', {name: 'New invoice'}).first().click();
    const review = page.getByRole('button', {name: 'Review & finalize'});
    await review.evaluate(el => el.scrollIntoView({block: 'end'}));
    const bounds = await review.boundingBox();
    const editor = await geometry(page);
    expect(editor.mainBottom).toBeGreaterThan(editor.dockTop + 90);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(editor.dockTop + 1);
    await expect(page.getByTestId('quote-total')).toHaveText('₱0.00');
  });
}

test('the overlay uses progressive frost and respects reduced transparency', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#settings');
  const overlay = page.locator('.bottom');
  // Two stacked frost layers (transparent bar, owner direction): a light blur, then a stronger one lower down.
  const frost = () => overlay.evaluate(el => (['::before', '::after'] as const).map(part => {
    const style = getComputedStyle(el, part);
    return {filter: style.backdropFilter, mask: style.maskImage};
  }));
  expect(await frost()).toEqual([
    {filter: 'blur(6px) saturate(1.6)', mask: expect.stringContaining('linear-gradient')},
    {filter: 'blur(12px) saturate(1.4) brightness(1.04)', mask: expect.stringContaining('linear-gradient')},
  ]);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  expect(await frost()).toEqual([{filter: 'none', mask: 'none'}, {filter: 'none', mask: 'none'}]);
});

test('skip link is hidden after pointer navigation and usable by keyboard', async ({page}) => {
  await page.setViewportSize({width: 320, height: 844});
  await page.goto('/');
  const skip = page.getByRole('link', {name: 'Skip to content'});
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Invoices'}).click();
  await expect(page.locator('main')).toBeFocused();
  expect(await skip.evaluate(el => getComputedStyle(el).clipPath)).not.toBe('none');
  await page.goto('/?fresh=1');
  await page.getByText('Total collected').first().waitFor();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  expect(await skip.evaluate(el => getComputedStyle(el).clipPath)).toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('compact portrait keeps 44px targets, readable dock text and no motion under reduced motion', async ({page}) => {
  await page.setViewportSize({width: 320, height: 844});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#invoices/new');
  const action = page.getByRole('button', {name: 'Review & finalize'});
  await expect(action).toBeVisible();
  const layout = await action.evaluate(el => ({button: el.getBoundingClientRect().toJSON(), transition: getComputedStyle(el).transitionDuration}));
  expect(layout.button.height).toBeGreaterThanOrEqual(44);
  expect(layout.transition).toBe('0s');
  const targets = await page.getByRole('navigation', {name: 'Primary'}).getByRole('button').evaluateAll(els => els.map(el => ({
    w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize)})));
  expect(targets.every(t => t.w >= 44 && t.h >= 44 && t.font >= 12)).toBe(true);
  const header = await page.getByRole('banner').getByRole('button').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
  expect(header.every(h => h >= 44)).toBe(true);
});

test('short landscape allows all fields and navigation to be reached', async ({page}) => {
  await page.setViewportSize({width: 667, height: 375});
  await page.goto('/#invoices/new');
  await editLine(page, 1, {quantity: '2', unit_price: '0.25'});
  await expect(page.getByTestId('quote-total')).toHaveText('₱0.50');
  await page.getByRole('button', {name: 'Home', exact: true}).click();
  await expect(page.getByText('Total collected').first()).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeTruthy();
});

test('the active dock pill refracts lightly and turns solid without transparency', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#invoices');
  const pill = () => page.locator('.dock-thumb').evaluate(el => {
    const style = getComputedStyle(el, '::before');
    return {filter: style.backdropFilter, colour: style.backgroundColor};
  });
  // Chromium bends the backdrop through the SVG lens; about a fifth of the pill is see-through.
  await expect(page.locator('.dock')).toHaveClass(/refracts/);
  const glass = await pill();
  expect(glass.filter).toBe('url("#dock-refraction") blur(3px) saturate(1.3)');
  expect(glass.colour).toMatch(/0\.8\)$/);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  expect(await pill()).toEqual({filter: 'none', colour: expect.not.stringMatching(/0\.8\)$/)});
});
