import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {completeEmailSignIn, emptyAccount} from './helpers';

const owner='11111111-1111-4111-8111-111111111111';
const workspace='22222222-2222-4222-8222-222222222222';
const client='33333333-3333-4333-8333-333333333333';
const connection='44444444-4444-4444-8444-444444444444';
const next='55555555-5555-4555-8555-555555555555';
const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:owner,exp:2147483647})).toString('base64url'),'fixture'].join('.');
async function setup(page:Page,role:'owner'|'viewer',extended=false,duplicates=false) {
  await page.route('**/api/v1/capabilities',async route=>{
    const r=await route.fetch();
    await route.fulfill({response:r,json:{...await r.json(),group_collection_sandbox_configured:true}});
  });
  await emptyAccount(page);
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
      const rows=[{id:client,name:'Haven Coffee'}];
      if(extended) rows.push({id:next,name:duplicates?'Haven Coffee':'Oak & Oak'},{id:connection,name:'A very long client name on a narrow screen'});
      return route.fulfill({json:rows});
    }
    if (extended && pathname.endsWith('/invoice_folders')) return route.fulfill({json:[{id:owner,name:'December'}]});
    if (extended && pathname.endsWith('/collection_client_groups')) return route.fulfill({json:[{id:workspace,name:'Wholesale'}]});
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
  let finishSaving!:()=>void;
  const saving=new Promise<void>(resolve=>{finishSaving=resolve;});
  const bodies:Record<string,unknown>[]=[];
  await page.route('**/group-collection/preview',route=>{
    const req=route.request();
    expect(req.headers()['x-vayad-workspace']).toBe(workspace);
    expect(req.headers().authorization).toBe('Bearer '+token);
    const body=req.postDataJSON(); bodies.push(body);
    return route.fulfill({json:{items:[{invoice_id:body.after?connection:next,client_id:client,invoice_number:body.after?'INV-2':'INV-1',due_date:'2027-01-20',currency:'PHP',outstanding_minor:2500000}],next_after:body.after?null:next}});
  });
  let saved:Record<string,unknown>|null=null;
  await page.route('**/group-collection/workflows**',async route=>{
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
      await saving;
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
  await page.getByRole('button',{name:'Save plan',exact:true}).click();
  try {
    await expect(page.getByLabel('Business workspace',{exact:true})).toBeDisabled();
  }finally{finishSaving();}
  await expect(page.getByText('Plan saved. Approval is separate.')).toBeVisible();
  // Nothing is left to save, and whoever pressed the button is still on it.
  await expect(page.getByRole('button',{name:'Save plan',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'Save plan',exact:true})).toBeFocused();
  await page.getByRole('button',{name:/^Details/}).click();
  await page.getByLabel('Plan name',{exact:true}).fill('My local edit');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByRole('button',{name:'Save plan',exact:true}).click();
  await expect(page.getByText(/Latest saved version/)).toContainText('v2');
  await expect(page.getByRole('heading',{name:'My local edit'})).toBeVisible();
  await page.getByLabel('Business workspace',{exact:true}).selectOption('');
  await page.getByRole('dialog').getByRole('button',{name:'Discard and switch'}).click();
  await expect(page.getByText(/INV-1 ·/)).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'My local edit'})).toHaveCount(0);
});

test('choose folders, clients and groups past the first page without losing earlier choices',async({page})=>{
  await page.setViewportSize({width:360,height:740});
  let scope:unknown;
  await page.route('**/group-collection/preview',route=>{
    scope=route.request().postDataJSON();
    return route.fulfill({json:{items:[],next_after:null}});
  });
  await page.route('**/group-collection/workflows**',route=>
    route.fulfill({json:route.request().url().endsWith('/overview')?overview:{items:[],next_after:null}}));
  await setup(page,'owner',true);
  const workspaceField=page.getByLabel('Business workspace',{exact:true});
  await workspaceField.selectOption('');
  const lists:Record<string,{name:string;id:string}>={
    workspace_clients:{name:'Zoë Wren',id:client},
    invoice_folders:{name:'Winter invoices',id:owner},
    collection_client_groups:{name:'Wholesale',id:connection},
  };
  const earlier=Array.from({length:100},(_,i)=>({
    id:'99999999-9999-4999-8999-'+String(i).padStart(12,'0'),name:'Account '+(i+1),
  }));
  let retry=true;
  await page.route('https://vayad-fixture.supabase.co/rest/v1/**',route=>{
    const url=new URL(route.request().url());
    const item=lists[url.pathname.split('/').pop()!];
    if(!item)return route.fallback();
    // Until a business is chosen, the plan offers the person's own clients.
    if(item.id===client && url.searchParams.get('workspace_id')==='is.null')return route.fulfill({json:[]});
    expect(url.searchParams.get('workspace_id')).toBe('eq.'+workspace);
    expect(route.request().headers().authorization).toBe('Bearer '+token);
    expect(url.searchParams.get('order')).toBe('name.asc,id.asc');
    const start=Number(url.searchParams.get('offset'));
    if(start && item.id===client && retry){
      retry=false;
      return route.fulfill({status:400,json:{}});
    }
    // A row can move between requests. Keep its selection and render it once.
    return route.fulfill({json:start?[earlier[99],item]:[...earlier,item]});
  });
  await workspaceField.selectOption(workspace);
  const dialog=page.getByRole('dialog');
  const save=dialog.getByRole('button',{name:'Save changes'});
  await page.getByRole('button',{name:/Invoice folders/}).click();
  await expect(dialog.getByRole('searchbox',{name:'Search folders'})).toBeVisible();
  await dialog.getByRole('button',{name:'Load more folders'}).click();
  await dialog.getByLabel('Winter invoices',{exact:true}).check();
  await dialog.getByLabel('All folders',{exact:true}).check();
  await dialog.getByLabel('All folders',{exact:true}).uncheck();
  await expect(dialog.getByLabel('Winter invoices',{exact:true})).toBeChecked();
  await save.click();
  await page.getByRole('button',{name:/Choose clients/}).click();
  const clients=dialog.getByRole('group',{name:'Clients',exact:true});
  await expect(save).toBeInViewport({ratio:1});
  await clients.getByLabel('Account 100',{exact:true}).check();
  const search=clients.getByRole('searchbox');
  await search.fill('zoe');
  await search.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(clients.getByText(/No match/)).toBeVisible();
  const more=clients.getByRole('button',{name:'Load more clients'});
  await more.click();
  await expect(clients.getByRole('alert')).toBeVisible();
  await more.click();
  await clients.getByLabel('Zoë Wren').check();
  await search.clear();
  await expect(clients.getByLabel('Account 100',{exact:true})).toBeChecked();
  await expect(more).toHaveCount(0);
  await dialog.getByRole('button',{name:'Load more client groups'}).click();
  await dialog.getByLabel('Wholesale',{exact:true}).check();
  await dialog.getByLabel('All eligible clients').check();
  await dialog.getByLabel('All eligible clients').uncheck();
  await expect(clients.getByLabel('Zoë Wren')).toBeChecked();
  await expect(dialog.getByLabel('Wholesale',{exact:true})).toBeChecked();
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await save.click();
  await expect(page.locator('.collection-map')).toContainText('Zoë Wren');
  await page.getByRole('button',{name:'Preview matches'}).click();
  await expect(page.getByText('No matching invoices.')).toBeVisible();
  expect(scope).toMatchObject({all_clients:false,all_folders:false,folder_ids:[owner],
    client_ids:[earlier[99]!.id,client],client_group_ids:[connection]});
});

