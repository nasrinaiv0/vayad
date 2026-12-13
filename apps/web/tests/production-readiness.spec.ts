import {test, expect} from '@playwright/test';

test('a screen whose code fails to load shows a recoverable message instead of a blank page', async ({page}) => {
  await page.goto('/#home');
  await expect(page.getByRole('main')).toBeVisible();
  await page.route('**/features/help/Help.tsx*', route => route.abort());
  await page.evaluate(() => { location.hash = '#help'; });
  const failure = page.getByRole('alert').filter({hasText: 'This didn’t load'});
  await expect(failure).toBeVisible();
  await expect(failure.getByRole('button', {name: 'Reload'})).toBeVisible();
  await page.unroute('**/features/help/Help.tsx*');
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
