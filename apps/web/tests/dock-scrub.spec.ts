import {expect, test, type Page} from '@playwright/test';
import {drawn, graphicsChip} from './helpers';

// Owner direction (15 December): press and hold the dock, slide, and the pill grows and follows the finger.
test('press, hold and slide grows the pill, tracks the pointer and selects the tab on release', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const dock = page.getByRole('navigation', {name: 'Primary'});
  const invoices = dock.getByRole('button', {name: 'Invoices'});
  const clients = dock.getByRole('button', {name: 'Clients'});
  const pill = page.locator('.dock-pill');
  await expect(invoices).toHaveAttribute('aria-current', 'page');
  const from = (await invoices.boundingBox())!, to = (await clients.boundingBox())!;
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await expect(dock).toHaveAttribute('data-scrub', 'on'); // a hold alone starts the slide
  await expect.poll(() => pill.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(1.15);
  await page.mouse.move(to.x + to.width / 2, y, {steps: 8});
  await expect(clients).toHaveClass(/is-preview/);
  await expect(invoices).not.toHaveClass(/is-preview/);
  await expect.poll(async () => { // the pill sits under the pointer
    const thumb = (await page.locator('.dock-thumb').boundingBox())!;
    return Math.abs(thumb.x + thumb.width / 2 - (to.x + to.width / 2));
  }).toBeLessThan(4);
  await page.mouse.up();
  await expect(dock).not.toHaveAttribute('data-scrub', 'on');
  await expect(clients).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => pill.evaluate(el => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  expect(page.url()).toContain('#clients');
});

test('a quick tap still selects normally, and sliding off the end clamps to the last tab', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const dock = page.getByRole('navigation', {name: 'Primary'});
  await dock.getByRole('button', {name: 'Home'}).click();
  await expect(dock.getByRole('button', {name: 'Home'})).toHaveAttribute('aria-current', 'page');
  await expect(dock).not.toHaveAttribute('data-scrub', 'on');
  const box = (await dock.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 80, box.y + box.height / 2, {steps: 10});
  await page.mouse.up();
  await expect(dock.getByRole('button', {name: 'Clients'})).toHaveAttribute('aria-current', 'page');
});

test('a tap presses the icon in, but not while sliding', async ({page}) => {
  await page.clock.install();
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const home = page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Home'});
  const scale = () => home.locator('.dock-icon').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  const box = (await home.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // A hold becomes a slide after 160ms. Stopping the clock keeps that from passing between two looks.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.mouse.down();
  await expect.poll(scale).toBeLessThan(.95);                       // pressed in
  await page.clock.resume();
  await expect(page.locator('.dock')).toHaveAttribute('data-scrub', 'on');
  await expect.poll(scale).toBeGreaterThanOrEqual(1);               // released into the slide
  await page.mouse.up();
});

/** How wide the icon under `x` is drawn, in CSS pixels, measured from the screen itself. */
async function drawnWidth(page: Page, x: number, y: number) {
  const reach = 26;
  const shot = await page.screenshot({clip: {x: x - reach, y: y - 3, width: reach * 2, height: 6}});
  return page.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type: 'image/png'}));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const {data, width} = context.getImageData(0, Math.floor(bitmap.height / 2), bitmap.width, 1);
    const dark = Array.from({length: width}, (_, i) => data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]! < 420 ? i : -1).filter(i => i >= 0);
    return dark.length ? dark.at(-1)! - dark[0]! + 1 : 0;
  }, [...shot]);
}

// Owner direction (23 December): the icons, highlight and bar stay as they were. Only a press or slide magnifies.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`at rest the ${colorScheme} dock looks the same with drawn glass as without`, async ({page, context}) => {
    test.slow();
    const look = async (tab: Page) => {
      await tab.emulateMedia({colorScheme});
      await tab.setViewportSize({width: 390, height: 844});
      await tab.goto('/#templates');
      const dock = tab.getByRole('navigation', {name: 'Primary'});
      await expect(dock).toBeVisible();
      return dock;
    };
    const plain = await context.newPage();
    const before = (await (await look(plain)).boundingBox())!;
    await graphicsChip(page);
    const after = (await (await look(page)).boundingBox())!;
    await drawn(page, '.dock-lens');
    expect(after).toEqual(before);
    const different = async () => {
      const shots = await Promise.all([plain, page].map(tab => tab.screenshot({clip: before, animations: 'disabled'})));
      return page.evaluate(async ([a, b]) => {
        const read = async (bytes: number[]) => {
          const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], {type: 'image/png'}));
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
          context.drawImage(bitmap, 0, 0);
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const [first, second] = [await read(a!), await read(b!)];
        let changed = 0;
        for (let i = 0; i < first.length; i += 4) {
          if (Math.max(...[0, 1, 2].map(c => Math.abs(first[i + c]! - second[i + c]!))) > 48) changed++;
        }
        return changed / (first.length / 4);
      }, shots.map(shot => [...shot]));
    };
    await expect.poll(different, {timeout: 10_000}).toBeLessThan(.01);
  });
}

// Owner direction (23 December): the dock magnifies like the iOS tab bar.
test('drawn as glass, a held lens magnifies the icon beneath it, follows the finger and settles', async ({page}) => {
  test.slow();
  await graphicsChip(page);
  await page.emulateMedia({colorScheme: 'light'});
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const dock = page.getByRole('navigation', {name: 'Primary'});
  await drawn(page, '.dock-lens');
  const middle = async (name: string) => {
    const box = (await dock.getByRole('button', {name}).boundingBox())!;
    return {x: box.x + box.width / 2, y: box.y + box.height / 2};
  };
  const invoices = await middle('Invoices');  // only its icon is dark: the stylesheet's pill isn't drawn into the glass
  await expect.poll(() => drawnWidth(page, invoices.x, invoices.y)).toBeGreaterThan(10);
  expect(await drawnWidth(page, invoices.x, invoices.y)).toBeLessThan(40);
  const [templates, clients] = [await middle('Templates'), await middle('Clients')];
  await expect.poll(() => drawnWidth(page, templates.x, templates.y)).toBeGreaterThan(10);
  const resting = await drawnWidth(page, templates.x, templates.y);
  await page.mouse.move(templates.x, templates.y);
  await page.mouse.down();
  await expect.poll(() => drawnWidth(page, templates.x, templates.y), {timeout: 10_000}).toBeGreaterThan(resting * 1.12);
  await page.mouse.move(clients.x, clients.y, {steps: 6});
  await expect.poll(() => drawnWidth(page, templates.x, templates.y), {timeout: 10_000}).toBeLessThanOrEqual(resting + 1);
  await page.mouse.up();
  await expect(dock.getByRole('button', {name: 'Clients'})).toHaveAttribute('aria-current', 'page');
  await expect(dock.getByRole('button')).toHaveCount(5);
});
