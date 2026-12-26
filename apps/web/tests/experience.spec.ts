import {expect, test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import documents from '../../../contracts/policies/documents.json' with {type: 'json'};
import {updatedOn} from '../src/components/ui/readingText';
import {noHorizontalOverflow} from './helpers';

test('a guest can read policies during sign-in without losing their progress', async ({page}) => {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), demo_fixtures: false}});
  });
  await page.goto('/');
  await page.getByRole('button', {name:'Sign in',exact:true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await page.getByRole('button', {name: 'Privacy Policy'}).click();
  await expect(page.getByRole('dialog')).toContainText(updatedOn(documents['privacy-policy'].version));
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Email address')).toHaveValue('studio@example.test');
  await expect(page.getByText(/guest workspace/i)).toHaveCount(0);
});

test('the dock opens the group flow and restores focus after a cancelled change', async ({page}) => {
  await page.goto('/#home');
  const dock = page.getByRole('navigation', {name:'Primary'});
  await expect(dock).toBeVisible();
  expect(await dock.getByRole('button').evaluateAll(items => items.map(button => button.getAttribute('aria-label')))).toEqual(['Home','Invoices','Templates','Automation','Clients']);
  await dock.getByRole('button', {name:'Automation'}).click();
  await expect(page).toHaveURL(/#automation$/);
  const node = page.getByRole('button', {name:/^Details/});
  await node.focus();
  await node.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Time zone').selectOption('UTC');
  await dialog.getByRole('button', {name:'Cancel'}).click();
  await expect(node).toBeFocused();
  await expect(node).toContainText('Asia/Manila');
  await node.click();
  await dialog.getByLabel('Time zone').selectOption('UTC');
  await dialog.getByRole('button', {name:'Save changes'}).click();
  await expect(node).toContainText('UTC');
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
});

for (const theme of ['light','dark'] as const) {
  test('public pages, policies and Automation fit narrow screens in '+theme, async ({page}) => {
    await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    for (const hash of ['start','signin','settings/retention','automation']) {
      await page.goto('/#'+hash);
      await page.locator('main h1').first().waitFor();
      await page.waitForLoadState('networkidle');
      for (const [width,height] of [[320,568],[390,844],[430,932],[844,390],[834,1194],[1440,1024]] as const) {
        await page.setViewportSize({width,height});
        expect(await noHorizontalOverflow(page),hash+' '+width).toBeTruthy();
      }
      expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations,hash).toEqual([]);
    }
  });
}

test('motion preferences survive a reload and suppress transitions', async ({page})=>{
  await page.goto('/#settings/motion');
  await page.getByRole('switch',{name:'Reduce motion'}).click();
  await page.reload();
  await expect(page.getByRole('switch',{name:'Reduce motion'})).toBeChecked();
  await expect(page.getByRole('switch',{name:'Startup animation'})).toBeDisabled();
  await page.goto('/#clients');
  await expect(page.locator('.view')).toHaveCSS('animation-name','none');
});
