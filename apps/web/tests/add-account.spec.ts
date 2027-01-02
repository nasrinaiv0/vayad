import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {settled} from './helpers';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:390,height:844}});
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const slots=(page:Page)=>page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'));
const panel=(page:Page)=>page.getByRole('dialog',{name:'Your account'});
const open=async(page:Page,paid=false)=>{
  const account=await prepare(page,paid);
  await account.login();
  await skipSetupToHome(page);
  await page.locator('.profile').click();
  await expect(panel(page)).toContainText('person1@example.test');
  return account;
};

for (const paid of [false,true]) test((paid?'Premium':'Free')+' can leave Add another account with Back before or after requesting a code',async({page})=>{
  const logouts:string[]=[];
  page.on('request',r=>{if(r.url().includes('/auth/v1/logout'))logouts.push(r.url());});
  await open(page,paid);
  const original=await slots(page);
  await button(page,'Add another account').click();
  const signIn=page.getByRole('dialog',{name:'Sign in to Vayad'});
  await expect(signIn).toBeVisible();
  for(const provider of ['Apple','Google'])await expect(button(page,'Continue with '+provider)).toBeVisible();
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(button(page,'Back')).toBeVisible();
  await settled(page);
  const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(axe.violations).toEqual([]);
  for(const width of [320,390,640]){
    await page.setViewportSize({width,height:700});
    expect(await signIn.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  await page.setViewportSize({width:390,height:844});
  await button(page,'Back').click();
  await expect(panel(page)).toContainText('person1@example.test');
  await button(page,'Add another account').click();
  await page.getByLabel('Email address').fill('person2@example.test');
  await button(page,'Email me a sign-in code').click();
  await expect(page.getByLabel('Sign-in code')).toBeVisible();
  expect(await page.evaluate(()=>window.vayadBack!())).toBe(true);
  await expect(panel(page)).toContainText('person1@example.test');
  expect(await slots(page)).toBe(original);
  expect(logouts).toEqual([]);
  await page.reload();
  await page.locator('.profile').click();
  await expect(panel(page)).toContainText('person1@example.test');
});

test('a wrong code or the current identity cannot sign out the active user',async({page})=>{
  await open(page);
  const original=await slots(page);
  await button(page,'Add another account').click();
  await page.route('**/auth/v1/verify',r=>r.fulfill({status:403,json:{code:'otp_expired'}}),{times:1});
  await page.getByLabel('Email address').fill('person1@example.test');
  await button(page,'Email me a sign-in code').click();
  await page.getByLabel('Sign-in code').fill('000001');
  await expect(page.getByText(/That code didn’t work/)).toBeVisible();
  await expect(page.getByLabel('Sign-in code')).toHaveValue('');
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByText(/already signed in/i)).toBeVisible();
  await button(page,'Back').click();
  await expect(panel(page)).toContainText('person1@example.test');
  expect(await slots(page)).toBe(original);
});

test('an unverified plan cannot take the current user’s spot',async({page})=>{
  const {login}=await open(page);
  const original=await slots(page);
  await button(page,'Add another account').click();
  await page.route('**/api/v1/capabilities',r=>r.fulfill({status:503,json:{}}));
  await login(2);
  await expect(page.getByText(/couldn’t check the new account/i)).toBeVisible();
  await button(page,'Back').click();
  await expect(panel(page)).toContainText('person1@example.test');
  expect(await slots(page)).toBe(original);
});

const candidateId='00000000-0000-4000-8000-000000000002';
function candidateGrant(aal='aal1',mfa=false){
  const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:candidateId,aal,exp:2147483647})).toString('base64url'),'fixture'].join('.');
  return {access_token:token,refresh_token:'candidate-only',token_type:'bearer',expires_in:3600,
    user:{id:candidateId,email:'person2@example.test',role:'authenticated',aud:'authenticated',user_metadata:{},app_metadata:{},
    factors:mfa?[{id:'fixture-factor',status:'verified',factor_type:'totp'}]:[]}};
}

async function secondIdentity(page:Page,mfa=false){
  const logouts:string[]=[];
  page.on('request',r=>{if(r.url().includes('/auth/v1/logout'))logouts.push(r.headers().authorization||'');});
  await page.route('**/auth/v1/user',r=>{
    const bearer=r.request().headers().authorization;
    if([candidateGrant().access_token,candidateGrant('aal2').access_token].some(value=>'Bearer '+value===bearer))
      return r.fulfill({json:candidateGrant('aal1',mfa).user});
    return r.fallback();
  });
  return logouts;
}

test('Back during code verification revokes only the late sign-in and leaves the current account open',async({page})=>{
  await open(page);
  const logouts=await secondIdentity(page);
  const original=await slots(page);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{ release=resolve; });
  await page.route('**/auth/v1/verify',async route=>{
    await pending;
    await route.fulfill({json:candidateGrant()});
  });
  await button(page,'Add another account').click();
  await page.getByLabel('Email address').fill('person2@example.test');
  await button(page,'Email me a sign-in code').click();
  const requested=page.waitForRequest('**/auth/v1/verify');
  await page.getByLabel('Sign-in code').fill('123456');
  await requested;
  await button(page,'Back').click();
  await expect(panel(page)).toContainText('person1@example.test');
  release();
  await expect.poll(()=>logouts).toEqual(['Bearer '+candidateGrant().access_token]);
  await expect(panel(page)).toContainText('person1@example.test');
  expect(await slots(page)).toBe(original);
  await page.reload();
  await page.locator('.profile').click();
  await expect(panel(page)).toContainText('person1@example.test');
});

