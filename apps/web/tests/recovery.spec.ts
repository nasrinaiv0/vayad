import {expect, test} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:320,height:640}, reducedMotion:'reduce'});
const active = {status:'active', request_id:null, delete_at:null, can_reactivate:false, ready:true};
const pending = {...active,status:'pending',request_id:identity(12),delete_at:'2099-10-11T11:12:13.000000Z'};

for (const foreign of [false, true]) test(foreign
  ? 'reactivation cannot displace another account’s locked work'
  : 'a fresh session requires explicit reactivation before any workspace or onboarding', async ({page}) => {
  const {login,requests} = await prepare(page);
  let restored = false;
  await page.route('**/rpc/account_deletion_status', r=>r.fulfill({json:restored ? active : {...pending,can_reactivate:true}}));
  await page.route('**/rpc/reactivate_account', r=>{
    expect(r.request().postDataJSON()).toEqual({p_request:pending.request_id});
    restored = true;
    return r.fulfill({json:true});
  });
  await page.evaluate(({first,second,foreign})=>{
    localStorage.setItem('vayad.draft.'+first,'a');
    if(foreign) localStorage.setItem('vayad.draft.'+second,'b');
  },{first:identity(1),second:identity(2),foreign});
  await login();
  await expect(page.getByRole('heading',{name:'Account scheduled for deletion'})).toBeVisible();
  await expect(page.locator('time')).toHaveAttribute('datetime',pending.delete_at);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('vayad.draft.')))).toEqual(foreign ? ['vayad.draft.'+identity(2)] : []);
  await page.reload();
  await expect(page.getByRole('button',{name:'Reactivate account'})).toBeEnabled();
  expect(restored).toBe(false);
  expect(requests).toEqual([]);
  await page.screenshot({path:test.info().outputPath('pending.png')});
  await page.getByRole('button',{name:'Reactivate account'}).click();
  if(foreign){
    await expect(page.getByRole('heading',{name:'Device limit reached'})).toBeVisible();
    await expect(page.locator('.app-header,.onboarding')).toHaveCount(0);
    await page.getByRole('button',{name:'Use another account'}).click();
    await expect(page.getByLabel('Email address')).toBeVisible();
    expect(await page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(2))).toBe('b');
  } else {
    await expect(page.getByText('Skip for now')).toBeVisible();
  }
  expect(restored).toBe(true);
});

test('scheduling immediately locks the workspace and an old session cannot reactivate', async ({page})=>{
  const {login} = await prepare(page);
  let sent = 0;
  await page.route('**/rpc/account_deletion_status', r=>r.fulfill({json:sent ? pending : active}));
  await page.route('**/rpc/schedule_account_deletion', r=>{sent++;return r.fulfill({json:pending});});
  await page.route('**/rpc/privacy_intake_available', r=>r.fulfill({json:true}));
  await login();
  await page.getByText('Skip for now').click();
  await page.evaluate(()=>{location.hash='#settings/delete';});
  await page.getByRole('button',{name:'Request account deletion'}).click();
  await expect(page.getByRole('dialog')).toContainText('30 days');
  expect(sent).toBe(0);
  await page.getByRole('button',{name:'Schedule deletion'}).click();
  await expect(page.getByText('Account scheduled for deletion')).toBeVisible();
  await expect(page.locator('.app-header,.onboarding')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Reactivate account'})).toHaveCount(0);
  expect(sent).toBe(1);
});

for(const expired of [true,false]) test(expired?'processing has no undo':'malformed status locks the session',async ({page})=>{
  const {login} = await prepare(page);
  await page.route('**/rpc/account_deletion_status',r=>r.fulfill({json:expired ? {...pending,status:'processing'} : {status:'active'}}));
  await login();
  await expect(page.getByText(expired ? 'Recovery period ended' : /verify your session/)).toBeVisible();
  await expect(page.locator('.app-header,.onboarding')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Reactivate account'})).toHaveCount(0);
});