test('a matched invoice can be inspected and traced without writing or reusing stale evidence',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  // A label below the map must stay in the scrolling list. A second page
  // scroller lets the app header and dock slide out of the viewport.
  const documentOverflow=()=>page.evaluate(()=>
    document.documentElement.scrollHeight-document.documentElement.clientHeight);
  const writes:string[]=[];
  let broken:'path'|'date'|'client'|undefined;
  await page.route('**/group-collection/workflows**',route=>{
    if(route.request().method()!=='GET')writes.push(route.request().url());
    return route.fulfill({status:503,json:{}});
  });
  await page.route('**/group-collection/preview',async route=>{
    const body=route.request().postDataJSON();
    expect(route.request().headers()['x-vayad-workspace']).toEqual(workspace);
    expect(body).not.toHaveProperty('facts');
    if(!body.rule)return route.fulfill({json:{items:[],next_after:null}});
    const reply=await page.request.post('/api/v1/automation/preview',{data:{
      issue_date:'2027-01-03',due_date:'2027-01-20',approved_at:'2027-01-03T08:00:00Z',
      rule:body.rule,facts:{payment_status:'partially_paid',outstanding_minor:125050,
        overdue:false,days_past_due:0,reply_observed:true},
    }});
    expect(reply.ok()).toBe(true);
    const forecast={...await reply.json(),payment_status:'partially_paid',issue_date:'2027-01-03',reply_observed:true};
    if(broken==='path')forecast.simulation[1].path='outstanding';
    await route.fulfill({json:{items:[{invoice_id:next,client_id:broken==='client'?connection:client,invoice_number:'INV-41',
      due_date:broken==='date'?'2027-01-21':'2027-01-20',currency:'PHP',outstanding_minor:125050,forecast}],next_after:null}});
  });
  await setup(page,'owner',true);
  for(const [box,item] of [['Invoice folders','All folders'],['Choose clients','Oak & Oak']] as const){
    await page.getByRole('button',{name:new RegExp(box)}).click();
    await page.getByLabel(item,{exact:true}).check();
    if(box==='Choose clients')await page.getByLabel('Haven Coffee',{exact:true}).check();
    await page.getByRole('button',{name:'Save changes'}).click();
  }
  await page.getByLabel('Check from',{exact:false}).fill('2027-01-17');
  const check=page.getByRole('button',{name:'Preview matches'});
  await check.click();
  const match=page.getByRole('button',{name:/Preview INV-41/});
  await match.click();
  const sheet=page.getByRole('dialog');
  await expect(sheet).toContainText('₱1,250.50');
  await expect(sheet).toContainText('Partly paid');
  await expect(sheet).toContainText('Reply recorded');
  await expect(sheet).toContainText('19 Feb');
  await expect(sheet.getByText('Would send')).toHaveCount(0);
  await sheet.getByRole('button',{name:'Show on map'}).click();
  const map=page.getByRole('group',{name:'Reminder plan'});
  await expect(map).toHaveAttribute('data-path','review');
  await expect(map.getByRole('button',{name:/Haven Coffee/})).toHaveAttribute('aria-current','true');
  for(const stage of [3,4]){
    const wires=map.locator('[data-stage="'+stage+'"]');
    await expect(wires.locator('.map-pulse')).toHaveCount(1);
    await expect(wires.locator('g').nth(1).locator('.map-pulse')).toHaveCount(1);
  }
  await expect(page.locator('.flow-canvas')).toContainText('INV-41');
  await expect(page.locator('.match-trace')).toHaveAccessibleName('Exit preview for INV-41 · Reply recorded');
  await expect.poll(documentOverflow).toBe(0);
  await expect(page.getByRole('navigation',{name:'Primary'})).toBeInViewport({ratio:1});
  await expect(page.locator('#group-preview').getByText('Would send')).toHaveCount(0);
  await page.getByLabel('Check from',{exact:false}).fill('2027-01-18');
  await expect(page.getByText(/INV-41/)).toHaveCount(0);
  await expect(map).toHaveAttribute('data-path','outstanding');
  await page.getByLabel('Check from',{exact:false}).fill('2027-01-17');
  await check.click();
  await match.click();
  await sheet.getByRole('button',{name:'Show on map'}).click();
  await map.getByRole('button',{name:/^Due today/}).click();
  await sheet.getByLabel('Local time').fill('11:05');
  await sheet.getByRole('button',{name:'Save changes'}).click();
  await expect(page.getByText(/INV-41/)).toHaveCount(0);
  await expect(map).toHaveAttribute('data-path','outstanding');
  for(const fault of ['path','date','client'] as const){
    broken=fault;
    const response=page.waitForResponse(r=>r.url().endsWith('/group-collection/preview'));
    await check.click();
    await response;
    await expect(page.locator('.matches').getByRole('alert')).toBeVisible();
    await expect(match).toHaveCount(0);
  }
  expect(writes).toEqual([]);
});

