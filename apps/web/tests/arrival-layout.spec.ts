import {expect, test} from '@playwright/test';

test('larger text fits the public pages, sample sheet and email code step', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({textSize: 'larger', intro: false})));
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  const sizes = [[320, 568], [844, 390], [1440, 1024]] as const;
  const checkWidth = async () => {
    const overflow = await page.locator('main').evaluate(main => [main, ...main.querySelectorAll('.arrival, .arrival-head, .access-panel, .signin-step, .otp-step, .automation-flight, .sample-sheet')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    expect(overflow).toEqual([]);
  };

  await page.goto('/#start');
  await page.locator('.sample-sheet').waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkWidth();
    const mascot = await page.locator('.sample-art img').boundingBox();
    const sheet = await page.locator('.sample-sheet').boundingBox();
    expect(mascot!.x + mascot!.width).toBeLessThanOrEqual(sheet!.x);
    expect(await page.locator('.sample-sheet').evaluate(sheet => sheet.scrollHeight <= sheet.clientHeight + 1)).toBe(true);
  }

  await page.getByRole('link', {name: 'Sign in', exact: true}).click();
  const email = page.getByLabel('Email address');
  await email.waitFor();
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkWidth();
    const mascot = await page.locator('.access-aries').boundingBox();
    const card = await page.locator('.access-panel').boundingBox();
    expect(mascot!.y).toBeGreaterThanOrEqual(card!.y);
  }
  await page.setViewportSize({width:1024, height:600});
  const scene = await page.locator('.access-art').boundingBox();
  const sky = await page.locator('.access-sky').boundingBox();
  expect(sky!.width).toBeGreaterThan(scene!.width * .6);
  expect(sky!.width).toBeLessThanOrEqual(scene!.width);
  await email.fill('long-studio-name-for-a-compact-screen@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123');
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkWidth();
    await page.getByRole('link', {name: 'Continue as a guest'}).scrollIntoViewIfNeeded();
    await expect(page.getByRole('link', {name: 'Continue as a guest'})).toBeInViewport({ratio: 1});
  }
});

// Owner direction (14 December): the public page is one screen. Nothing scrolls at default text size.
for (const [width, height] of [[320, 568], [390, 664], [430, 764], [844, 390], [834, 1112], [1280, 720], [1440, 900]] as const) {
  test(`the public page fits one screen at ${width}×${height}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.route('**/api/v1/demo/workspace', route => route.fulfill({status: 404, body: '{}'}));
    await page.goto('/#start');
    await page.locator('.sample-sheet').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.locator('main').evaluate(main => ({y: main.scrollHeight - main.clientHeight, x: document.documentElement.scrollWidth - innerWidth}));
    expect(overflow).toEqual({y: 0, x: 0});
    for (const name of ['Create an invoice', 'Browse templates', 'Open guest workspace', 'Privacy Policy']) {
      await expect(page.getByRole(name === 'Create an invoice' || name === 'Privacy Policy' ? 'button' : 'link', {name, exact: true})).toBeInViewport({ratio: 1});
    }
    await expect(page.locator('.sample-sheet')).toBeInViewport({ratio: 1});
  });
}
