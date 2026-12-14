import {test, expect, type Page} from '@playwright/test';
import {completeEmailSignIn} from './helpers';

const owner='11111111-1111-4111-8111-111111111111';
const workspace='22222222-2222-4222-8222-222222222222';
const client='33333333-3333-4333-8333-333333333333';
const connection='44444444-4444-4444-8444-444444444444';
const next='55555555-5555-4555-8555-555555555555';
const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:owner,exp:2147483647})).toString('base64url'),'fixture'].join('.');
async function setup(page:Page,role:'owner'|'viewer') {
  await page.route('**/api/v1/capabilities',async route=>{
    const r=await route.fetch();
    await route.fulfill({response:r,json:{...await r.json(),group_collection_sandbox_configured:true}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route=>{
    const {pathname}=new URL(route.request().url());
    if (pathname==='/auth/v1/otp') return route.fulfill({json:{}});
    if (pathname==='/auth/v1/verify') return route.fulfill({json:{
      access_token:token,token_type:'bearer',refresh_token:'fixture',expires_in:3600,user:{
        id:owner,aud:'authenticated',role:'authenticated',email:'studio@example.test',created_at:'2026-01-01T00:00:00Z',user_metadata:{},app_metadata:{}}}});
    if (pathname.endsWith('/workspaces')) return route.fulfill({json:[{id:workspace,name:'Haven Studio',workspace_members:[{role}]}]});
    if (pathname.endsWith('/workspace_clients')) {
      const filter=new URL(route.request().url()).searchParams.get('workspace_id');
      if (filter === 'is.null') return route.fulfill({json:[]});
      expect(filter).toBe('eq.'+workspace);
      return route.fulfill({json:[{id:client,name:'Haven Coffee'}]});
    }
    if (pathname.endsWith('/email_connections')) return route.fulfill({json:[{id:connection,name:'Sandbox'}]});
    return route.fulfill({json:[]});
  });
  await page.goto('/#home');
  await page.getByRole('button',{name:/Switch account/}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await page.goto('/#automation');
  await page.getByLabel('Business workspace',{exact:true}).selectOption(workspace);
}

test('group scope, pagination and versioned sandbox changes stay in the selected workspace',async({page})=>{
  const bodies:Record<string,unknown>[]=[];
  await page.route('**/group-collection/preview',route=>{
    const req=route.request();
    expect(req.headers()['x-vayad-workspace']).toBe(workspace);
    expect(req.headers().authorization).toBe('Bearer '+token);
    const body=req.postDataJSON(); bodies.push(body);
    return route.fulfill({json:{items:[{invoice_id:body.after?connection:next,client_id:client,invoice_number:body.after?'INV-2':'INV-1',due_date:'2027-01-20',currency:'PHP',outstanding_minor:2500000}],next_after:body.after?null:next}});
  });
  let saved:Record<string,unknown>|null=null;
  await page.route('**/group-collection/workflows**',route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    expect(req.headers()['x-vayad-workspace']).toBe(workspace);
    if (path.endsWith('/overview')) return route.fulfill({json:{active_workflows:0,paused_workflows:0,upcoming_jobs:0,due_jobs:0,running_jobs:0,
      awaiting_payment:0,completed_collections:0,failed_jobs:0,dead_letter_jobs:0,unknown_jobs:0,review_required_jobs:0,discovery_holds:0}});
    if (path.endsWith('/workflows')) return route.fulfill({json:{items:[],next_after:null}});
    if (req.method()==='PUT') {
      const {expected_revision,rule,scope,connection_id}=req.postDataJSON();
      if (saved) return route.fulfill({status:409,json:{}});
      expect(expected_revision).toBe(0);
      expect(rule.steps.map((s:{profile_checkpoint?:number})=>s.profile_checkpoint??null)).toEqual([null,null,7,30]);
      saved={id:path.split('/').pop(),name:rule.name,rule,scope,connection_id,status:'draft',revision:1,active_revision:null};
      return route.fulfill({json:saved});
    }
    return route.fulfill({json:{...saved,revision:2}});
  });
  await setup(page,'owner');
  const preview=page.getByRole('button',{name:'Preview matches'});
  await expect(preview).toBeDisabled();
  for (const [button,choice] of [['Invoice folders','All folders'],['Choose clients','All eligible clients']] as const) {
    await page.getByRole('button',{name:new RegExp(button)}).click();
    await page.getByLabel(choice,{exact:true}).check();
    await page.getByRole('button',{name:'Save changes'}).click();
  }
  await preview.click();
  await expect(page.getByText(/INV-1 ·/)).toBeVisible();
  await page.getByRole('button',{name:'More invoices'}).click();
  await expect(page.getByText(/INV-2 ·/)).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual({...bodies[0],all_clients:true,all_folders:true,after:next});
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await expect(page.getByText('Draft saved. Approval is separate.')).toBeVisible();
  await page.getByRole('button',{name:/Find invoices due/}).click();
  await page.getByLabel('Workflow name',{exact:true}).fill('My local edit');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await expect(page.getByText(/Latest saved version/)).toContainText('v2');
  await expect(page.getByRole('heading',{name:'My local edit'})).toBeVisible();
  await page.getByLabel('Business workspace',{exact:true}).selectOption('');
  await expect(page.getByText(/INV-1 ·/)).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'My local edit'})).toHaveCount(0);
});

test('read-only members see verified checkpoint history and no workflow commands', async ({page})=>{
  const cursor='9007199254740999';
  await page.route('**/collection-profile**',route=>{
    const req=route.request();
    expect(req.headers()['x-vayad-workspace']).toBe(workspace);
    const before=new URL(req.url()).searchParams.get('before');
    if (before) expect(before).toBe(cursor);
    return route.fulfill({json:{next_before:before?null:cursor,items:[{id:before?'1':cursor,observed_at:'2027-02-19T10:00:00Z',data:{
      days_overdue_checkpoint:before?7:30,invoice_number:before?'INV-7':'INV-30',due_date:'2027-01-20',currency:'JPY',original_minor:1500,outstanding_minor:400,prior_delivery_confirmed:false}}]}});
  });
  await setup(page,'viewer');
  await expect(page.getByRole('button',{name:'Save draft'})).toHaveCount(0);
  await page.getByRole('button',{name:/Day 7 profile/}).click();
  await page.getByLabel('Business client').selectOption(client);
  await page.getByRole('button',{name:'Check more activity'}).click();
  await expect(page.getByRole('dialog')).toContainText('INV-7');
  await expect(page.getByRole('dialog')).not.toContainText('INV-30');
  await expect(page.getByRole('dialog')).toContainText('Original ¥1,500 · Outstanding ¥400');
  await expect(page.getByRole('dialog')).toContainText('Delivery unconfirmed');
  await page.keyboard.press('Escape');
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Clients'}).click();
  await expect(page.getByText('No clients yet')).toBeVisible();
  await page.getByRole('button',{name:'Business collection history'}).click();
  await page.getByLabel('Business workspace').selectOption(workspace);
  await page.getByLabel('Business client').selectOption(client);
  await expect(page.getByRole('dialog')).toContainText('INV-30 · Day 30');
  await page.getByRole('button',{name:'Check more activity'}).click();
  await expect(page.getByRole('dialog')).toContainText('INV-7 · Day 7');
});