test('a selection through a group traces the actual recipient and clears when the page is hidden',async({page})=>{
  let reason:string|undefined;
  await page.route('**/group-collection/preview',async route=>{
    const {rule}=route.request().postDataJSON();
    const forecast=await (await page.request.post('/api/v1/automation/preview',{data:{
      issue_date:'2027-01-03',due_date:'2027-01-20',approved_at:'2027-01-03T08:00:00Z',
      rule,facts:{payment_status:'unpaid',outstanding_minor:3050,overdue:false,days_past_due:0},
    }})).json();
    return route.fulfill({json:{items:[{invoice_id:next,client_id:client,invoice_number:'INV-49',
      due_date:reason?'2020-01-20':'2027-01-20',currency:'PHP',outstanding_minor:3050,forecast:{
        ...forecast,payment_status:'unpaid',issue_date:reason?'2020-01-03':'2027-01-03',reply_observed:false,
        ...(reason?{discovery_hold:reason,simulation:[],occurrences:[]}:{}),
      }}],next_after:null}});
  });
  await setup(page,'owner',true);
  const map=page.getByRole('group',{name:'Reminder plan'});
  const dialog=page.getByRole('dialog');
  for(const [box,item] of [['Invoice folders','All folders'],['Groups','Wholesale']] as const){
    await map.getByRole('button',{name:box,exact:true}).click();
    await dialog.getByLabel(item,{exact:true}).check();
    await dialog.getByRole('button',{name:'Save changes'}).click();
  }
  await page.getByLabel('Check from',{exact:false}).fill('2027-01-17');
  await page.getByRole('button',{name:'Preview matches'}).click();
  await page.getByRole('button',{name:/Preview INV-49/}).click();
  await dialog.getByRole('button',{name:'Show on map'}).click();
  await expect(map.locator('.map-clients [aria-current=true]')).toContainText('Haven Coffee');
  await expect(map.locator('[data-stage="3"] .map-pulse')).toHaveCount(1);
  await page.getByRole('button',{name:'Recurring invoices'}).click();
  await page.locator('.back-header .back-button').click();
  await expect(page.getByText(/INV-49/)).toHaveCount(0);
  await expect(map.getByRole('button',{name:/Wholesale/})).toBeVisible();
  await expect(page.getByLabel('Check from',{exact:false})).toHaveValue('2027-01-17');
  await page.getByRole('button',{name:'Preview matches'}).click();
  await page.getByRole('button',{name:/Preview INV-49/}).click();
  await dialog.getByRole('button',{name:'Show on map'}).click();
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  await expect(page.getByText(/INV-49/)).toHaveCount(0);
  await expect(map.getByRole('button',{name:/Wholesale/})).toBeVisible();
  await page.getByLabel('Check from',{exact:false}).fill('2020-01-17');
  for(const [hold,explanation] of [['missed_date','start date has passed'],['invalid_schedule','timing and spacing'],['missing_facts','recipient or extension details']] as const){
    reason=hold;
    await page.getByRole('button',{name:'Preview matches'}).click();
    await page.getByRole('button',{name:/Preview INV-49.*Needs review/}).click({timeout:5000});
    await expect(dialog).toContainText(explanation);
    await expect(dialog).not.toContainText('Would send');
    await expect(dialog.getByRole('list')).toHaveCount(0);
    await dialog.getByRole('button',{name:'Show on map'}).click();
    await expect(map).toHaveAttribute('data-path','review');
    await expect(map.locator('[data-stage="1"] .map-pulse,[data-stage="2"] .map-pulse')).toHaveCount(0);
    await expect(map.locator('[data-stage="3"] .map-pulse')).toHaveCount(1);
    await expect(map.locator('[data-stage="5"] .map-pulse')).toHaveCount(1);
    await expect(page.getByRole('button',{name:/Exit preview for INV-49/})).toContainText('Needs review');
  }
  reason='unexpected';
  await page.getByRole('button',{name:'Preview matches'}).click();
  await expect(page.locator('.matches').getByRole('alert')).toBeVisible();
  await expect(page.getByText(/INV-49/)).toHaveCount(0);
});

const overview={active_workflows:1,paused_workflows:0,upcoming_jobs:3,due_jobs:0,running_jobs:0,
  awaiting_payment:0,completed_collections:0,failed_jobs:0,dead_letter_jobs:0,unknown_jobs:0,review_required_jobs:0,discovery_holds:0};

async function openWorkflow(page:Page,initial:'active'|'draft'|'paused'='active',duplicates=false) {
  const rule=await (await page.request.get('/api/v1/automation/group-collection/template')).json();
  if(initial==='draft'){
    rule.steps[1].schedule.local_time='13:30';
    rule.steps[0].clauses = [
      {when:{fact:'outstanding_minor',op:'gt',value:1000000},then:'send_invoice'},
      {when:{all:[{fact:'payment_status',any_of:['unpaid','partially_paid']},{fact:'recipient_valid',equals:true}]},
        then:'request_review'},
    ];
    rule.steps[2].clauses.push({when:{fact:'disputed',equals:true},then:'request_review'});
    rule.policy.max_sends=3;
  }
  const record={id:owner,name:rule.name,revision:3,active_revision:initial==='draft'?null:2,status:initial as string};
  const commands:Array<{command_id:string;expected_revision:number;action:string;expected_status:string}>=[];
  await page.route('**/group-collection/workflows**',route=>{
    const request=route.request();
    const path=new URL(request.url()).pathname;
    if(path.endsWith('/workflows'))return route.fulfill({json:{items:[record],next_after:null}});
    if(path.endsWith('/overview'))return route.fulfill({json:overview});
    if(path.endsWith('/control')){
      const command=request.postDataJSON();
      commands.push(command);
      if(command.action==='pause' && commands.length===1)
        return route.fulfill({json:{...record,status:'paused',revision:4}});
      record.status=command.action==='pause'?'paused':command.action==='stop'?'stopped':'active';
      if(command.action==='activate')record.active_revision=record.revision;
      return route.fulfill({json:record});
    }
    return route.fulfill({json:{...record,rule,connection_id:connection,scope:{all_folders:true,all_clients:false,client_ids:[client],client_group_ids:initial==='draft'?[workspace]:[]}}});
  });
  await setup(page,'owner',true,duplicates);
  await page.getByLabel('Saved plan').selectOption(owner);
  const controls=page.getByRole('region',{name:'Sandbox plans'});
  await expect(controls).toContainText('Saved v3');
  return {commands,controls};
}

