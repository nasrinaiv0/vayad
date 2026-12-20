import {expect, test} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce',colorScheme:'dark'});

test('Settings groups secondary controls without hiding legal and account actions',async ({page})=>{
  await page.goto('/#settings');
  const index=page.locator('.settings-index');
  await expect(index.getByRole('button',{name:'Appearance',exact:true})).toBeVisible();
  expect(await index.locator('button.grouped-row').count()).toBeLessThanOrEqual(11);
  for(const name of ['Terms of Service','Privacy Policy','Data retention policy']){
    await expect(index.getByRole('button',{name,exact:true})).toHaveCount(1);
  }
  await index.getByRole('button',{name:'Automation & AI',exact:true}).click();
  for(const name of ['Recurring invoices','Automated reminders','Automation history','AI preferences']){
    await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
  }
  await page.getByRole('button',{name:'Back to settings'}).click();
  await index.getByRole('button',{name:'Privacy & security',exact:true}).click();
  for(const name of [/Two-factor authentication/,/Active sessions/,/Delete account/i]){
    await expect(page.getByRole('button',{name})).toBeVisible();
  }
  await expect(page.getByText(/Requires the mobile app/)).toHaveCount(0);
});

test('a device user can set a sender, read every policy and reach support without an account',async ({page})=>{
  await page.goto('/#local/settings');
  await expect(page.getByRole('button',{name:/Profile|plan|connected|sign in|delete account/i})).toHaveCount(0);
  await page.getByRole('button',{name:'Invoice defaults',exact:true}).click();
  await page.getByLabel('Draft sender name').fill('Studio North');
  await page.getByRole('button',{name:'Save sender name'}).click();
  await expect(page.getByText('Draft sender name saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Draft sender name')).toHaveValue('Studio North');
  await expect(page.getByText('Choose a PNG logo')).toHaveCount(0);
  await page.goto('/#local/settings/help-about');
  await expect(page.locator('a[href="mailto:support@nasrinai.com"]')).toHaveCount(1);
  await page.getByRole('button',{name:'Data retention policy',exact:true}).click();
  await expect(page).toHaveURL(/#local\/settings\/retention$/);
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('payment providers have one destination and no fictitious pending applications', async ({page})=>{
  await page.goto('/#settings/methods');
  await expect(page.getByRole('heading',{level:1,name:'Connected Accounts'})).toBeVisible();
  await expect(page.getByRole('heading',{level:2,name:'Payment methods'})).toBeFocused();
  await expect(page.getByText('PayMongo',{exact:true})).toHaveCount(1);
  await expect(page.getByText('Pending',{exact:true})).toHaveCount(0);
  await page.goto('/#settings/invoice-defaults');
  await expect(page.getByRole('heading',{level:1,name:'Invoice defaults'})).toBeVisible();
  await expect(page.getByText('PayMongo',{exact:true})).toHaveCount(0);
  await expect(page.getByText(/atomically on the server/)).toHaveCount(0);
});

test('business type and category show their full selection on a narrow phone',async ({page})=>{
  await page.addInitScript(()=>localStorage.setItem('vayad.preferences',JSON.stringify({textSize:'larger',intro:false})));
  await page.goto('/#welcome');
  await page.getByRole('radio',{name:/For a business/}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByLabel('Category').selectOption('creative');
  await page.getByLabel('Business type').selectOption('Corporation');
  for(const width of [320,375,390,430,768]){
    await page.setViewportSize({width,height:720});
    for(const label of ['Category','Business type']){
      const fits=await page.getByRole('combobox',{name:label,exact:true}).evaluate((select:HTMLSelectElement)=>{
        const style=getComputedStyle(select);
        const canvas=document.createElement('canvas').getContext('2d')!;
        canvas.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
        const space=select.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-18;
        return canvas.measureText(select.selectedOptions[0]!.text).width<=space;
      });
      expect(fits,label+' at '+width).toBe(true);
    }
    expect(await noHorizontalOverflow(page)).toBe(true);
  }
});
