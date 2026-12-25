import {identity, prepare} from './sessionFixture';
import {expect, test} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce',colorScheme:'dark'});

// Owner direction, 25 December 2026: six clear sections in this order, with sign-in, deletion, help and
// every legal document one tap away.
const SECTIONS={
  Account:['Profile & plan'],
  Invoicing:['Business details & invoice design','Payment methods','Terms & policies','Invoice defaults','Connected accounts','Automation & AI'],
  Preferences:['Appearance','Language & region','Notifications'],
  'Sign-in & privacy':['Two-factor authentication','Signed-in devices','Privacy & security'],
  'Data & cloud':['Data & storage','Delete account'],
  'Help & legal':['Help Center','Support & about','Terms of Service','Privacy Policy','Data retention policy'],
};

test('Settings lists every section and setting in one order, each with a line that explains it',async ({page})=>{
  await page.goto('/#settings');
  const index=page.locator('.settings-index');
  await expect(index.getByRole('heading',{level:2})).toHaveText(Object.keys(SECTIONS));
  for(const [title,names] of Object.entries(SECTIONS)){
    const rows=index.getByRole('region',{name:title}).getByRole('button');
    await expect(rows).toHaveCount(names.length);
    for(const [at,name] of names.entries()){
      await expect(rows.nth(at)).toHaveAccessibleName(name);
      await expect(rows.nth(at)).toHaveAccessibleDescription(/\S/);
      expect((await rows.nth(at).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
  await index.getByRole('button',{name:'Automation & AI',exact:true}).click();
  for(const name of ['Recurring invoices','Automated reminders','Automation history']){
    await expect(page.getByRole('button',{name,exact:true})).toBeVisible();
  }
  await expect(page.getByRole('switch',{name:'AI answers in chat'})).toBeVisible();
  await page.getByRole('button',{name:'Back to settings'}).click();
  await index.getByRole('button',{name:'Privacy & security',exact:true}).click();
  await expect(page.getByRole('button',{name:'Delete account',exact:true})).toBeVisible();
});

test('everyday words find the setting, and a miss says what to try',async ({page})=>{
  await page.goto('/#settings');
  const search=page.getByRole('searchbox',{name:'Search settings'});
  for(const [words,row] of [['dark mode','Appearance'],['close my account','Delete account'],['how do I turn off sounds','Appearance'],
    ['lost phone','Signed-in devices'],['gcash','Payment methods'],['refund','Terms & policies'],['something is broken','Support & about'],
    ['download my data','Data & storage'],['password','Two-factor authentication']] as const){
    await search.fill(words);
    await expect(page.getByRole('button',{name:row,exact:true}),words).toBeVisible();
  }
  await search.fill('face id');
  await expect(page.getByRole('heading',{name:'No settings match “face id”'})).toBeVisible();
  await page.getByRole('button',{name:'Clear search',exact:true}).click();
  await expect(page.getByRole('heading',{level:2,name:'Account'})).toBeVisible();
});

test('payment methods are the owner’s own, and no page lists a provider that is not connected', async ({page})=>{
  await page.goto('/#settings/methods');
  await expect(page.getByRole('heading',{level:1,name:'Payment methods'})).toBeVisible();
  await expect(page.getByText('PayMongo')).toHaveCount(0);
  await page.goto('/#settings/connected');
  await expect(page.getByText('Vayad doesn’t collect payments.',{exact:false})).toBeVisible();
  await expect(page.getByText('PayMongo')).toHaveCount(0);
  await expect(page.getByText('Pending',{exact:true})).toHaveCount(0);
  await page.goto('/#settings/invoice-defaults');
  await expect(page.getByRole('heading',{level:1,name:'Invoice defaults'})).toBeVisible();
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

test.describe('verified account settings',()=>{
  test.use({baseURL:'http://127.0.0.1:4174'});
  test.beforeEach(async ({page})=>{
    const {login}=await prepare(page);
    await login();
    await page.getByText('Skip for now').click();
  });

  test('a Free account can set a sender, read every policy and reach public help',async ({page})=>{
    await page.goto('/#settings');
    await page.getByRole('button',{name:'Invoice defaults',exact:true}).click();
    await page.getByLabel('Draft sender name').fill('Studio North');
    await page.getByRole('button',{name:'Save sender name'}).click();
    await expect(page.getByText('Draft sender name saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Draft sender name')).toHaveValue('Studio North');
    await expect(page.getByText('Choose a PNG logo')).toHaveCount(0);
    await page.goto('/#settings/help-about');
    await expect(page.locator('a[href="mailto:support@nasrinai.com"]')).toHaveCount(1);
    await page.goto('/#settings/help');
    await expect(page.getByRole('link',{name:'Email support'})).toHaveAttribute('href',/^mailto:support@nasrinai\.com\?/);
    await page.goto('/#settings');
    await page.getByRole('button',{name:'Data retention policy',exact:true}).click();
    await expect(page).toHaveURL(/#settings\/retention$/);
    expect(await noHorizontalOverflow(page)).toBe(true);
  });

  test('a blocked storage read cannot produce an empty device export', async ({page})=>{
    let exported=false;
    page.on('download',()=>{exported=true;});
    await page.goto('/#settings/data');
    const download=page.getByRole('button',{name:'Export device data'});
    await expect(download).toBeVisible();
    await page.evaluate(id=>{
      const get=Storage.prototype.getItem;
      Storage.prototype.getItem=function(key){
        if(key==='vayad.contacts.'+id) throw new DOMException('Storage unavailable','SecurityError');
        return get.call(this,key);
      };
    },identity(1));
    await download.click();
    await expect(page.getByRole('alert')).toHaveText('Device data could not be read.');
    expect(exported).toBe(false);
  });
});

for(const problem of ['duplicate','wrong type','missing'] as const) {
  test('provider status fails safely on '+problem+' metadata', async ({page})=>{
    await page.route('**/api/v1/settings/status',async route=>{
      const response=await route.fetch();
      const body=await response.json();
      const provider=body.providers.find((p:{id:string})=>p.id==='gmail');
      if(problem==='duplicate') body.providers.push({...provider,connection_available:true});
      if(problem==='wrong type') provider.kind='payment';
      if(problem==='missing') body.providers.pop();
      await route.fulfill({response,json:body});
    });
    await page.goto('/#settings/connected');
    await expect(page.getByRole('alert')).toHaveText('Vayad couldn’t check its services. Your work is safe.');
    await expect(page.getByRole('button',{name:/Gmail/})).toHaveCount(0);
  });
}

test('the question mark opens the Help Center, and Back returns to the index', async ({page})=>{
  await page.goto('/#settings');
  await page.getByRole('button',{name:'Help',exact:true}).click();
  await expect(page.getByRole('heading',{level:1,name:'Help Center'})).toBeVisible();
  await page.getByRole('button',{name:'Back to settings'}).click();
  await expect(page.getByRole('heading',{level:1,name:'Settings'})).toBeVisible();
});

test('appearance shows one live invoice sample without example buttons',async ({page})=>{
  await page.goto('/#settings/appearance');
  const preview=page.getByRole('region',{name:'Live preview'});
  await expect(preview).toBeVisible();
  await expect(preview).not.toContainText('Primary action');
  await expect(preview).toContainText('Sample invoice');
  await page.getByRole('radio',{name:'Light'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
});
