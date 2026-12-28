import {expect, test, type Page} from '@playwright/test';
import {emptyAccount} from './helpers';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:390,height:844}});
const owner = '11111111-1111-4111-8111-111111111111';
const user = {id:owner, email:'owner@example.test', aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{}};
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub:owner,aal:'aal1',exp:2147483647})).toString('base64url'),'fixture'].join('.');
async function auth(page: Page) {
  // Exercise the subscribed walkthrough with server-verified plan responses.
  await page.context().route('**/api/v1/capabilities',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),verified_identity:true,premium_designs:true}});
  });
  await emptyAccount(page);
  await page.context().route('https://vayad-fixture.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/token' || path === '/auth/v1/verify') return route.fulfill({json:{
      access_token:token,refresh_token:'fixture',expires_in:3600,token_type:'bearer',user}});
    if (path === '/rest/v1/rpc/account_deletion_status') return route.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
    if (path === '/auth/v1/user') return route.fulfill({json:user});
    if (path === '/auth/v1/logout') return route.fulfill({status:503,json:{message:'Unavailable'}});
    return route.fulfill({json:path.startsWith('/rest/')?[]:{}});
  });
}
async function login(page:Page) {
  await auth(page);
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByRole('radio',{name:/personal use/})).toBeVisible();
}

