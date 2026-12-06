import {test,expect} from '@playwright/test';

test('find a workspace action and review the calculated amounts for every line',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Workspace actions'}).click({timeout:2500});
  await page.getByRole('searchbox',{name:'Find an action'}).fill('editor');
  await page.getByRole('button',{name:'Open invoice editor',exact:true}).click();
  await page.getByLabel('Quantity 1').fill('3');
  await page.getByLabel('Unit price 1').fill('9.25');
  await page.getByRole('button',{name:'Calculate draft'}).click();
  const detail=page.getByRole('region',{name:'Draft breakdown'});
  await expect(detail.locator('tbody').getByRole('cell',{name:'PHP 27.75'})).toBeVisible();
  await detail.getByRole('button',{name:'Share estimate'}).click();
  const share=page.getByRole('dialog',{name:'Share estimate'});
  await expect(share.getByLabel('Estimate text')).toHaveValue(/3 × PHP 9.25.*PHP 27.75/);
  await expect(share.getByRole('button',{name:'Print estimate'})).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(detail.getByRole('button',{name:'Share estimate'})).toBeFocused();
});

test('client directory explains how a guest can access private contacts',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Clients',exact:true}).click();
  await page.getByRole('button',{name:'Sign in to view clients'}).click({timeout:2500});
  await expect(page.getByRole('dialog').getByLabel('Email address')).toBeVisible();
});