async function approvedSnapshot(page:Page) {
  const rule=await (await page.request.get('/api/v1/automation/group-collection/template')).json();
  rule.name='Quarterly services';
  rule.timezone='Europe/Paris';
  rule.steps[1].schedule.local_time='14:15';
  return {id:owner,revision:3,status:'paused',active_revision:2,
    approval:{revision:2,approved_at:'2026-11-18T09:12:00Z',connection_id:connection,rule,
      scope:{all_folders:false,folder_ids:[owner],all_clients:false,client_ids:[next],client_group_ids:[workspace]}}};
}

test('inspect and resume the approved schedule without substituting a newer version',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  const {commands,controls}=await openWorkflow(page,'paused');
  const snapshot=await approvedSnapshot(page);
  let reads=0;
  await page.route('**/workflows/*/approval',route=>{
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers()['x-vayad-workspace']).toBe(workspace);
    ++reads;
    return route.fulfill({json:snapshot});
  });
  const inspect=controls.getByRole('button',{name:'View approved schedule'});
  await expect(inspect).toBeVisible();
  await inspect.click();
  const sheet=page.getByRole('dialog');
  await expect(sheet).toHaveAccessibleName('Approved schedule');
  for(const text of ['Approved v2','Quarterly services','December','Oak & Oak','Wholesale','Europe/Paris','14:15','Sandbox']){
    await expect(sheet).toContainText(text);
  }
  await expect(sheet).not.toContainText('Haven Coffee');
  await expect(sheet).not.toContainText('Asia/Manila');
  await expect(sheet.getByRole('button',{name:'Confirm resume'})).toHaveCount(0);
  expect(await sheet.evaluate(dialog=>dialog.scrollWidth-dialog.clientWidth)).toBe(0);
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await expect(sheet).toHaveCount(0);
  expect(commands).toEqual([]);
  await controls.getByRole('button',{name:'Resume',exact:true}).click();
  await expect(sheet).toHaveAccessibleName('Resume schedule?');
  await expect(sheet).toContainText('Quarterly services');
  await expect(sheet).toContainText('Saved v3');
  await expect(sheet).toContainText('New collections use this schedule after you resume.');
  await expect(sheet).toContainText('Earlier versions can resume with their original recipients and rules.');
  await expect(sheet).toContainText('Review holds stay in place.');
  expect(await sheet.evaluate(dialog=>dialog.scrollWidth-dialog.clientWidth)).toBe(0);
  expect(reads).toBe(2);
  const resume=sheet.getByRole('button',{name:'Confirm resume'});
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(controls).toContainText('Saved v3 · active · Approved v2');
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({action:'resume',expected_revision:3,expected_active_revision:2,expected_status:'paused'});
});

test('a stopped approval is historical and cannot describe a future enrollment',async({page})=>{
  const {controls,commands}=await openWorkflow(page);
  const snapshot=await approvedSnapshot(page);
  await page.route('**/workflows/*/approval',route=>route.fulfill({json:{...snapshot,status:'stopped'}}));
  await controls.getByRole('button',{name:'Stop',exact:true}).click();
  const sheet=page.getByRole('dialog');
  await sheet.getByRole('button',{name:'Confirm stop'}).click();
  await expect(controls).toContainText('Saved v3 · stopped · Approved v2');
  await controls.getByRole('button',{name:'View approved schedule'}).click();
  await expect(sheet).toContainText('Stopped. This approval is kept for reference.');
  await expect(sheet).not.toContainText('New collections use');
  await expect(sheet.getByRole('button',{name:'Confirm resume'})).toHaveCount(0);
  expect(commands.map(c=>c.action)).toEqual(['stop']);
});

test('the approved email limit counts sending steps, including fallbacks, once each',async({page})=>{
  const {commands,controls}=await openWorkflow(page,'paused');
  const snapshot=await approvedSnapshot(page);
  const {steps,policy}=snapshot.approval.rule;
  policy.quiet_hours={start:'22:00',end:'08:00'};
  for(const step of steps)step.clauses=[{when:{fact:'disputed',equals:true},then:'request_review'}];
  await page.route('**/workflows/*/approval',route=>route.fulfill({json:snapshot}));
  const inspect=controls.getByRole('button',{name:'View approved schedule'});
  const sheet=page.getByRole('dialog');
  await inspect.click();
  await expect(sheet).toContainText('No reminder emails');
  await expect(sheet).not.toContainText('hours apart');
  await sheet.getByRole('button',{name:'Done'}).click();
  steps[0].otherwise='send_invoice';
  await inspect.click();
  await expect(sheet).toContainText('Up to 1 email per invoice');
  await expect(sheet).not.toContainText('hours apart');
  await sheet.getByRole('button',{name:'Done'}).click();
  steps[1].clauses=[
    {when:{fact:'overdue',equals:true},then:'send_reminder'},
    {when:{not:{any:[{fact:'payment_pending',equals:true},{fact:'reply_observed',equals:true}]}},then:'send_due_notice'},
  ];
  await inspect.click();
  await expect(sheet).toContainText('Up to 2 emails per invoice');
  await expect(sheet).toContainText('At least 20 hours apart');
  await expect(sheet).toContainText('Quiet hours 22:00–08:00');
  expect(commands).toEqual([]);
});

test('the picker, map and approval distinguish same-named clients without displaying email',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  const {commands,controls}=await openWorkflow(page,'paused',true);
  const snapshot=await approvedSnapshot(page);
  await page.route('**/workflows/*/approval',route=>route.fulfill({json:snapshot}));
  const map=page.getByRole('group',{name:'Reminder plan'});
  const recipient=map.getByRole('button',{name:/Haven Coffee · 33333333/});
  await expect(recipient).toBeVisible();
  expect(await recipient.locator('.map-client-name').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await map.getByRole('button',{name:/Choose clients/}).click();
  const sheet=page.getByRole('dialog');
  await expect(sheet.getByLabel('Haven Coffee · 33333333')).toBeChecked();
  await expect(sheet.getByLabel('Haven Coffee · 55555555')).not.toBeChecked();
  await sheet.getByRole('button',{name:'Cancel'}).click();
  await controls.getByRole('button',{name:'View approved schedule'}).click();
  await expect(sheet).toContainText('Haven Coffee · 55555555');
  await expect(sheet).not.toContainText('33333333');
  await expect(sheet).not.toContainText('@');
  expect(await sheet.evaluate(dialog=>dialog.scrollWidth-dialog.clientWidth)).toBe(0);
  expect(commands).toEqual([]);
});

