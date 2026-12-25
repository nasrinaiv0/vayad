import {test, expect} from '@playwright/test';

for (const theme of ['light', 'dark'] as const) {
  test('the original folded plane follows ' + theme + ' mode while the launcher stays white', async ({page, request}) => {
    await page.emulateMedia({colorScheme:theme, reducedMotion:'reduce'});
    await page.goto('/#signin');
    const logo = page.locator('.access-brand svg.brand-mark');
    await expect(logo).toBeVisible();
    await expect(logo).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(logo).toHaveAttribute('viewBox', '12 9 90 90');
    await expect(logo.locator('rect')).toHaveCount(0);
    await expect(logo.locator('path').first()).toHaveCSS('fill', 'rgb(209, 185, 57)');
    await expect(logo.locator('path').last()).toHaveCSS('fill', theme === 'light' ? 'rgb(0, 0, 0)' : 'rgb(246, 247, 250)');
    const icon = await page.locator('link[rel=icon][type="image/svg+xml"]').getAttribute('href');
    const data = await (await request.get(icon!)).text();
    expect(data).toContain('fill="#ffffff"');
    expect(data).toContain('fill="#000000"');
    expect(data).toContain('fill="#d1b939"');
    expect(data).toContain(await logo.locator('path').first().getAttribute('d'));
    const manifest = await (await request.get('/manifest.webmanifest')).json();
    expect(manifest.icons).toEqual(expect.arrayContaining(['any','maskable'].map(purpose =>
      expect.objectContaining({purpose, sizes:'512x512'}))));
  });
}

test('installed icons retain both wings inside the launcher crop', async ({page}) => {
  await page.goto('/#signin');
  const results = await page.evaluate(async () => {
    const {icons} = await (await fetch('/manifest.webmanifest')).json();
    const touch = document.querySelector<HTMLLinkElement>('link[rel=apple-touch-icon]')!;
    const sizes = [...icons, {src: touch.href, sizes: '180x180', purpose: 'any'}];
    return Promise.all(sizes.map(async ({src, sizes, purpose}) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      const n = canvas.width = canvas.height = image.naturalWidth;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, n, n).data;
      let black = 0, yellow = 0, radius = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (r === 0 && g === 0 && b === 0) black++;
        if (r === 209 && g === 185 && b === 57) yellow++;
        if (b !== undefined && b < 240) {
          const x = (i / 4) % n, y = Math.floor(i / 4 / n);
          radius = Math.max(radius, Math.hypot(x + .5 - n / 2, y + .5 - n / 2) / n);
        }
      }
      return {size: n + 'x' + image.naturalHeight, sizes, purpose, radius,
        corner: Array.from(pixels.subarray(0, 4)), black: black / n ** 2, yellow: yellow / n ** 2};
    }));
  });
  expect(results.length).toBeGreaterThanOrEqual(4);
  for (const icon of results) {
    expect(icon.size).toBe(icon.sizes);
    expect(icon.corner).toEqual([255, 255, 255, 255]);
    expect(icon.black).toBeGreaterThan(.11);
    expect(icon.yellow).toBeGreaterThan(.05);
    expect(icon.radius).toBeGreaterThan(icon.purpose === 'maskable' ? .35 : .43);
    expect(icon.radius).toBeLessThan(icon.purpose === 'maskable' ? .4 : .5);
  }
});

async function expectLoaded(image: import('@playwright/test').Locator) {
  await expect(image).toBeVisible({timeout: 3000});
  await expect.poll(() => image.evaluate(el => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0), {timeout: 5000}).toBe(true);
}

test('the assistant shows the fox artwork and the account panel uses the standalone plane', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  await page.getByLabel('Ask AI or create an invoice').fill('hello');
  const send = page.getByRole('button', {name: 'Send'});
  await expect(send.locator('svg')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(send).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await send.click();
  await page.getByRole('dialog').getByRole('button', {name: 'New chat'}).click();
  await expectLoaded(page.getByRole('dialog').locator('.chat-fox img'));
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: /Switch account/}).click();
  // The plane mark stands alone: an inline vector with no tile behind it and no outline.
  const mark = page.getByRole('dialog').getByRole('img', {name: 'Vayad', exact: true});
  await expect(mark).toBeVisible();
  expect(await mark.evaluate(el => el.tagName.toLowerCase() === 'svg' && el.querySelector('rect') === null)).toBe(true);
});

test('the header logo has no circle behind it and no border', async ({page}) => {
  // A workspace without an avatar falls back to the plane.
  await page.route('**/api/v1/demo/workspace', route => route.fulfill({status: 404, body: '{}'}));
  await page.goto('/#home');
  const avatar = page.locator('.profile-avatar.brand');
  await expect(avatar.locator('svg.brand-mark')).toBeVisible();
  const style = await avatar.evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.borderTopWidth, s.boxShadow]; });
  expect(style).toEqual(['rgba(0, 0, 0, 0)', '0px', 'none']);
});
