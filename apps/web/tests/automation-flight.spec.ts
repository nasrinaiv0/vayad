import {expect, test} from '@playwright/test';

test('the plane lands over each automation step and flies back to the first', async ({page}) => {
  // Release reduced motion at a known clock time to follow the automatic loop from its first stop.
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.setViewportSize({width: 320, height: 640});
  await page.clock.install();
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill('studio@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const flight = page.locator('.automation-flight');
  const paper = flight.locator('.flight-paper path').first();
  await expect(paper).toBeAttached();
  await flight.scrollIntoViewIfNeeded();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await expect(flight.getByRole('button')).toHaveCount(0);
  const start = await paper.getAttribute('d');
  await page.clock.runFor(500);
  expect(await paper.getAttribute('d')).toBe(start);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await expect.poll(()=>page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);

  for (const [name, duration] of [
    ['Schedule', 64], ['Invoice template', 2050], ['Client', 2600],
    ['Email preview', 2050], ['Schedule', 3450],
  ] as const) {
    await page.clock.runFor(duration);
    const active = flight.locator('li[data-active=true]');
    await expect(active).toHaveText(name);
    const icon = await active.locator('span').boundingBox();
    const plane = await flight.locator('.flight-paper').evaluate(svg => {
      const bounds = Array.from(svg.querySelectorAll('path'), face => face.getBoundingClientRect());
      return (Math.min(...bounds.map(r => r.left)) + Math.max(...bounds.map(r => r.right))) / 2;
    });
    expect(Math.abs(plane - (icon!.x + icon!.width / 2))).toBeLessThan(6);
  }
});

test('an unavailable animation bundle leaves code entry and the workflow explanation usable', async ({page}) => {
  const flightModule = /\/threeFlight(?:\.ts|-[\w-]+\.js)(?:\?.*)?$/;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(flightModule, async route => { await held; await route.abort(); });
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill('studio@example.test');
  const requested = page.waitForRequest(flightModule);
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const code = page.getByLabel('Sign-in code');
  try {
    await requested;
    await code.fill('123');
    await expect(code).toHaveValue('123');
  } finally { release(); }
  const flight = page.locator('.automation-flight');
  await expect(flight.getByRole('button')).toHaveCount(0);
  await expect(flight.getByRole('listitem')).toHaveText(['Schedule', 'Invoice template', 'Client', 'Email preview']);
  await expect(code).toHaveValue('123');
  await expect(code).toBeEditable();
  await page.getByRole('button', {name: 'Use a different email'}).click();
  await expect(page.getByLabel('Email address')).toBeFocused();
});
