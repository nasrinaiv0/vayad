import {expect, type Page} from '@playwright/test';
import {emptyAccount} from './helpers';

/** Setup may still have a pending Back. Wait for Home before testing a different bookmark. */
export async function skipSetupToHome(page: Page) {
  await page.getByText('Skip for now').click();
  await expect(page.getByRole('heading', {name: 'Home', level: 1, exact: true})).toBeVisible();
}

export const identity=(n:number)=>('00000000-0000-4000-8000-'+String(n).padStart(12,'0'));
export async function prepare(page:Page, paid=false, name='River Lane') {
  let number=1;
  const requests:string[]=[];
  await page.addInitScript(()=>localStorage.setItem('vayad.preferences', JSON.stringify({intro:false})));
  // Nothing is saved yet. invoiceBook.ts keeps some invoices.
  await emptyAccount(page);
  await page.context().route('https://vayad-fixture.supabase.co/**',async r=>{
    const path=new URL(r.request().url()).pathname;
    const id=identity(number);
    const user={id,email:'person'+number+'@example.test',role:'authenticated',aud:'authenticated',
      app_metadata:{premium:true},user_metadata:{display_name:name,premium:true}};
    const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:id,aal:'aal1',exp:2147483647})).toString('base64url'),'fixture'].join('.');
    if(path==='/auth/v1/verify')return r.fulfill({json:{user,access_token:token,refresh_token:'test',token_type:'bearer',expires_in:3600}});
    if (path === '/rest/v1/rpc/account_deletion_status') return r.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
    if(path==='/auth/v1/user')return r.fulfill({json:user});
    if(path==='/auth/v1/logout')return r.fulfill({status:204,body:''});
    // Every plan records which terms the person agreed to; terms-acceptance.spec.ts checks that request.
    if(path.startsWith('/rest/') && path!=='/rest/v1/rpc/accept_terms' && path!=='/rest/v1/rpc/release_notice') requests.push(path);
    return r.fulfill({json:path.startsWith('/rest/')?[]:{}});
  });
  await page.context().route('**/api/v1/capabilities',async r=>{
    const headers=r.request().headers();
    expect(headers.authorization).toMatch(/^Bearer /);
    expect(headers['x-vayad-workspace']).toBe('personal');
    const response=await r.fetch();
    await r.fulfill({response,json:{...await response.json(),verified_identity:true,premium_designs:paid,ai_assistant:true,complete_drafts_configured:true,personal_summary_configured:true}});
  });
  // The API intentionally rejects synthetic JWTs on private reports. A paid
  // account fixture must supply its own report, just as it supplies a plan.
  await page.context().route('**/api/v1/personal/summary*',r=>{
    expect(r.request().headers().authorization).toMatch(/^Bearer /);
    return r.fulfill({json:{starts_at:'2026-11-21T00:00:00Z',as_of:'2026-12-21T00:00:00Z',
      personal_client_count:0,currencies:[]}});
  });
  // An invoice is saved before it goes out. This account takes every save and keeps nothing.
  await page.context().route('**/api/v1/personal/drafts/*',async r=>{
    if(r.request().method()!=='POST') return r.fulfill({status:404,json:{detail:'Unavailable'}});
    const content=r.request().postDataJSON();
    const totals=await (await page.request.post('/api/v1/draft/invoice-totals',{data:content.invoice})).json();
    return r.fulfill({json:{status:'complete',next_draft_id:null,snapshot:{version:1,totals,content}}});
  });
  await page.context().route('**/api/v1/personal/clients/design',r=>r.fulfill({json:{id:identity(901),name:r.request().postDataJSON().client_name,created:false}}));
  page.on('request',r=>{
    const path=new URL(r.url()).pathname;
    if(/^\/api\/v1\/(automation|personal|assistant|designs\/generate|mail|demo)\b/.test(path) && !/\/(receivables|receivables\/alerts|personal\/messages)$/.test(path)) requests.push(path);
  });
  await page.goto('/#signin');
  return {requests, setPaid:(value:boolean)=>{paid=value;}, login:async (n=1)=>{
    number=n;
    await page.getByLabel('Email address').fill('person'+n+'@example.test');
    await page.getByRole('button',{name:'Email me a sign-in code'}).click();
    await page.getByLabel('Sign-in code').fill('123456');
  }};
}
