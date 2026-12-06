import {expect,test} from '@playwright/test';

test('header search and settings remain reachable at 320px and remember the selected theme',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.goto('/');
  const header=page.getByRole('banner');
  const search=header.getByRole('button',{name:'Search workspace'});
  await search.click({timeout:1500});
  const actions=page.getByRole('dialog',{name:'Workspace actions'});
  await expect(actions).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeFocused();
  const settings=header.getByRole('button',{name:'Settings'});
  await settings.click();
  const dialog=page.getByRole('dialog',{name:'Workspace settings'});
  await dialog.getByLabel('Theme').selectOption('dark');
  await dialog.getByRole('button',{name:'Close'}).click();
  await expect(settings).toBeFocused();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await settings.click();
  await expect(dialog.getByLabel('Theme')).toHaveValue('dark');
  await page.keyboard.press('Escape');
  expect(await header.evaluate(el=>el.getBoundingClientRect().right<=innerWidth)).toBe(true);
});

test('direct links, Back and Forward retain the draft and current dock selection',async({page})=>{
  await page.goto('/#invoices');
  const quantity=page.getByLabel('Quantity 1');
  await expect(quantity).toBeVisible({timeout:1500});
  await quantity.fill('3');
  const nav=page.getByRole('navigation',{name:'Primary'});
  await nav.getByRole('button',{name:'Home'}).click();
  await expect(page).toHaveURL(/#home$/);
  await page.goBack();
  await expect(quantity).toHaveValue('3');
  await expect(nav.getByRole('button',{name:'Invoices'})).toHaveAttribute('aria-current','page');
  await page.goForward();
  await expect(nav.getByRole('button',{name:'Home'})).toHaveAttribute('aria-current','page');
  await page.getByRole('button',{name:/Open invoice editor/}).click();
  await expect(quantity).toHaveValue('3');
  await page.reload();
  await expect(page.getByRole('heading',{name:'Invoice draft'})).toBeVisible();
});
