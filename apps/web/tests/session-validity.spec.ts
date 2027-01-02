import {test,expect} from '@playwright/test';
import {answerSender, editLine, setDetails} from './helpers';
import {prepare, identity, skipSetupToHome} from './sessionFixture';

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
  await skipSetupToHome(page);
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
  await skipSetupToHome(page);
  await page.goto('/#settings/invoice-defaults');
  await page.getByLabel('Sender name').fill('Pending sender');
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
  await skipSetupToHome(page);
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  await page.context().clearCookies();
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
});

for(const problem of ['rejected','malformed','damaged','stalled'] as const) {
  test('a '+problem+' Android vault read offers a reset and keeps templates closed',async ({page})=>{
    const state={reset:false};
    await page.exposeFunction('readVault',()=>{
      if(state.reset)return {value:null};
      if(problem==='stalled')return new Promise<never>(()=>{});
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
    await expect(page.getByRole('alert')).toContainText('secure storage',{timeout:14500});
    await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
    await expect(page.getByLabel('Email address')).toHaveCount(0);
    expect(state.reset).toBe(false);
    await page.getByRole('button',{name:'Vayad home'}).click();
    await expect(page.getByRole('button',{name:'Browse templates'})).toHaveCount(0);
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

for (const delayed of [false,true]) test(delayed
  ? 'a pending account check locks the editor at expiry and resumes after verification'
  : 'a successful refresh keeps the editor available beyond the previous expiry',async({page})=>{
  await page.clock.install({time:new Date('2026-12-21T02:15:00Z')});
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  const user={id:identity(1),role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}};
  const refreshed=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:user.id,aal:'aal1',exp:2147483647})).toString('base64url'),'new'].join('.');
  await page.route('**/auth/v1/token**',route=>route.fulfill({json:{
    user,access_token:refreshed,refresh_token:'next',token_type:'bearer',expires_in:3600,
  }}));
  // getUser alone no longer unlocks the editor. Hold the second check explicitly
  // to cover both sides of the old grant's expiry without racing the test clock.
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const check = '**/rpc/account_deletion_status';
  const pending = page.waitForRequest(check);
  const verified = page.waitForResponse(check);
  await page.route(check, async route => {
    expect(route.request().headers().authorization).toBe('Bearer '+refreshed);
    if (delayed) await hold;
    await route.fallback();
  });
  await page.clock.fastForward(3_550_000);
  await pending;
  if (delayed) {
    // Resume after sleep without firing the 10-second request timeout.
    await page.clock.setSystemTime(new Date("2026-12-21T03:16:00Z"));
    await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
    await expect(page.locator('.bill-to')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('verify your session');
    release();
  }
  expect((await verified).ok()).toBe(true);
  if (!delayed) await page.clock.fastForward(70_000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.bill-to')).toBeVisible();
  await expect(page.getByText(/verify your session/)).toHaveCount(0);
});

for (const failure of ['restart', 'logout read', 'logout clear']) {
test('retrying an Android vault failure preserves the saved session and its spot during ' + failure,async({page})=>{
  let value:string|null=null;
  let blocked=false;
  await page.exposeFunction('readSavedSignIn',()=>{
    if(blocked && failure !== 'logout clear')throw new Error('Locked');
    return {value};
  });
  await page.exposeFunction('writeSavedSignIn',(update:{value:string})=>{value=update.value;});
  await page.exposeFunction('clearSavedSignIn',()=>{
    if (blocked && failure === 'logout clear') throw new Error('Locked');
    value=null;
  });
  await page.addInitScript(()=>{
    const VayadSecureSession={read:Reflect.get(window,'readSavedSignIn'),write:Reflect.get(window,'writeSavedSignIn'),clear:Reflect.get(window,'clearSavedSignIn')};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  const records=()=>page.evaluate(id=>[localStorage.getItem('vayad.accountSlots.v1'),localStorage.getItem('vayad.record-version.'+id)],identity(1));
  const before=await records();
  expect(before.every(Boolean)).toBe(true);
  const saved=value;
  expect(saved).toBeTruthy();
  if (failure === 'restart') {
    blocked=true;
    await page.goto('/#signin');
    await page.reload();
  } else {
    await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
    blocked=true;
    await page.getByRole('button',{name:'Log out',exact:true}).click();
  }
  await expect(page.getByRole('alert')).toContainText('secure storage',{timeout:14500});
  expect(value).toEqual(saved);
  expect(await records()).toEqual(before);
  blocked=false;
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.app-header')).toBeVisible();
  expect(value).toEqual(saved);
});
}

test('a rejected totals session closes an open editor, keeps what was typed and writes nothing afterwards',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const path='**/api/v1/draft/invoice-totals';
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  await page.route(path,async route=>{
    await wait;
    await route.fulfill({status:401,json:{detail:'Sign in again'}});
  });
  const pending=page.waitForRequest(path);
  await page.goto('/#invoices/new');
  await pending;
  await page.locator('.bill-to').click();
  await page.getByRole('searchbox',{name:'Find or add a client'}).fill('Not for another session');
  await page.keyboard.press('Enter');
  release();
  await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible({timeout:3500});
  await expect(page.locator('.bill-to,.app-header,[role=dialog]')).toHaveCount(0);
  // What was typed until then waits for the same person. After the lock nothing is written anymore.
  const stored=()=>page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(1));
  const locked=await stored();
  expect(locked).toContain('Not for another session');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  expect(await stored()).toBe(locked);
  await page.getByRole('button',{name:'Sign in again'}).click();
  await expect(page.getByLabel('Email address')).toBeEditable();
});

test('a temporary totals outage keeps the authenticated draft editable',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const path='**/api/v1/draft/invoice-totals';
  await page.route(path,r=>r.fulfill({status:503,json:{detail:'Totals unavailable'}}));
  const pending=page.waitForResponse(path);
  await page.goto('/#invoices/new');
  await pending;
  await setDetails(page,{client:'Still editing'});
  await expect.poll(()=>page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(1))).toContain('Still editing');
  await expect(page.locator('.bill-to')).toContainText('Still editing');
});

