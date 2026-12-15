import {expect, test, type Page} from '@playwright/test';

// Owner direction (15 December): liquid glass with no rim, placed where content actually passes behind it.
async function transparency(page: Page, value: 'no-preference' | 'reduce') {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value}]});
}

const bar = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('main')!, bottom = document.querySelector('.bottom')!;
  return {mainBottom: main.getBoundingClientRect().bottom, barTop: bottom.getBoundingClientRect().top,
    barHeight: bottom.getBoundingClientRect().height, reserved: parseFloat(getComputedStyle(main).paddingBottom)};
});

for (const width of [320, 390, 1440]) {
  test(`pages scroll beneath the glass bar and their last row scrolls clear of it at ${width}px`, async ({page}) => {
    await transparency(page, 'no-preference');
    await page.setViewportSize({width, height: 844});
    await page.goto('/#invoices');
    const last = page.locator('.row-item').last();
    await last.waitFor();
    const at = await bar(page);
    expect(at.mainBottom).toBeGreaterThan(at.barTop + 20);           // content runs under the bar
    expect(Math.abs(at.reserved - at.barHeight)).toBeLessThanOrEqual(1); // and reserves exactly its height
    await page.locator('main').evaluate(main => main.scrollTo(0, main.scrollHeight));
    await expect.poll(async () => (await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual(at.barTop + 1);
  });
}

test('the composer and its menu are rimless lenses that keep typed text legible', async ({page}) => {
  await transparency(page, 'no-preference');
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const composer = page.locator('.composer');
  await expect.poll(() => composer.evaluate(el => getComputedStyle(el).backdropFilter)).toMatch(/^url\("#lens[^"]+"\) blur\(10px\) saturate\(1\.4\)$/);
  expect(await composer.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px');
  await page.getByRole('button', {name: 'Create', exact: true}).click();
  const menu = page.getByRole('menu', {name: 'Create'});
  await expect.poll(() => menu.evaluate(el => getComputedStyle(el).backdropFilter)).toMatch(/^url\("#lens/);
  await expect(page.locator('.lens-defs filter')).toHaveCount(4); // nav bar, its pill, composer and the open menu
});

test('reduced transparency and Liquid Glass off keep the solid bar in its own row', async ({page}) => {
  await transparency(page, 'reduce');
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  let at = await bar(page);
  expect(at.mainBottom).toBeLessThanOrEqual(at.barTop + 1);
  await transparency(page, 'no-preference');
  await page.evaluate(() => localStorage.setItem('vayad.preferences', JSON.stringify({glass: false, intro: false})));
  await page.reload();
  await page.locator('.row-item').first().waitFor();
  at = await bar(page);
  expect(at.mainBottom).toBeLessThanOrEqual(at.barTop + 1);
  expect(await page.locator('.composer').evaluate(el => getComputedStyle(el).backdropFilter)).toBe('none');
});

test('the Settings refraction slider defaults to 100% and scales the lens down to off', async ({page}) => {
  await transparency(page, 'no-preference');
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const scale = () => page.locator('.lens-defs feDisplacementMap').first().getAttribute('scale');
  await expect.poll(scale).not.toBeNull();
  const full = Number(await scale());
  await page.evaluate(() => localStorage.setItem('vayad.preferences', JSON.stringify({refraction: 50, intro: false})));
  await page.reload();
  await expect.poll(async () => Number(await scale())).toBeCloseTo(full / 2, 0);
  await page.evaluate(() => localStorage.setItem('vayad.preferences', JSON.stringify({refraction: 0, intro: false})));
  await page.reload();
  await page.locator('.row-item').first().waitFor();
  await expect(page.locator('.lens-defs filter')).toHaveCount(0);
  expect(await page.locator('.composer').evaluate(el => getComputedStyle(el).backdropFilter)).not.toMatch(/url/);
  await page.evaluate(() => { localStorage.removeItem('vayad.preferences'); location.hash = '#settings/glass'; });
  await page.reload();
  const slider = page.getByRole('slider', {name: 'Refraction'});
  await expect(slider).toHaveValue('100');
  await slider.fill('40');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vayad.preferences') ?? '{}').refraction)).toBe(40);
});
