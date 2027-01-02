import {expect, test} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {noHorizontalOverflow} from './helpers';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

test('policy switcher keeps a signed-out email intact and updates the dialog title', async ({page})=>{
  await page.goto('/#signin');
  const address=page.getByLabel('Email address');
  await address.fill('reviewer@example.test');
  await page.getByRole('button',{name:'Privacy Policy',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.getByRole('navigation',{name:'Policy documents'})).toBeVisible();
  await expect(dialog).toContainText('Nasrin Abubakar');
  await expect(dialog.getByRole('link',{name:'dpo@nasrinai.com'}).first()).toHaveAttribute('href','mailto:dpo@nasrinai.com');
  await dialog.getByRole('button',{name:'Terms',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Terms of Service'})).toBeVisible();
  await dialog.getByRole('button',{name:'Retention',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Data retention policy'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(address).toHaveValue('reviewer@example.test');
});

for(const colorScheme of ['light','dark'] as const) {
  test('public policies use numbered sections and accessible navigation in '+colorScheme,async({page})=>{
    await page.emulateMedia({colorScheme});
    await page.addInitScript(()=>localStorage.setItem('vayad.preferences',JSON.stringify({textSize:'larger',intro:false})));
    await page.setViewportSize({width:320,height:640});
    await page.route('**/api/v1/settings/policies/**',route=>route.abort());
    await page.goto('/#signin');
    await page.getByRole('button',{name:'Privacy Policy',exact:true}).click();
    await expect(page.locator('.policy-reader')).toContainText('dpo@nasrinai.com');
    await expect(page.locator('.policy-reader')).not.toContainText('Postal contact');
    await expect(page.locator('.policy-reader .reader-number').first()).toHaveText('1.');
    expect(await noHorizontalOverflow(page)).toBe(true);
    await page.getByRole('button',{name:'Retention',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Data retention policy'})).toBeVisible();
    await expect(page.locator('.policy-reader')).toContainText('Backup');
    await expect(page.locator('.reader-tabs [aria-current="page"]')).toHaveText('Retention');
    const audit = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    expect(audit.violations.map(v=>[v.id,v.nodes[0]?.target])).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Email address')).toBeEditable();
  });
}

test('help answers name available actions and contact support directly', async ({page})=>{
  await page.goto('/#help');
  await expect(page.getByRole('heading',{level:1,name:'Help Center'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Where do I start?'})).toBeVisible();
  await page.getByRole('searchbox',{name:'Search help'}).fill('sign in');
  await expect(page.locator('.help')).toContainText('code');
  await expect(page.locator('.help')).not.toContainText('Email and password today');
  await expect(page.getByRole('link',{name:'Account, billing or privacy'})).toHaveAttribute('href',/^mailto:support@nasrinai\.com\?/);
});

test('help answers stay closed until asked, by topic, and one match opens by itself', async ({page})=>{
  await page.goto('/#settings/help');
  await expect(page.locator('.help').getByRole('heading',{level:2})).toHaveText(['Start','Invoices','Payments','Templates','Automation','Aries','Account & privacy','Contact us']);
  await expect(page.locator('.help details[open]')).toHaveCount(0);
  const answer=page.locator('.help details').filter({hasText:'How do I use a template?'});
  await answer.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(answer).toHaveAttribute('open','');
  await expect(answer.getByRole('button',{name:'Browse templates'})).toBeVisible();
  await page.getByRole('searchbox',{name:'Search help'}).fill('widgets siri');
  await expect(page.locator('.help details')).toHaveCount(1);
  await expect(page.locator('.help details[open]')).toHaveCount(1);
  await page.getByRole('searchbox',{name:'Search help'}).fill('zebra');
  await expect(page.getByRole('heading',{name:'No answers for “zebra”'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Account, billing or privacy'})).toBeVisible();
});

test('the public reader has the same contact links and a working no-script switcher',async ({browser})=>{
  const page=await browser.newPage({javaScriptEnabled:false,viewport:{width:360,height:780}});
  await page.goto('http://127.0.0.1:4174/privacy');
  await expect(page.getByRole('link',{name:'dpo@nasrinai.com'}).first()).toHaveAttribute('href','mailto:dpo@nasrinai.com');
  const nav=page.getByRole('navigation',{name:'Policy documents'});
  await nav.getByRole('link',{name:'Retention'}).click();
  await expect(page).toHaveURL(/\/retention$/);
  await expect(nav.locator('[aria-current=page]')).toHaveText('Retention');
  await page.close();
});

test('inside Help the only search box searches articles and Back returns to the correct Settings page',async({page})=>{
  await page.goto('/#settings/help-about');
  await page.getByRole('button',{name:'Open Help Center'}).click();
  await expect(page.getByRole('heading',{name:'Help Center',level:1})).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);
  await expect(page.locator('.bottom')).toBeHidden();
  await page.getByRole('searchbox').fill('invoices');
  await page.getByRole('button',{name:'Back to settings'}).click();
  await expect(page).toHaveURL(/#settings\/help-about$/);
});

test('cross-document navigation keeps the plan comparison as the return destination',async({page})=>{
  await page.goto('/#premium');
  await page.getByRole('button',{name:'Privacy',exact:true}).click();
  await page.getByRole('button',{name:'Terms',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'Back to premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
});

test('an old formatting link requires authentication before any capability lookup',async({page})=>{
  const calls:string[]=[];
  page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/')) calls.push(request.url());});
  await page.goto('/#local/settings/language-region');
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.app-header,.panel-body')).toHaveCount(0);
  expect(calls).toEqual([]);
});
