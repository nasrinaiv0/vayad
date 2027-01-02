import {expect, test, type Page} from '@playwright/test';
import {emptyAccount} from './helpers';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:390,height:844}});
const owner = '11111111-1111-4111-8111-111111111111';
const user = {id:owner, email:'owner@example.test', aud:'authenticated',role:'authenticated',user_metadata:{},app_metadata:{}};
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub:owner,aal:'aal1',exp:2147483647})).toString('base64url'),'fixture'].join('.');
async function auth(page: Page) {
  // No paid grant or optional paged export is available.
  await page.context().route('**/api/v1/capabilities',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),verified_identity:true,premium_designs:false,draft_privacy_configured:false}});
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

test('Free accounts retain a bounded private export when paged export is unavailable', async ({page})=>{
  await auth(page);
  let downloads = 0;
  await page.route('**/rest/v1/rpc/export_personal_records',route=>{
    expect(route.request().headers().authorization).toBe('Bearer '+token);
    downloads++;
    if(downloads > 1) return route.fulfill({status:400,json:{code:'54000'}});
    return route.fulfill({json:{version:1,exported_at:'2026-12-19T12:00:00Z',drafts:[],clients:[],recurring_drafts:[],
      recurring_runs:[],privacy_requests:[],business_profile:null}});
  });
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill(user.email);
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123456');
  // An account with no sender can decline setup and still exercise its privacy rights.
  await page.getByRole('button',{name:'Skip for now'}).click();
  await expect(page.getByRole('button',{name:/Free.*Your account/})).toBeVisible();
  await page.goto('/#settings/data');
  const exportButton = page.getByRole('button',{name:'Download personal records'});
  await expect(exportButton).toBeVisible();
  const file = page.waitForEvent('download');
  await exportButton.click();
  expect((await file).suggestedFilename()).toBe('vayad-personal-records.json');
  await page.goto('/#settings/privacy');
  await exportButton.click();
  await expect(page.getByRole('status').filter({hasText:'too large to download here'})).toBeVisible();
  expect(downloads).toBe(2);
});
