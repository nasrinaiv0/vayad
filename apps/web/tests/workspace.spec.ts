import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('draft totals are calculated by the API and invalidated on editing', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'New draft'}).click();
  await page.getByLabel('Quantity 1').fill('3');
  await page.getByLabel('Unit price 1').fill('0.10');
  await page.getByRole('button',{name:'Calculate draft'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('PHP 0.30');
  await page.getByLabel('Quantity 1').fill('4');
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await page.getByRole('button',{name:'Calculate draft'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('PHP 0.40');
  await page.getByRole('button',{name:'Add line'}).click();
  await expect(page.getByLabel('Quantity 2')).toBeVisible();
  await page.getByRole('button',{name:'Remove line 2'}).click();
  await expect(page.getByLabel('Quantity 2')).toHaveCount(0);
  await expect(page.getByText('Draft preview only',{exact:true})).toBeVisible();
});

for (const width of [320,390,834,1440]) {
  for (const theme of ['light','dark'] as const) {
    test('responsive '+width+' '+theme, async ({page}, info) => {
      await page.setViewportSize({width,height:width===834?1194:width===1440?1024:844});
      await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
      await page.goto('/');
      await expect(page.getByRole('navigation',{name:'Primary'}).getByRole('button')).toHaveCount(4);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await page.screenshot({path:info.outputPath('home.png'),fullPage:true});
      await page.getByRole('button',{name:'New draft'}).click();
      await expect(page.getByRole('heading',{name:'Invoice draft'})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
      expect(results.violations).toEqual([]);
      await page.screenshot({path:info.outputPath('invoice.png'),fullPage:true});
      await page.getByRole('button',{name:'Calculate draft'}).click();
      const breakdown=page.getByRole('region',{name:'Draft breakdown'});
      await breakdown.scrollIntoViewIfNeeded();
      await page.screenshot({path:info.outputPath('estimate.png')});
      await page.getByRole('navigation').getByRole('button',{name:'Clients'}).click();
      await page.screenshot({path:info.outputPath('clients.png')});
      await page.getByRole('button',{name:'Workspace actions',exact:true}).click();
      await page.getByRole('button',{name:'Workspace help'}).click();
      await page.screenshot({path:info.outputPath('help.png')});
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Sign in to view clients'}).click();
      await page.screenshot({path:info.outputPath('account.png')});
    });
  }
}
