import {test, expect} from '@playwright/test';
import {emptyAccount, settled} from './helpers';
import AxeBuilder from '@axe-core/playwright';
import {updatedOn} from '../src/components/ui/readingText';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:320,height:568}});

test('public policies, deletion and support work without script, provider, login or cookies',async({browser})=>{
  const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:568}});
  const page=await context.newPage();
  const calls:string[]=[];
  page.on('request',r=>{if(new URL(r.url()).host!=='127.0.0.1:4174' || r.url().includes('/api/'))calls.push(r.url());});
  for (const [path,title] of [['privacy','Privacy Policy'],['terms','Terms of Service'],['retention','Data retention policy'],
    ['support','Vayad support'],['delete-account','Delete your Vayad account']] as const) {
    const response=await page.goto('http://127.0.0.1:4174/'+path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading',{level:1,name:title})).toBeVisible();
    await expect(page.locator('main')).toContainText('NasrinAI');
    await expect(page.locator('a[href="mailto:support@nasrinai.com"]').first()).toBeVisible();
    await expect(page.locator('script')).toHaveCount(0);
    const mark=page.locator('.reader-brand svg');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(mark.locator('rect')).toHaveCount(0);
    await expect(mark.locator('path').first()).toHaveCSS('fill', 'rgb(209, 185, 57)');
    // One flat surface in light and dark, like the app: no drawn sky behind the words.
    await expect(page.locator('body')).toHaveCSS('background-image','none');
    if(path==='support') {
      const answer=page.locator('details').filter({hasText:'How do I use a template?'});
      await expect(answer.getByRole('link',{name:'Sign in to view templates'})).toBeHidden();
      await answer.locator('summary').click();
      await expect(answer.getByRole('link',{name:'Sign in to view templates'})).toHaveAttribute('href','/#templates');
      expect(await page.getByRole('heading',{level:2}).allTextContents()).toEqual(['Start','Invoices','Payments','Templates','Automation','Aries','Account & privacy']);
    }
    if(path==='delete-account'){
      await expect(page.locator('a[href="/#settings/delete"]')).toBeVisible();
      await expect(page.locator('a[href="/#local/settings/data"]')).toBeVisible();
    }
  }
  expect(await context.cookies()).toEqual([]);
  expect(calls).toEqual([]);
  await context.close();
});

test('the public notice matches the API version and all five pages support keyboard navigation',async({page,request})=>{
  for(const [path,id] of [['privacy','privacy-policy'],['terms','terms-of-service'],['retention','retention'],
    ['support',''],['delete-account','']] as const){
    await page.goto('/'+path);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link',{name:'Skip to content'})).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
    if(id) {
      const document=await (await request.get('/api/v1/settings/policies/'+id)).json();
      await expect(page.locator('main')).toContainText(document.version);
      await expect(page.locator('main')).toContainText(updatedOn(document.version));
      for(const part of document.sections)await expect(page.locator('main')).toContainText(part.body);
    }
    await page.addStyleTag({content:'html {font-size:150%!important}'});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await settled(page);
    const results=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    expect(results.violations.map(v=>[v.id,v.nodes[0]?.target])).toEqual([]);
  }
});

