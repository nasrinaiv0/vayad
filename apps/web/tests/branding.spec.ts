import {test, expect} from '@playwright/test';

async function expectLoaded(image: import('@playwright/test').Locator) {
  await expect(image).toBeVisible({timeout: 3000});
  await expect.poll(() => image.evaluate(el => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0), {timeout: 5000}).toBe(true);
}

test('the assistant shows the original Aries artwork and the account panel shows the app icon', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  await page.getByLabel('Ask AI or create an invoice').fill('hello');
  await page.getByRole('button', {name: 'Send'}).click();
  await expectLoaded(page.getByRole('dialog').getByRole('img', {name: 'Aries, a cream plush ram with golden horns and yellow scarf', exact: true}));
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: /Switch account/}).click();
  // The plane mark stands alone: an inline vector with no tile behind it and no outline.
  const mark = page.getByRole('dialog').getByRole('img', {name: 'Vayad', exact: true});
  await expect(mark).toBeVisible();
  expect(await mark.evaluate(el => el.tagName.toLowerCase() === 'svg' && el.querySelector('rect') === null)).toBe(true);
});

test('the header logo has no circle behind it and no border', async ({page}) => {
  // Without sample data the guest workspace shows the Vayad mark in the profile button, as in production.
  await page.route('**/api/v1/demo/workspace', route => route.fulfill({status: 404, body: '{}'}));
  await page.goto('/#home');
  const avatar = page.locator('.profile-avatar.brand');
  await expect(avatar.locator('svg.brand-mark')).toBeVisible();
  const style = await avatar.evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.borderTopWidth, s.boxShadow]; });
  expect(style).toEqual(['rgba(0, 0, 0, 0)', '0px', 'none']);
});
