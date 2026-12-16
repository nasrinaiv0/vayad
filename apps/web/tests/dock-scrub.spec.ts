import {expect, test} from '@playwright/test';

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
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const home = page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Home'});
  const scale = () => home.locator('.dock-icon').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  const box = (await home.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(scale).toBeLessThan(.95);                       // pressed in
  await expect(page.locator('.dock')).toHaveAttribute('data-scrub', 'on');
  await expect.poll(scale).toBeGreaterThanOrEqual(1);               // released into the slide
  await page.mouse.up();
});
