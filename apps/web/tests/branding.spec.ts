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
  await expectLoaded(page.getByRole('dialog').getByRole('img', {name: 'Vayad app icon', exact: true}));
});
