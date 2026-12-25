import {expect, test, type Page} from '@playwright/test';
import {drawn, graphicsChip} from './helpers';

// Owner direction (23 December): drawn liquid glass, only where content actually passes behind it.
const backdrop = (page: Page, selector: string) => page.locator(selector).evaluate(el => getComputedStyle(el).backdropFilter);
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

test('the dock, composer and menu are drawn as glass under ordinary, readable controls', async ({page}) => {
  test.slow();
  await graphicsChip(page);
  await transparency(page, 'no-preference');
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  expect(await backdrop(page, '.composer')).toBe('blur(18px) saturate(1.4)');  // frost until the first frame
  for (const part of ['.dock-lens', '.composer']) await drawn(page, part);
  expect(await backdrop(page, '.composer')).toBe('none');
  await page.getByRole('button', {name: 'Create', exact: true}).click();
  await drawn(page, '.quick-menu');
  await expect(page.locator('canvas[data-lg-canvas]')).toHaveCount(3);
  expect(await page.locator('canvas[data-lg-canvas]').evaluateAll(all => all.every(canvas =>
    canvas.getAttribute('aria-hidden') === 'true' && getComputedStyle(canvas).pointerEvents === 'none'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('canvas[data-lg-canvas]')).toHaveCount(2);
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
  await expect(page).toHaveURL(/#clients/);

  await transparency(page, 'reduce');  // changed while the app is open: the glass goes, the controls stay
  await expect(page.locator('canvas[data-lg-canvas]')).toHaveCount(0);
  expect(await backdrop(page, '.composer')).toBe('none');
  await expect(page.locator('.composer')).toHaveCSS('background-color', /^rgb\(/);
});

for (const [scheme, page_colour, ink] of [['dark', '#fff', [158, 158, 158]], ['light', '#000', [97, 97, 97]]] as const) {
  test(`labels stay readable on ${scheme} glass over the worst possible page`, async ({page}) => {
    test.slow();
    await graphicsChip(page);
    await page.emulateMedia({colorScheme: scheme});
    await transparency(page, 'no-preference');
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/#clients');
    await page.locator('.row-item').first().waitFor();
    await page.addStyleTag({content: `.content, .content * { background: ${page_colour} !important; color: ${page_colour} !important; } .content svg, .bottom button, .composer textarea { opacity: 0 !important; }`});
    await drawn(page, '.composer');
    const middle = async () => {
      const at = (await page.locator('.composer').boundingBox())!;
      const shot = await page.screenshot({clip: {x: at.x + at.width / 2, y: at.y + at.height / 2, width: 2, height: 2}});
      return page.evaluate(async bytes => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type: 'image/png'}));
        const context = new OffscreenCanvas(2, 2).getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      }, [...shot]);
    };
    const light = (rgb: readonly number[]) => rgb.map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i]!, 0) + .05;
    await expect.poll(async () => { const [a, b] = [light(ink), light(await middle())]; return Math.max(a, b) / Math.min(a, b); }, {timeout: 10_000}).toBeGreaterThanOrEqual(4.5);
  });
}

test('the plain bar and its icons stay until the drawn glass is on the page', async ({page}) => {
  test.slow();
  await graphicsChip(page);
  await page.addInitScript(() => {
    const gaps: string[] = [];
    Object.assign(window, {gaps});
    const look = () => {
      const composer = document.querySelector('.composer'), icon = document.querySelector('.dock-icon path');
      const canvas = composer?.querySelector<HTMLCanvasElement>(':scope > canvas[data-lg-canvas]');
      const waiting = !canvas || (canvas.width === 300 && canvas.height === 150);  // until its first picture arrives
      if (composer && waiting && getComputedStyle(composer).backgroundColor === 'rgba(0, 0, 0, 0)') gaps.push('the composer has no surface');
      if (icon && getComputedStyle(icon).fill === 'rgba(0, 0, 0, 0)') gaps.push('the dock has no icons');
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto('/#invoices');
  for (const surface of ['.dock-lens', '.composer']) await drawn(page, surface);
  expect(await page.evaluate(() => [...new Set((window as unknown as {gaps: string[]}).gaps)])).toEqual([]);
});

test('someone who saves data keeps the plain frost and never downloads the glass engine', async ({page}) => {
  const engine: string[] = [];
  page.on('request', request => { if (/liquid-glass/.test(request.url())) engine.push(request.url()); });
  await graphicsChip(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', {value: {saveData: true}}));
  await transparency(page, 'no-preference');
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  await page.waitForTimeout(3500);  // Longer than the engine is ever put off.
  expect(engine).toEqual([]);
  await expect.poll(() => backdrop(page, '.composer')).toBe('blur(18px) saturate(1.4)');
});

test('without a graphics chip the page keeps its plain frost and loads no glass engine', async ({page}) => {
  const engine: string[] = [];
  page.on('request', request => { if (/liquid-glass/.test(request.url())) engine.push(request.url()); });
  await transparency(page, 'no-preference');
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  await expect.poll(() => backdrop(page, '.composer')).toBe('blur(18px) saturate(1.4)');
  await expect(page.locator('canvas[data-lg-canvas]')).toHaveCount(0);
  expect(engine).toEqual([]);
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

test('clarity starts in the middle, is kept on this device and turns off with the glass', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#settings/glass');
  const slider = page.getByRole('slider', {name: 'Clarity'});
  await expect(slider).toHaveValue('50');
  await slider.fill('80');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vayad.preferences') ?? '{}').glassClarity)).toBe(80);
  await page.getByRole('switch', {name: 'Liquid Glass'}).click();
  await expect(slider).toBeDisabled();
});