test('no account can enter by URL or request fixture data', async ({page})=>{
  const requests:string[]=[];
  page.on('request',r=>{if(r.url().includes('/api/v1/')) requests.push(r.url());});
  for(const hash of ['#signin','#clients','#settings','#invoices/new','#welcome','#automation','#home']){
    await page.goto('/'+hash);
    await expect(page.getByRole('heading',{name:'Sign in to Vayad'})).toBeVisible();
    await expect(page.locator('.bottom,.app-header,.onboarding')).toHaveCount(0);
    await expect(page.getByText(/guest|Horizon|sample draft/i)).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});

test('logout clears private state across tabs even if revocation fails',async ({page})=>{
  await login(page);
  await page.getByText('Skip for now').click();
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Invoices'}).click();
  await expect(page).toHaveURL(/#invoices$/);
  const tab=await page.context().newPage();
  await tab.goto('http://127.0.0.1:4174/#clients');
  await tab.getByText('Skip for now').click();
  await expect(tab.locator('.app-header')).toBeVisible();
  await page.evaluate(id=>localStorage.setItem('vayad.profile.'+id,'private'),owner);
  await page.locator('.profile').click();
  await page.getByRole('button',{name:'Log out'}).click();
  for(const p of [page,tab]){
    await expect(p.getByLabel('Email address')).toBeVisible();
    await expect(p.locator('.app-header')).toHaveCount(0);
  }
  expect(await page.evaluate(id=>localStorage.getItem('vayad.profile.'+id),owner)).toBeNull();
  await page.reload();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Email address')).toBeVisible();
});

test('Apple uses PKCE and validates the account before opening setup', async ({page})=>{
  await auth(page);
  await page.route('**/auth/v1/authorize?**', route=>route.fulfill({contentType:'text/html',body:'Provider'}));
  await page.goto('/#signin');
  const request=page.waitForRequest('**/auth/v1/authorize?**');
  await page.getByRole('button',{name:'Continue with Apple'}).click();
  const url=new URL((await request).url());
  expect(url.searchParams.get('provider')).toBe('apple');
  expect(url.searchParams.get('redirect_to')).toBe('http://127.0.0.1:4174/');
  expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
  expect(url.searchParams.get('scopes')).toContain('email');
  await page.waitForURL('**/auth/v1/authorize?**');
  const exchange=page.waitForRequest('**/auth/v1/token?**');
  await page.goto('/?code=one-use');
  expect((await exchange).postDataJSON()).toMatchObject({auth_code:'one-use',code_verifier:expect.any(String)});
  await expect(page.getByText('Skip for now')).toBeVisible();
  expect(page.url()).not.toContain('one-use');
});

test('a canceled provider return is scrubbed and offers recovery', async ({page})=>{
  await page.goto('/?error=access_denied&error_description=private&state=opaque');
  await expect(page.getByRole('alert')).toContainText('email code');
  expect(page.url()).not.toContain('private');
  await expect(page.getByLabel('Email address')).toBeEditable();
});

test('a narrated personal walkthrough advances only on the real actions',async ({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'speechSynthesis',{value:{
      speak:(u:SpeechSynthesisUtterance)=>document.documentElement.dataset.spoken=u.text, cancel:()=>{}
    }});
  });
  await login(page);
  await page.getByRole('button',{name:'Read steps aloud'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-spoken',/personal/i);
  await page.getByRole('radio',{name:/personal use/}).click();
  const next=page.getByRole('button',{name:'Continue',exact:true});
  await next.click();
  await expect(page.locator('html')).toHaveAttribute('data-spoken',/name/i);
  await page.getByLabel('Your name').fill('Workspace owner');
  await page.getByRole('button',{name:'Use name'}).click();
  for(const step of ['contact','payment','design']){
    await next.click();
    await expect(page.locator('.onboarding')).toHaveAttribute('data-step',step);
  }
  await page.getByRole('button',{name:'Use this design'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-spoken',/Start invoicing/);
  await page.getByRole('button',{name:'Start invoicing'}).click();
  await expect(page.locator('.app-header')).toBeVisible();
});

test('an invalid restored session never displays private data', async ({page})=>{
  await login(page);
  await page.getByText('Skip for now').click();
  await page.route('**/auth/v1/user',route=>route.fulfill({status:401,json:{message:'Expired'}}));
  const calls:string[]=[];
  page.on('request',request=>{ if (request.url().includes('/rest/v1/')) calls.push(request.url()); });
  await page.evaluate(()=>history.replaceState(null,'','#clients'));
  await page.reload();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('logout clears the last unsaved editor change',async ({page})=>{
  await login(page);
  await page.getByText('Skip for now').click();
  await page.getByRole('button',{name:'New invoice',exact:true}).first().click();
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  await page.getByLabel('Description 1').fill('Private work');
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.getByRole('banner').getByRole('button',{name:/^Back to/}).click();
  await page.locator('.profile').click();
  await page.getByRole('button',{name:'Log out'}).click();
  await page.getByRole('button',{name:'Log out and clear'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.reload();
  expect(await page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),owner)).toBeNull();
});

test('a pending authenticator never announces success or exposes the workspace', async ({page})=>{
  await auth(page);
  const factors = [{id:'22222222-2222-4222-8222-222222222222',factor_type:'totp',status:'verified'}];
  await page.route('**/auth/v1/user', r=>r.fulfill({json:{...user,factors}}));
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  await expect(page.locator('.signin-celebration,.app-header,.onboarding')).toHaveCount(0);
  await page.getByRole('button',{name:'Sign out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
});

test('an unreachable identity service keeps private data locked with a usable exit',async ({page})=>{
  await auth(page);
  await page.route('**/auth/v1/user',r=>r.fulfill({status:503,json:{message:'Unavailable'}}));
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByRole('alert')).toContainText('verify your session');
  await expect(page.locator('.signin-celebration,.app-header,.onboarding')).toHaveCount(0);
  await page.getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
});

test('clients are added on their own page: validated, retried without duplicates, and kept after an error',async ({page})=>{
  await login(page);
  await page.getByText('Skip for now').click();
  let writes=0;
  const ids:string[]=[];
  await page.route('**/rest/v1/workspace_clients*', r=>{
    if(r.request().method()!=='POST') return r.fulfill({json:[]});
    writes++;
    ids.push((r.request().postDataJSON() as {id:string}).id);
    return r.fulfill({status:503,json:{message:'Unavailable'}});
  });
  await page.goto('/#clients');
  await page.getByRole('button',{name:'Add client'}).first().click();
  const sheet=page.getByRole('dialog',{name:'Add client'});
  await sheet.getByLabel('Client name').fill('New client');
  await sheet.getByLabel('Email address').fill('incorrect');
  const save=sheet.getByRole('button',{name:'Save client'});
  await save.click();
  await expect(sheet.getByLabel('Email address')).toBeFocused();
  expect(writes).toBe(0);
  await sheet.getByLabel('Email address').fill('client@example.test');
  await save.click();
  await expect(sheet.getByRole('alert')).toContainText('Could not save');
  await save.click();
  await expect.poll(()=>writes).toBeGreaterThanOrEqual(2);
  await expect(sheet.getByRole('alert')).toContainText('Could not save');
  expect(new Set(ids).size).toBe(1);
  await expect(sheet.getByLabel('Client name')).toHaveValue('New client');
});

test('a successful retry and logout do not replay a previous provider denial', async ({page})=>{
  await auth(page);
  await page.goto('/?error=access_denied');
  await expect(page.getByRole('alert')).toContainText('denied or canceled');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await expect(page.getByLabel('Sign-in code')).toBeEditable();
  await expect(page.getByText(/denied or canceled/)).toHaveCount(0);
  await page.getByLabel('Sign-in code').fill('123456');
  await page.getByText('Skip for now').click();
  await expect(page.getByText(/denied or canceled/)).toHaveCount(0);
  await page.locator('.profile').click();
  await page.getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page.getByText(/denied or canceled/)).toHaveCount(0);
});