test('a changed approval refreshes the workflow without replaying Resume',async({page})=>{
  const {commands,controls}=await openWorkflow(page,'paused');
  const snapshot=await approvedSnapshot(page);
  await page.route('**/workflows/*/approval',route=>route.fulfill({json:{...snapshot,revision:4}}));
  await page.route('**/workflows/'+owner,route=>route.fulfill({json:{
    ...snapshot.approval,id:owner,name:'Revised',revision:4,active_revision:2,status:'paused',
  }}));
  await controls.getByRole('button',{name:'Resume',exact:true}).click();
  const sheet=page.getByRole('dialog');
  await expect(sheet.getByRole('button',{name:'Confirm resume'})).toBeDisabled();
  await sheet.getByRole('button',{name:'Check latest version'}).click({timeout:6000});
  await expect(sheet).toHaveCount(0);
  await expect(controls).toContainText('Saved v4 · paused · Approved v2');
  expect(commands).toEqual([]);
});

test('refreshing a changed approval leaves unsaved edits with the editor',async({page})=>{
  const {commands,controls}=await openWorkflow(page);
  const sheet=page.getByRole('dialog');
  await page.getByRole('button',{name:/^Details/}).click();
  await sheet.getByLabel('Plan name').fill('Keep this edit');
  await sheet.getByRole('button',{name:'Save changes'}).click();
  const snapshot=await approvedSnapshot(page);
  await page.route('**/workflows/*/approval',route=>route.fulfill({json:{...snapshot,revision:4}}));
  await page.route('**/workflows/'+owner,route=>route.fulfill({json:{
    ...snapshot.approval,id:owner,name:'Revised',revision:4,active_revision:2,status:'paused',
  }}));
  await controls.getByRole('button',{name:'View approved schedule'}).click();
  await sheet.getByRole('button',{name:'Check latest version'}).click();
  await expect(controls).toContainText('Latest saved version · Revised v4');
  await expect(controls.getByRole('button',{name:'Keep edits as new plan'})).toBeVisible();
  await page.getByRole('button',{name:/^Details/}).click();
  await expect(sheet.getByLabel('Plan name')).toHaveValue('Keep this edit');
  expect(commands).toEqual([]);
});

test('an unavailable or stale approval cannot resume and does not block stop',async({page})=>{
  const {commands,controls}=await openWorkflow(page,'paused');
  const snapshot=await approvedSnapshot(page);
  const invalid=structuredClone(snapshot.approval);
  invalid.rule.steps[0].clauses[0].when={all:[{fact:'payment_status',any_of:null}]};
  const invalidHours=structuredClone(snapshot.approval);
  invalidHours.rule.policy.quiet_hours={start:'11:30',end:'11:30'};
  const changed=[{id:next},{status:'active'},{revision:4},{active_revision:3},
    {approval:{...snapshot.approval,revision:3}},{approval:invalidHours},{approval:invalid}];
  const attempts=changed.length+1;
  await page.route('**/workflows/*/approval',route=>{
    const patch=changed.shift();
    return patch?route.fulfill({json:{...snapshot,...patch}}):route.fulfill({status:403,json:{}});
  });
  await controls.getByRole('button',{name:'Resume',exact:true}).click();
  const sheet=page.getByRole('dialog');
  const confirm=sheet.getByRole('button',{name:'Confirm resume'});
  for(let i=0;i<attempts;++i) {
    await expect(sheet.getByRole('alert')).toBeVisible();
    await expect(sheet).not.toContainText('Quarterly services');
    await expect(confirm).toBeDisabled();
    if(i+1<attempts) {
      if(await sheet.getByRole('button',{name:'Check latest version'}).count()){
        await sheet.getByRole('button',{name:'Cancel'}).click();
        await controls.getByRole('button',{name:'Resume',exact:true}).click();
      } else await sheet.getByRole('button',{name:'Retry'}).click();
    }
  }
  await expect(sheet.getByRole('alert')).toContainText('workspace');
  await sheet.getByRole('button',{name:'Cancel'}).click();
  expect(commands).toEqual([]);
  await controls.getByRole('button',{name:'Stop',exact:true}).click();
  await sheet.getByRole('button',{name:'Confirm stop'}).click();
  await expect(controls).toContainText('Saved v3 · stopped · Approved v2');
  expect(commands).toHaveLength(1);
  expect(commands[0]?.action).toBe('stop');
});