for (const status of [401,403] as const) {
  test('a draft PDF response distinguishes a rejected session from a design restriction '+status, async({page})=>{
    const {login}=await prepare(page);
    await login();
    await page.getByText('Skip for now').click();
    const path='**/templates/VAY-001/draft.pdf*';
    await page.route(path,route=>route.fulfill({status,json:{detail:'No access'}}));
    await page.goto('/#invoices/new');
    await editLine(page,1,{description:'Website'});
    await page.getByRole('button',{name:'Review',exact:true}).click();
    await answerSender(page);
    await page.getByRole('button',{name:'Download PDF'}).click();
    if (status===401) {
      await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible();
      await expect(page.locator('.app-header,.bill-to,[role=dialog]')).toHaveCount(0);
    } else {
      await expect(page.getByText(/Check your account’s access to this design/)).toBeVisible();
      await expect(page.getByRole('button',{name:'Try again'})).toBeEnabled();
    }
  });
}

test('a rejected profile read locks the account and explains what signing out clears',async({page})=>{
  const {login}=await prepare(page,true);
  await page.route('**/rest/v1/business_profiles*',r=>r.fulfill({status:401,json:{message:'Sign in again'}}));
  await login();
  await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible();
  await expect(page.getByText(/clears.*invoice.*contacts/i)).toBeVisible();
  await expect(page.locator('.app-header,.step-guide,.bill-to')).toHaveCount(0);
  await page.unroute('**/rest/v1/business_profiles*');
  await page.getByRole('button',{name:'Sign in again'}).click();
  await login();
  await expect(page.getByText('Skip for now')).toBeVisible();
});

for (const denied of ['new','previous','late plan'] as const) {
  test('a '+denied+' session denial during refresh respects the newest verification',async({page})=>{
    const {login}=await prepare(page);
    await login();
    await skipSetupToHome(page);
    await page.goto('/#invoices/new');
    await expect(page.locator('.bill-to')).toBeVisible();
    // Use the installed SDK with our isolated auth server. Control when the
    // refreshed identity is verified and when the private response arrives.
    const client='/apps/web/src/utils/supabase/client.ts';
    const user={id:identity(1),role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}};
    const refreshed=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:user.id,aal:'aal1',exp:2147483647})).toString('base64url'),'second'].join('.');
    const path=denied==='late plan'?'**/api/v1/capabilities':'**/rest/v1/business_profiles*';
    let releaseRead!:()=>void;
    let releaseCheck!:()=>void;
    const waitingRead=new Promise<void>(resolve=>{releaseRead=resolve;});
    const waitingCheck=new Promise<void>(resolve=>{releaseCheck=resolve;});
    await page.route('**/auth/v1/token**',r=>r.fulfill({json:{
      user,access_token:refreshed,refresh_token:'next',token_type:'bearer',expires_in:3600,
    }}));
    await page.route('**/auth/v1/user',async r=>{
      await waitingCheck;
      await r.fulfill({json:user});
    });
    await page.route(path,async r=>{
      await waitingRead;
      await r.fulfill({status:401,json:{message:'Session no longer valid'}});
    },{times:1});
    async function startRead() {
      const sent=page.waitForRequest(path);
      await page.evaluate(async({client,plan})=>{
        if(plan) {document.dispatchEvent(new Event('visibilitychange'));return;}
        const {workspace}=await import(client);
        void workspace.from('business_profiles').select('id').limit(1).then(()=>{});
      },{client,plan:denied==='late plan'});
      expect((await sent).headers().authorization?.endsWith('.second')).toBe(denied==='new');
    }
    if (denied!=='new') await startRead();
    const checking=page.waitForRequest('**/auth/v1/user');
    await page.evaluate(async client=>{const {workspace}=await import(client);void workspace.auth.refreshSession();},client);
    await checking;
    if (denied==='new') await startRead();
    const verify=async()=>{
      const done=page.waitForResponse('**/auth/v1/user');
      releaseCheck();
      await (await done).finished();
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    };
    if (denied==='late plan') await verify();
    const rejected=page.waitForResponse(path);
    releaseRead();
    await (await rejected).finished();
    if (denied!=='late plan') {
      await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible({timeout:3000});
      await verify();
    }
    if (denied==='new') {
      await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible();
      await expect(page.locator('.bill-to')).toHaveCount(0);
    } else {
      await expect(page.locator('.bill-to')).toBeVisible();
      await setDetails(page,{client:'Latest account'});
      await expect(page.locator('.bill-to')).toContainText('Latest account');
    }
  });
}