for (const retry of [false, true]) test('deletion link verifies only an existing account' + (retry ? ' after a rejected identity' : ''), async({page})=>{
  const uid='11111111-1111-4111-8111-111111111111';
  const user={id:uid,email:'person@example.test',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}};
  const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:uid,aal:'aal1',exp:2147483647})).toString('base64url'),'fixture'].join('.');
  let writes=0, checks=0;
  const workspaceRequests:string[]=[];
  await page.route('**/api/v1/**',route=>{
    workspaceRequests.push(new URL(route.request().url()).pathname);
    return route.fulfill({status:503,json:{}});
  });
  await page.addInitScript(()=>{
    localStorage.setItem('vayad.accountSlots.v1',JSON.stringify({salt:'fixture',ids:['a'.repeat(64)]}));
  });
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**',route=>{
    const req=route.request(), path=new URL(req.url()).pathname;
    if(path==='/auth/v1/otp') {
      expect(req.postDataJSON().create_user).toBe(false);
      return route.fulfill({json:{}});
    }
    if(path==='/auth/v1/verify')return route.fulfill({json:{access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture',user}});
    if (path === '/rest/v1/rpc/account_deletion_status') return route.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
    if(path==='/auth/v1/user') {
      checks++;
      return route.fulfill({json:retry && checks === 1 ? {...user,is_anonymous:true} : user});
    }
    if(path==='/auth/v1/logout')return route.fulfill({status:204,body:''});
    if(path.endsWith('/privacy_intake_available'))return route.fulfill({json:true});
    if(path.endsWith('/privacy_requests') && req.method()==='POST') {
      expect(req.headers().authorization).toBe('Bearer '+token);
      expect(req.postDataJSON()).toEqual({kind:'account_deletion'});
      writes++;
      return route.fulfill({status:201,body:''});
    }
    if(path.endsWith('/read_privacy_requests'))return route.fulfill({json:writes ? [{id:'example-request',kind:'account_deletion',status:'received',created_at:'2026-12-25T00:00:00Z',due_on:'2099-01-24',on_hold:false}] : []});
    return route.fulfill({json:[]});
  });
  await page.goto('/delete-account');
  await page.locator('[href="/#settings/delete"]').click();
  const verify=async()=>{
    await expect(page).toHaveURL(/#settings\/delete$/);
    await expect(page.getByRole('heading',{name:'Verify your account'})).toBeVisible();
    await expect(page.getByText(/Signing in creates|Continue with Apple|Continue with Google/)).toHaveCount(0);
    await page.getByLabel('Email address').fill(user.email);
    await page.getByRole('button', {name:'Email me a sign-in code'}).click();
    await page.getByLabel('Sign-in code').fill('123456');
  };
  await verify();
  if (retry) {
    await expect(page.getByRole('alert')).toContainText('verify that account');
    await verify();
  }
  await expect(page.getByRole('heading',{name:'How will you use Vayad?'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Request account deletion'})).toBeEnabled();
  expect(writes).toBe(0);
  await page.getByRole('button',{name:'Request account deletion'}).click();
  await page.getByRole('button',{name:'Request deletion'}).click();
  await expect(page.getByText('We have your request.')).toBeVisible();
  expect(writes).toBe(1);
  expect(workspaceRequests).toEqual([]);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'))).toEqual(JSON.stringify({salt:'fixture',ids:['a'.repeat(64)]}));
  await expect(page.locator('.bill-to,.step-guide,.app-header')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Log out',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Back to deletion details'})).toHaveAttribute('href','/delete-account');
  await page.getByRole('button',{name:'Log out',exact:true}).click();
  await expect(page).toHaveURL(/#signin$/);
  await expect(page.getByRole('heading',{name:'Sign in to Vayad'})).toBeVisible();
});

test('deletion email failure offers a real recovery route without suggesting hidden providers',async({page})=>{
  await page.route('https://vayad-fixture.supabase.co/auth/v1/otp**',route=>
    route.fulfill({status:400,json:{error_code:'email_provider_disabled',message:'Disabled'}}));
  await page.goto('/#settings/delete');
  await page.getByLabel('Email address').fill('person@example.test');
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await expect(page.getByRole('alert')).toContainText('privacy team');
  await expect(page.getByRole('alert')).not.toContainText(/Apple|Google/);
  await expect(page.getByRole('link',{name:'Deletion help'})).toHaveAttribute('href','/delete-account');
});

test('the full license texts ship with the app', async ({request}) => {
  const response = await request.get('/third-party-notices.txt');
  expect(response.status()).toBe(200);
  const text = await response.text();
  for (const part of ['Copyright (c) Meta Platforms', 'SIL OPEN FONT LICENSE', 'Unicode', 'iso-codes', 'Apache License']) expect(text).toContain(part);
});
