import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {editLine, noHorizontalOverflow} from './helpers';

test('draft totals are calculated by the API and invalidated on editing', async ({page}) => {
  await page.goto('/#invoices/new');
  await expect(page.getByText('Saves on this device as you type')).toBeVisible();
  await editLine(page, 1, {quantity: '3', unit_price: '0.10'});
  await expect(page.getByTestId('quote-total')).toHaveText('₱0.30');
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  await page.getByLabel('Quantity 1').fill('4');
  await expect(page.getByRole('dialog').getByText('₱0.40')).toBeVisible();
  await page.getByRole('button', {name: 'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('₱0.40');
  await page.getByRole('button', {name: 'Add line item'}).click();
  await expect(page.getByRole('dialog', {name: 'Line item 2'})).toBeVisible();
  await page.getByRole('button', {name: 'Remove line 2'}).click();
  await expect(page.getByRole('button', {name: /^Edit line 2:/})).toHaveCount(0);
});

test('invalid amounts surface an accessible error instead of a total', async ({page}) => {
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  await page.getByLabel('Quantity 1').fill('0');
  await page.getByLabel('Quantity 1').blur();
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Write a number above 0.');
  await page.getByRole('button', {name: 'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await expect(page.getByRole('button', {name: 'Review', exact: true})).toBeDisabled();
});

for (const width of [320, 390, 834, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    test('responsive ' + width + ' ' + theme, async ({page}, info) => {
      await page.setViewportSize({width, height: width === 834 ? 1194 : width === 1440 ? 1024 : 844});
      await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
      await page.goto('/');
      await expect(page.getByRole('navigation', {name: 'Primary'}).getByRole('button')).toHaveCount(5);
      await expect(page.getByText('Total collected').first()).toBeVisible();
      expect(await noHorizontalOverflow(page)).toBeTruthy();
      const axe = () => new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect((await axe()).violations).toEqual([]);
      await page.screenshot({path: info.outputPath('home.png')});
      for (const hash of ['#invoices', '#clients', '#invoices/i48', '#clients/horizon', '#settings', '#help', '#invoices/new']) {
        await page.goto('/' + hash);
        await page.locator('main h1').first().waitFor();
        expect(await noHorizontalOverflow(page), hash).toBeTruthy();
        expect((await axe()).violations, hash).toEqual([]);
        await page.screenshot({path: info.outputPath(hash.slice(1).replace('/', '-') + '.png')});
      }
    });
  }
}
