import {test, expect} from '@playwright/test';

test('a screen whose code fails to load shows a recoverable message instead of a blank page', async ({page}) => {
  // Block the Help screen's code from the first request, so no earlier fetch can satisfy it.
  let blocked = true;
  await page.route(url => url.pathname.includes('/features/help/'), route => blocked ? route.abort() : route.continue());
  await page.goto('/#home');
  await expect(page.getByRole('main')).toBeVisible();
  await page.evaluate(() => { location.hash = '#help'; });
  // CI runs in a loopback-only network namespace, where the browser reports itself offline and
  // the boundary correctly uses its offline wording.
  const failure = page.getByRole('alert').filter({hasText: /This didn’t load|You’re offline/});
  await expect(failure).toBeVisible();
  await expect(failure.getByRole('button', {name: 'Reload'})).toBeVisible();
  blocked = false;
  await failure.getByRole('button', {name: 'Reload'}).click();
  await expect(page.getByRole('heading', {level: 1}).first()).toBeVisible();
});

test('entering the app from the public page does not replay the intro or swallow a key', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: true})));
  await page.goto('/#start');
  await expect(page.locator('.intro, .intro-cover')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#home'; });
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.locator('.intro, .intro-cover')).toHaveCount(0);
  await page.locator('#composer-input').focus();
  await page.keyboard.type('a');
  await expect(page.locator('#composer-input')).toHaveValue('a');
});

for (const width of [320, 390, 834, 1440]) {
  test('the composer and the dock share one width at ' + width, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/#automation');
    const composer = await page.locator('.composer').boundingBox();
    const dock = await page.locator('.dock').boundingBox();
    expect(composer && dock).toBeTruthy();
    expect(Math.abs(composer!.width - dock!.width)).toBeLessThan(1);
    expect(Math.abs(composer!.x - dock!.x)).toBeLessThan(1);
  });
}

test('the app is installable and shares a proper link preview', async ({page, request}) => {
  await page.goto('/#home');
  for (const [selector, attr] of [['link[rel="manifest"]', 'href'], ['link[rel="apple-touch-icon"]', 'href'],
    ['meta[property="og:title"]', 'content'], ['meta[property="og:image"]', 'content'], ['meta[name="theme-color"]', 'content']] as const) {
    await expect(page.locator(selector).first()).toHaveAttribute(attr, /\S/);
  }
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({name: 'Vayad', display: 'standalone', start_url: '/#home'});
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /api/');
});