test('web provider returns to the switch confirmation and the original login survives Cancel', async({page})=>{
  await open(page);
  const logouts=await secondIdentity(page);
  const original=await slots(page);
  const callback=page.url().split('#')[0]+'?code=single-use-code';
  await page.route('**/auth/v1/authorize?**',r=>{
    const url=new URL(r.request().url());
    expect(url.searchParams.get('provider')).toBe('google');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('prompt')).toBe('select_account');
    // WebKit's request interception cannot fulfill a 302. Navigate from the provider page.
    return r.fulfill({contentType:'text/html',body:'<!doctype html><script>location.replace('+JSON.stringify(callback)+')</script>'});
  });
  let exchanges=0;
  await page.route('**/auth/v1/token?grant_type=pkce',r=>{
    const request=r.request().postDataJSON();
    expect(request.auth_code).toEqual('single-use-code');
    expect(request.code_verifier.length).toBeGreaterThan(42);
    exchanges++;
    return r.fulfill({json:candidateGrant()});
  });
  await button(page,'Add another account').click();
  await button(page,'Continue with Google').click();
  await expect(page.getByRole('dialog',{name:'Switch account?'})).toContainText('person2@example.test');
  expect(exchanges).toBe(1);
  expect(await slots(page)).toBe(original);
  const persisted=await page.evaluate(()=>JSON.stringify([location.href,document.cookie,localStorage,sessionStorage]));
  for(const forbidden of ['single-use-code','candidate-only','vayad.add-account.pkce'])expect(persisted).not.toContain(forbidden);
  await button(page,'Cancel').click();
  await expect(panel(page)).toContainText('person1@example.test');
  await expect.poll(()=>logouts).toEqual(['Bearer '+candidateGrant().access_token]);
  await page.reload();
  await page.locator('.profile').click();
  await expect(panel(page)).toContainText('person1@example.test');
});

test('the new login completes its own MFA before it can replace the active session',async({page})=>{
  await open(page);
  await secondIdentity(page,true);
  const original=await slots(page);
  await page.route('**/auth/v1/verify',r=>r.fulfill({json:candidateGrant('aal1',true)}));
  await page.route('**/auth/v1/factors/fixture-factor/challenge',r=>r.fulfill({json:{id:'challenge',expires_at:2147483647}}));
  await page.route('**/auth/v1/factors/fixture-factor/verify',r=>{
    expect(r.request().headers().authorization).toBe('Bearer '+candidateGrant().access_token);
    return r.fulfill({json:candidateGrant('aal2',true)});
  });
  await button(page,'Add another account').click();
  await page.getByLabel('Email address').fill('person2@example.test');
  await button(page,'Email me a sign-in code').click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  await expect(button(page,'Switch account')).toHaveCount(0);
  expect(await slots(page)).toBe(original);
  await page.getByLabel('Authenticator code').fill('123456');
  await button(page,'Verify code').click();
  await expect(button(page,'Switch account')).toBeVisible();
  await button(page,'Switch account').click();
  await expect(button(page,'Skip for now')).toBeVisible();
  expect(await slots(page)).not.toBe(original);
});

test('Android Back cancels a pending Apple return and a later Google attempt can succeed', {tag:'@packaged'}, async({page})=>{
  await page.addInitScript(()=>{
    let value:string|null=null,reply:object={};
    const VayadSecureSession={read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},
      clear:async()=>{value=null;},openProvider:async({provider}:{provider:string})=>{
        reply={code:provider,verifier:'b'.repeat(43)};
        document.body.dataset.opened=provider;
      },cancelProvider:async()=>{},takeProvider:async()=>{const next=reply;reply={};return next;}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await open(page);
  await secondIdentity(page);
  const exchanges:string[]=[];
  await page.route('**/auth/v1/token?grant_type=pkce',r=>{
    exchanges.push(r.request().postDataJSON().auth_code);
    return r.fulfill({json:candidateGrant()});
  });
  await button(page,'Add another account').click();
  await button(page,'Continue with Apple').click();
  await expect(page.locator('body')).toHaveAttribute('data-opened','apple');
  await button(page,'Back').click();
  await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
  await expect(panel(page)).toContainText('person1@example.test');
  await button(page,'Add another account').click();
  await button(page,'Continue with Google').click();
  await expect(page.locator('body')).toHaveAttribute('data-opened','google');
  await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
  await expect(button(page,'Switch account')).toBeVisible();
  expect(exchanges).toEqual(['google']);
  await button(page,'Switch account').click();
  await skipSetupToHome(page);
  await page.locator('.profile').click();
  await expect(panel(page)).toContainText('person2@example.test');
});