test('pause and stop protect the approved revision during edits and a failed confirmation is safe to retry',async({page})=>{
  const {commands,controls}=await openWorkflow(page);
  const dialog=page.getByRole('dialog');
  await page.getByRole('button',{name:/^Details/}).click();
  await dialog.getByLabel('Plan name').fill('My unsaved change');
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(controls.getByText('Approve sandbox schedule')).toHaveCount(0);
  await controls.getByRole('button',{name:'Pause',exact:true}).click({timeout:8000});
  await expect(dialog).toContainText('Approved v2');
  await expect(dialog).toContainText('Unsaved edits');
  await dialog.getByRole('button',{name:'Confirm pause'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('button',{name:'Confirm pause'}).click();
  await expect(controls).toContainText('Saved v3 · paused · Approved v2');
  expect(commands).toHaveLength(2);
  expect(commands[0]).toEqual(commands[1]);
  expect(commands[0]).toMatchObject({action:'pause',expected_status:'active',expected_revision:3,expected_active_revision:2});
  await expect(controls.getByRole('button',{name:'Resume'})).toHaveCount(0);
  await controls.getByRole('button',{name:'Stop',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm stop'}).click();
  await expect(controls).toContainText('Saved v3 · stopped · Approved v2');
  expect(commands[2]).toMatchObject({action:'stop',expected_status:'paused',expected_revision:3,expected_active_revision:2});
  expect(commands[2]?.command_id).not.toBe(commands[0]?.command_id);
  await expect(page.getByRole('heading',{name:'My unsaved change'})).toBeVisible();
  await controls.getByRole('button',{name:'Discard edits'}).click();
  await expect(controls).toContainText('Saved v3 · stopped · Approved v2');
});

test('approval requires the current forecast, then checks the exact revision returned',async({page})=>{
  const {commands,controls}=await openWorkflow(page,'draft');
  const approve=controls.getByRole('button',{name:'Approve sandbox schedule'});
  await expect(approve).toBeEnabled();
  const preview=page.locator('[aria-labelledby="group-schedule"]');
  await preview.getByLabel('Issue date').fill('2027-05-20');
  await preview.getByLabel('Due date').fill('2027-05-19');
  await expect(preview.getByRole('alert')).toContainText('Due date');
  await expect(approve).toBeDisabled();
  expect(commands).toHaveLength(0);
  await preview.getByLabel('Due date').fill('2027-06-20');
  await expect(approve).toBeEnabled();
  await page.setViewportSize({width:320,height:640});
  await approve.click();
  const sheet=page.getByRole('dialog');
  await expect(sheet.locator('.approval-scope dt').filter({hasText:/^Clients$/}).locator('+ dd')).toHaveText('Haven Coffee');
  await expect(sheet.locator('.approval-scope dt').filter({hasText:/^Client groups$/}).locator('+ dd')).toHaveText('Wholesale');
  await expect(sheet).toContainText('Asia/Manila');
  await expect(sheet).toContainText('Up to 3 emails per invoice');
  const steps=sheet.getByRole('list',{name:'Reminder schedule'}).getByRole('listitem');
  await expect(steps).toHaveCount(4);
  await steps.nth(0).locator('summary').click();
  await expect(steps.nth(0)).toContainText('Outstanding balance > 1000000 minor units');
  await expect(steps.nth(0)).toContainText('recipient is valid');
  await expect(steps.nth(1)).toContainText('13:30');
  await expect(steps.nth(1)).toContainText('Send a due notice');
  await steps.nth(2).locator('summary').click();
  await expect(steps.nth(2)).toContainText('A payment is disputed');
  await expect(steps.nth(2)).toContainText('Ask me to review');
  await expect(steps.nth(2)).toContainText('Make a note');
  await expect(steps.nth(2)).not.toContainText('is false');
  expect(await sheet.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(commands).toHaveLength(0);
  await sheet.getByRole('button',{name:'Approve schedule',exact:true}).click();
  await expect(controls).toContainText('Saved v3 · active · Approved v3');
  expect(commands).toHaveLength(1);
  expect(commands[0]).toMatchObject({action:'activate',expected_status:'draft',expected_revision:3,expected_active_revision:null});
});

test('History separates actual collection records from recurring drafts, with filters and a safe return',async({page})=>{
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  const cursor='9007199254740993';
  const record={id:cursor,recorded_at:'2026-12-20T04:30:00Z',revision:2,workflow_name:'Retainers',
    timezone:'Asia/Manila',invoice_number:'INV-41',status:'held',hold:'missed_date',steps:[]};
  const active={...record,id:'9007199254740992',invoice_number:'INV-45',workflow_name:'   ',hold:null,status:'active',
    steps:['provider_accepted','retry_scheduled','scheduled','scheduled'].map((state,i)=>({
      step_index:i,name:i===0?'   ':'Reminder '+(i+1),run_at:'2026-12-2'+i+'T05:30:00Z',state,
      retry_at:i===1?'2026-12-21T06:00:00Z':null,
    }))};
  let invalid=false;
  const reads:string[]=[];
  await page.route('**/workflows/history**',route=>{
    const req=route.request(),params=new URL(req.url()).searchParams;
    expect(req.method()).toBe('GET');
    expect(req.headers()['x-vayad-workspace']).toBe(workspace);
    const before=params.get('before'),review=params.get('review_only')==='true';
    reads.push(before??(review?'review':'all'));
    if(before)expect(before).toBe(cursor);
    if(invalid)return route.fulfill({json:{items:[{...record,steps:active.steps}],next_before:null}});
    return route.fulfill({json:{items:before?[active]:[record],next_before:review||before?null:cursor}});
  });
  await setup(page,'owner',true);
  await page.setViewportSize({width:355,height:720});
  await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Automation history'})).toBeVisible();
  await expect(page.getByLabel('History workspace')).toHaveValue(workspace);
  const first=page.getByRole('button',{name:/INV-41/});
  await expect(first).toBeVisible();
  const scan=await new AxeBuilder({page}).include('.collection-records').withRules(['color-contrast']).analyze();
  expect(scan.violations.map(v=>v.id)).toEqual([]);
  await first.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('start date');
  await expect(dialog).toContainText('Retainers · v2');
  await expect(dialog).toContainText('Asia/Manila');
  await expect(dialog).not.toContainText('Scheduled');
  await dialog.getByRole('button',{name:'Close'}).click();
  await page.getByRole('button',{name:'Older collections'}).click();
  await page.getByRole('button',{name:/INV-45/}).click();
  await expect(dialog).toContainText('Untitled plan · v2');
  await expect(dialog.getByRole('listitem').first()).toContainText('Step 1');
  await expect(dialog).toContainText('Accepted');
  await expect(dialog).toContainText('14:00');
  await expect(dialog).not.toContainText('Delivered');
  await expect(dialog.getByRole('listitem')).toHaveCount(4);
  await dialog.getByRole('button',{name:'Close'}).click();
  await page.getByRole('switch',{name:'Review only'}).click();
  await expect(first).toBeVisible();
  await expect(page.getByText(/INV-45/)).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Older collections'})).toHaveCount(0);
  expect(reads).toEqual(['all',cursor,'review']);
  await first.click();
  // Switching apps does not restore a cached document. A real cache restore
  // deliberately reloads the whole session before showing private data.
  const background=(hidden:boolean)=>page.evaluate(value=>{
    Object.defineProperty(document,'hidden',{configurable:true,value});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await background(true);
  await expect(dialog).toHaveCount(0);
  await expect(first).toHaveCount(0);
  await background(false);
  await expect(first).toBeVisible();
  expect(reads.at(-1)).toBe('all');
  invalid=true;
  await page.getByRole('button',{name:'Refresh collections'}).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.getByRole('radio',{name:'Recurring invoices'}).click();
  await expect(page.getByText('No recurring invoices yet')).toBeVisible();
  await page.getByRole('button',{name:/Back to automation/i}).click();
  await expect(page.getByRole('heading',{name:'Automation',exact:true})).toBeVisible();
  await expect(page.getByLabel('Business workspace',{exact:true})).toHaveValue(workspace);
});

test('viewers can open the invoice history without reading the manager queue', async ({page})=>{
  let reads=0;
  await page.route('**/workflows/history**',route=>{reads++;return route.fulfill({status:403});});
  await setup(page,'viewer');
  await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByText(/business owners and admins/)).toBeVisible();
  await expect(page.getByLabel('History workspace')).toHaveCount(0);
  await page.getByRole('radio',{name:'Recurring invoices'}).click();
  await expect(page.getByText('No recurring invoices yet')).toBeVisible();
  expect(reads).toBe(0);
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
  await expect(page.getByRole('button',{name:'Save plan'})).toHaveCount(0);
  await page.getByText('Activity and delivery').click();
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

test('the map edits real selections and forgets them on workspace change',async({page})=>{
  await page.setViewportSize({width:320,height:700});
  await setup(page,'owner',true);
  const map=page.getByRole('group',{name:'Reminder plan'});
  const dialog=page.getByRole('dialog');
  const save=dialog.getByRole('button',{name:'Save changes'});
  await map.getByRole('button',{name:'All clients',exact:true}).click();
  await expect(dialog.getByLabel('All eligible clients')).toBeChecked();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await map.getByRole('button',{name:'Invoice folders'}).click();
  await dialog.getByLabel('December').check();
  await save.click();
  await expect(map.getByRole('button',{name:/December/})).toBeVisible();
  await map.getByRole('button',{name:'Groups',exact:true}).click();
  await expect(dialog.locator('.scope-list legend').first()).toHaveText('Client groups');
  for (const name of ['Haven Coffee','Oak & Oak','A very long client name on a narrow screen','Wholesale']) {
    await dialog.getByLabel(name).check();
  }
  await save.click();
  await expect(map.getByRole('button',{name:/Haven Coffee/})).toBeVisible();
  await expect(map).toContainText('+1 more');
  await expect(map.getByRole('button',{name:/Choose clients.*1 more/})).toBeVisible();
  expect(await page.locator('.map-view').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await map.getByRole('button',{name:/Haven Coffee/}).click();
  await expect(dialog).toHaveAccessibleName('Haven Coffee');
  await expect(dialog.getByRole('switch')).toHaveCount(1);
  await dialog.getByLabel('Haven Coffee').uncheck();
  await save.click();
  await expect(map).toContainText('Wholesale');
  await expect(map).not.toContainText('Haven Coffee');
  const picker=page.getByLabel('Business workspace',{exact:true});
  await picker.selectOption('');
  await expect(dialog).toHaveAccessibleName('Switch workspace?');
  await expect(picker).toHaveValue(workspace);
  await dialog.getByRole('button',{name:'Keep editing'}).click();
  await expect(map).toContainText('Wholesale');
  await expect(map).toContainText('December');
  await picker.selectOption('');
  await dialog.getByRole('button',{name:'Discard and switch'}).click();
  await expect(map).not.toContainText('Wholesale');
  await expect(map).not.toContainText('December');
  await picker.selectOption(workspace);
  await map.getByRole('button',{name:'Invoice folders'}).click();
  await dialog.getByLabel('December').check();
  await dialog.getByLabel('December').uncheck();
  await save.click();
  await picker.selectOption('');
  await expect(picker).toHaveValue('');
  await expect(dialog).toHaveCount(0);
});

test('a saved schedule must show every recipient and the actual condition before approval',async({page})=>{
  let rule: Record<string,unknown>|undefined;
  await page.route('**/group-collection/template',async route=>{
    const response=await route.fetch();
    const template=await response.json();
    rule={...template,steps:template.steps.map((step:Record<string,unknown>)=>({
      ...step,clauses:[{when:{fact:'disputed',equals:true},then:'request_review'}],
    }))};
    await route.fulfill({response});
  });
  const summary={id:owner,name:'Stale contacts',revision:1,active_revision:null,status:'draft'};
  let activated=false;
  await page.route('**/group-collection/workflows**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/workflows'))return route.fulfill({json:{items:[summary],next_after:null}});
    if(path.endsWith('/overview'))return route.fulfill({json:{active_workflows:0,paused_workflows:0,upcoming_jobs:0,due_jobs:0,running_jobs:0,
      awaiting_payment:0,completed_collections:0,failed_jobs:0,dead_letter_jobs:0,unknown_jobs:0,review_required_jobs:0,discovery_holds:0}});
    if(path.endsWith('/control'))activated=true;
    return route.fulfill({json:{...summary,rule,connection_id:connection,scope:{all_folders:true,all_clients:false,client_ids:[client,next]}}});
  });
  await setup(page,'owner');
  await page.getByLabel('Saved plan').selectOption(owner);
  const approve=page.getByRole('button',{name:'Approve sandbox schedule'});
  await expect(approve).toBeDisabled();
  await expect(page.getByText(/Review unavailable selections/)).toBeVisible();
  await page.getByRole('button',{name:/Choose clients/}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel(/Unavailable.*55555555/).click();
  await expect(dialog.getByLabel(/Unavailable.*55555555/)).toHaveCount(0);
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(approve).toHaveCount(0);
  await page.getByRole('button',{name:/^3 days before/i}).click();
  await expect(dialog.getByLabel('Check 1',{exact:true}).locator('option:checked')).toHaveText(/A payment is disputed/);
  expect(activated).toBe(false);
});

test('approval cannot reuse a cached client or sender after a failed lookup',async({page})=>{
  let rule:unknown;
  await page.route('**/group-collection/template',async route=>{
    const response=await route.fetch();
    rule=await response.json();
    await route.fulfill({response});
  });
  const summary={id:owner,name:'Confirm recipients',revision:1,active_revision:null,status:'draft'};
  await page.route('**/group-collection/workflows**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/workflows'))return route.fulfill({json:{items:[summary],next_after:null}});
    if(path.endsWith('/overview'))return route.fulfill({json:{active_workflows:0,paused_workflows:0,upcoming_jobs:0,due_jobs:0,running_jobs:0,
      awaiting_payment:0,completed_collections:0,failed_jobs:0,dead_letter_jobs:0,unknown_jobs:0,review_required_jobs:0,discovery_holds:0}});
    return route.fulfill({json:{...summary,rule,connection_id:connection,scope:{all_folders:true,all_clients:false,client_ids:[client]}}});
  });
  await setup(page,'owner');
  const selection=page.getByLabel('Saved plan');
  await expect(selection.locator('option')).toHaveCount(2);
  await page.getByRole('button',{name:/Choose clients/}).click();
  await expect(page.getByLabel('Haven Coffee')).toBeVisible();
  await page.keyboard.press('Escape');
  const filter='**/rest/v1/workspace_clients**';
  await page.route(filter,route=>route.fulfill({status:403,json:{message:'Unavailable'}}));
  const response=page.waitForResponse(r=>r.url().includes('/workspace_clients')&&r.status()===403);
  await selection.selectOption(owner);
  await response;
  const approve=page.getByRole('button',{name:'Approve sandbox schedule'});
  await expect(approve).toBeDisabled();
  await page.unroute(filter);
  await page.locator('.flow-canvas').getByRole('button',{name:/try again|retry/i}).click();
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(page.getByRole('dialog')).toContainText('Haven Coffee');
  await expect(page.getByRole('dialog')).toContainText('Sandbox');
});


test('alternate scenarios leave the common choices reachable by keyboard',async({page})=>{
  await page.goto('/#automation');
  const alternate=page.getByLabel('Other situations').first();
  await alternate.selectOption('disputed');
  const choices=page.getByRole('radiogroup',{name:'Test scenario'}).first();
  await expect(choices.locator('[aria-checked=true]')).toHaveCount(0);
  await expect(choices.locator('.glide')).toHaveCSS('opacity','0');
  await alternate.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(choices.getByRole('radio',{name:'Unpaid',exact:true})).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(choices.getByRole('radio',{name:'Partly paid'})).toBeChecked();
  await expect(alternate).toHaveValue('');
});

for(const failure of [401,403]) {
  test('pagination keeps one date and clears the preview if access changes to '+failure,async({page})=>{
    const requests:string[]=[];
    await page.clock.setFixedTime(new Date('2027-01-17T15:56:00Z'));
    await page.route('**/group-collection/preview',async route=>{
      const {after,as_of}=route.request().postDataJSON();
      requests.push(as_of);
      if(after)return route.fulfill({status:failure,json:{}});
      return route.fulfill({json:{items:[{invoice_id:next,client_id:client,invoice_number:'INV-SECRET',
        due_date:'2027-01-20',currency:'PHP',outstanding_minor:125050,forecast:{
          issue_date:'2027-01-01',payment_status:'unpaid',reply_observed:false,digest:'a'.repeat(64),
          discovery_hold:'missed_date',simulation:[],occurrences:[],
        }}],next_after:next}});
    });
    await setup(page,'owner',true);
    for(const [box,item] of [['Invoice folders','All folders'],['Choose clients','Haven Coffee']] as const){
      await page.getByRole('button',{name:new RegExp(box)}).click();
      await page.getByLabel(item,{exact:true}).check();
      await page.getByRole('button',{name:'Save changes'}).click();
    }
    const date=page.getByLabel('Check from',{exact:false});
    await expect(date).toHaveValue('2027-01-17');
    await page.getByRole('button',{name:'Preview matches'}).click();
    await page.getByRole('button',{name:/Preview INV-SECRET/}).click();
    await page.clock.setFixedTime(new Date('2027-01-17T16:01:00Z'));
    await page.getByRole('dialog').getByRole('button',{name:'Show on map'}).click();
    await expect(page.locator('.match-trace')).toContainText('INV-SECRET');
    await expect.soft(date).toHaveValue('2027-01-17',{timeout:500});
    await page.getByRole('button',{name:'More invoices'}).click();
    await expect(page.locator('.matches').getByRole('alert')).toBeVisible();
    expect.soft(requests).toEqual(['2027-01-17','2027-01-17']);
    await expect(page.getByText(/INV-SECRET/)).toHaveCount(0);
    await expect(page.locator('.match-trace')).toHaveCount(0);
    await expect(page.getByRole('button',{name:'More invoices'})).toHaveCount(0);
  });
}

test('denied workflow control also clears the invoice selected on the map',async({page})=>{
  await page.clock.setFixedTime(new Date('2027-01-17T02:00:00Z'));
  const {controls}=await openWorkflow(page);
  await page.route('**/group-collection/preview',route=>route.fulfill({json:{items:[{
    invoice_id:next,client_id:client,invoice_number:'INV-PRIVATE',due_date:'2027-01-20',
    currency:'PHP',outstanding_minor:125050,forecast:{
      issue_date:'2027-01-01',payment_status:'unpaid',reply_observed:false,digest:'a'.repeat(64),
      discovery_hold:'missed_date',simulation:[],occurrences:[],
    }}],next_after:next}}));
  await page.route('**/workflows/*/control',route=>route.fulfill({status:403,json:{}}));
  await page.getByRole('button',{name:'Preview matches'}).click();
  await page.getByRole('button',{name:/Preview INV-PRIVATE/}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Show on map'}).click();
  await expect(page.locator('.match-trace')).toContainText('INV-PRIVATE');
  await controls.getByRole('button',{name:'Pause',exact:true}).click();
  await dialog.getByRole('button',{name:'Confirm pause'}).click();
  await expect(page.getByRole('alert').filter({hasText:/role and workspace/})).toBeVisible();
  await expect(page.getByText(/INV-PRIVATE/)).toHaveCount(0);
  await expect(page.locator('.match-trace,.match-balance')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'More invoices'})).toHaveCount(0);
});
