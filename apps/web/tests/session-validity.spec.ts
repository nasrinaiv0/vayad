import {test,expect} from '@playwright/test';
import {prepare, identity} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});

test('an anonymous provider response cannot create an invoice workspace or claim a device slot',async ({page})=>{
  const {login}=await prepare(page);
  const issued=page.waitForResponse('**/auth/v1/user');
  await page.route('**/auth/v1/user',route=>route.fulfill({json:{
    id:identity(1),is_anonymous:true,role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}
  }}));
  await login();
  await issued;
  await expect(page.getByRole('alert')).toContainText('verify that account');
  await expect(page.getByText('Code accepted')).toHaveCount(0);
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.step-guide,.app-header,.bill-to')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'))).toBeNull();
  expect((await page.context().cookies()).filter(c=>c.name.includes('auth-token'))).toHaveLength(0);
  await page.unroute('**/auth/v1/user');
  await login(2);
  await expect(page.getByText('Skip for now')).toBeVisible();
  await expect(page.getByText(/verify that account/)).toHaveCount(0);
});

test('an expired account cannot keep editing offline while the provider retries a refresh',async ({page})=>{
  await page.clock.install({time:new Date('2026-12-21T02:15:00Z')});
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  await page.route('**/auth/v1/token**',route=>route.fulfill({status:503,json:{message:'Unavailable'}}));
  await page.clock.fastForward(3_610_000);
  await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('verify your session');
  await expect(page.getByRole('button',{name:'Log out'})).toBeEnabled();
});

test('clearing cookies blocks navigation and pending device writes without waiting for a refresh',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#settings/invoice-defaults');
  await page.getByLabel('Draft sender name').fill('Pending sender');
  await page.context().clearCookies();
  await page.getByRole('button',{name:'Save sender name'}).click();
  expect(await page.evaluate(id=>localStorage.getItem('vayad.draft-sender.'+id),identity(1))).toBeNull();
  await page.evaluate(()=>{location.hash='#invoices/new';});
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
});

test('a cleared browser session locks the editor on foregrounding, including a queued save',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  await page.context().clearCookies();
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
});

for(const problem of ['rejected','malformed','damaged'] as const) {
  test('a '+problem+' Android vault read offers a reset and keeps public previews available',async ({page})=>{
    const state={reset:false};
    await page.exposeFunction('readVault',()=>{
      if(state.reset)return {value:null};
      if(problem==='rejected')throw new Error('Unavailable');
      if(problem==='malformed')return {value:42};
      return {value:'not a saved session'};
    });
    await page.exposeFunction('clearVault',()=>{state.reset=true;});
    await page.addInitScript(()=>{
      const VayadSecureSession={read:Reflect.get(window,'readVault'),write:async()=>{},clear:Reflect.get(window,'clearVault')};
      Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
    });
    await prepare(page);
    await expect(page.getByRole('alert')).toContainText('secure storage');
    await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
    await expect(page.getByLabel('Email address')).toHaveCount(0);
    expect(state.reset).toBe(false);
    await page.getByRole('button',{name:'Vayad home'}).click();
    await page.getByRole('button',{name:'Browse templates'}).click();
    await expect(page.getByRole('button',{name:/Standard Included/})).toBeVisible();
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('button',{name:'Reset saved sign-in'}).click();
    await page.getByRole('button',{name:'Cancel'}).click();
    expect(state.reset).toBe(false);
    await page.getByRole('button',{name:'Reset saved sign-in'}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Reset',exact:true}).click();
    await expect(page.getByLabel('Email address')).toBeEditable();
    expect(state.reset).toBe(true);
    expect((await page.context().cookies()).filter(c=>c.name.includes('auth-token'))).toHaveLength(0);
  });
}

test('upgrading Android drops old Vayad cookies without adopting them or removing other cookies',async ({page})=>{
  await page.context().addCookies(['sb-vayad-fixture-auth-token','sb-vayad-fixture-auth-token.0','sb-vayad-fixture-auth-token.1',
    'sb-vayad-fixture-auth-token-code-verifier','sb-another-app-auth-token','device-language'].map(name=>({
      name, value:'legacy', url:'http://127.0.0.1:4174/'
    })));
  await page.addInitScript(()=>{
    const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await prepare(page);
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect((await page.context().cookies()).map(c=>c.name).sort()).toEqual(['device-language','sb-another-app-auth-token']);
});

test('a successful refresh keeps the editor available beyond the previous expiry',async({page})=>{
  await page.clock.install({time:new Date('2026-12-21T02:15:00Z')});
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  const user={id:identity(1),role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}};
  const refreshed=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:user.id,aal:'aal1',exp:2147483647})).toString('base64url'),'new'].join('.');
  await page.route('**/auth/v1/token**',route=>route.fulfill({json:{
    user,access_token:refreshed,refresh_token:'next',token_type:'bearer',expires_in:3600,
  }}));
  const verified=page.waitForResponse(r=>r.url().endsWith('/auth/v1/user')&&r.request().headers().authorization==='Bearer '+refreshed);
  await page.clock.fastForward(3_550_000);
  await verified;
  await page.clock.fastForward(70_000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.bill-to')).toBeVisible();
  await expect(page.getByText(/verify your session/)).toHaveCount(0);
});

test('retrying a temporary Android vault failure preserves the saved session',async({page})=>{
  let value:string|null=null;
  let blocked=false;
  await page.exposeFunction('readSavedSignIn',()=>{
    if(blocked)throw new Error('Locked');
    return {value};
  });
  await page.exposeFunction('writeSavedSignIn',(update:{value:string})=>{value=update.value;});
  await page.exposeFunction('clearSavedSignIn',()=>{value=null;});
  await page.addInitScript(()=>{
    const VayadSecureSession={read:Reflect.get(window,'readSavedSignIn'),write:Reflect.get(window,'writeSavedSignIn'),clear:Reflect.get(window,'clearSavedSignIn')};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const saved=value;
  expect(saved).toBeTruthy();
  blocked=true;
  await page.goto('/#signin');
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('secure storage');
  expect(value).toEqual(saved);
  blocked=false;
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.app-header')).toBeVisible();
  expect(value).toEqual(saved);
});
