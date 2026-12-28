import {expect, test, type Page} from '@playwright/test';
import {answerSender, editLine, setDetails} from './helpers';
import {identity,prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:390,height:844}});

const action = (page:Page, name:string) => page.getByRole('button',{name,exact:true});
async function signIn(page:Page,path:string) {
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#'+path);
}

test('clearing a device also clears the same signed-in draft in another tab',async ({page,context})=>{
  await signIn(page,'invoices/new');
  const key='vayad.draft.'+identity(1);
  await setDetails(page,{client:'Private content'});
  await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toContain('Private content');
  const other=await context.newPage();
  await other.goto('/#home');
  await skipSetupToHome(other);
  await other.goto('/#settings/data');
  await action(other,'Clear data on this device').click();
  await other.getByRole('dialog').getByRole('button',{name:'Clear',exact:true}).click();
  await expect(other.getByRole('status').filter({hasText:/This device is cleared/})).toBeVisible();
  await expect(page.locator('.bill-to')).not.toContainText('Private content');
  await expect(page.locator('.bill-to')).toBeVisible();
  await expect(page.locator('.bill-to')).not.toContainText('Private content');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
});

/** The editor shows Back in place of the gear, so go back first. */
async function openSettings(page:Page) {
  await page.getByRole('banner').getByRole('button',{name:/^Back to/}).click();
  await action(page,'Settings').click();
}

// Change storage in this tab to simulate another tab's clear before the storage event arrives.
for (const kind of ['draft','draft-sender','contacts'] as const) {
  test('a delayed clear notification cannot restore account '+kind,async({page})=>{
    const path={draft:'invoices/new','draft-sender':'settings/invoice-defaults',contacts:'clients'}[kind];
    await signIn(page, path);
    if(kind==='draft') {
      await setDetails(page,{client:'Erased client'});
      await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toContain('Erased client');
    } else if(kind==='contacts') {
      await action(page,'Add client').first().click();
      await page.getByLabel('Client name').fill('Old client');
    } else {
      await page.getByLabel('Sender name').fill('Old studio');
    }
    const key='vayad.'+kind+'.'+identity(1);
    await page.evaluate(key=>{
      localStorage.setItem('vayad.record-version.00000000-0000-4000-8000-000000000001',crypto.randomUUID());
      localStorage.removeItem(key);
    },key);
    if(kind==='draft') await setDetails(page,{currency:'USD'});
    if(kind==='draft-sender') await action(page,'Save sender name').click();
    if(kind==='contacts') await action(page,'Save client').click();
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBeNull();
  });
}

for(const blocked of [false,true]) {
  test(blocked ? 'a blocked clear leaves the open draft intact' : 'clearing still works when storage has no free capacity',async({page})=>{
    await signIn(page, 'invoices/new');
    await setDetails(page,{client:'Independent studio'});
    await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toContain('Independent studio');
    await openSettings(page);
    await page.getByRole('button',{name:/Data & storage/i}).click();
    await page.evaluate(blocked=>{
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key.startsWith('vayad.') && (blocked || (this.getItem(key)?.length ?? 0)<value.length)){
          throw new DOMException('Quota exceeded','QuotaExceededError');
        }
        return original.call(this,key,value);
      };
    },blocked);
    await action(page,'Clear data on this device').click();
    await page.getByRole('dialog').getByRole('button',{name:'Clear',exact:true}).click();
    const message=page.getByRole('status').filter({hasText:blocked?/couldn’t clear/:/This device is cleared/});
    await expect(message).toBeVisible();
    await page.evaluate(()=>{location.hash='#invoices/new';});
    if(blocked)await expect(page.locator('.bill-to')).toContainText('Independent studio');
    else {
      await page.reload();
      await expect(page.locator('.bill-to')).toBeVisible();
      await expect(page.locator('.bill-to')).not.toContainText('Independent studio');
      expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toBeNull();
    }
  });
}

test('a browser-wide clear retires stale edits from an open account tab',async({page,context})=>{
  await signIn(page, 'invoices/new');
  await setDetails(page,{client:'First customer'});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toContain('First customer');
  const tab=await context.newPage();
  await tab.goto('http://127.0.0.1:4174/#home');
  await skipSetupToHome(tab);
  await tab.goto('/#invoices/new');
  await expect(tab.locator('.bill-to')).toContainText('First customer');
  await page.evaluate(()=>localStorage.clear());
  await expect(tab.locator('.bill-to')).not.toContainText('First customer');
  await expect(tab.locator('.bill-to')).toBeVisible();
  await expect(tab.locator('.bill-to')).not.toContainText('First customer');
  expect(await tab.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toBeNull();
});

test('export includes unsaved edits when quota is exhausted and rejects copies after a reset',async({page})=>{
  await signIn(page, 'invoices/new');
  await setDetails(page,{client:'Old name'});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toContain('Old name');
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='vayad.draft.00000000-0000-4000-8000-000000000001')throw new DOMException('Quota exceeded','QuotaExceededError');
      return original.call(this,key,value);
    };
  });
  await setDetails(page,{client:'Current name'});
  await openSettings(page);
  await page.getByRole('button',{name:/Data & storage/i}).click();
  const pending=page.waitForEvent('download');
  await action(page,'Export device data').click();
  const download=await pending;
  const file=Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8');
  expect(JSON.parse(file).data['vayad.draft.00000000-0000-4000-8000-000000000001']).toContain('Current name');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.00000000-0000-4000-8000-000000000001'))).toContain('Old name');
  // Simulate a delayed event from another tab where the visitor cleared all site data.
  await page.evaluate(()=>localStorage.clear());
  await action(page,'Export device data').click();
  await expect(page.getByRole('alert')).toContainText('Device data could not be read');
  await expect(action(page,'Download backup')).toHaveCount(0);
});

test('Android device export uses the file picker and rechecks account ownership before writing',async({page})=>{
  const writes:string[]=[];
  await page.exposeFunction('storeExport',({ticket,content}:{ticket:string;content:string})=>{
    expect(ticket).toBe('choice');
    writes.push(content);
  });
  await page.addInitScript(()=>{
    let attempt=0;
    let value:string|null=null;
    const VayadSecureSession={read:async()=>({value}),write:async(data:{value:string})=>{value=data.value;},clear:async()=>{value=null;}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android', Plugins:{VayadSecureSession,VayadPDF:{
      choose:({filename}:{filename:string})=>{
        if(filename!=='vayad-device-export.json')throw new Error('unexpected document type');
        attempt++;
        if(attempt===1)return Promise.resolve({cancelled:true});
        if(attempt===3)localStorage.clear();
        return Promise.resolve({ticket:'choice'});
      },
      save:Reflect.get(window,'storeExport'),
    }}}});
  });
  await signIn(page, 'invoices/new');
  await setDetails(page,{client:'Customer record'});
  await openSettings(page);
  await page.getByRole('button',{name:/Data & storage/i}).click();
  await action(page,'Export device data').click();
  await expect(page.getByText('Export canceled.')).toBeVisible();
  expect(writes).toHaveLength(0);
  await action(page,'Export device data').click();
  await expect(page.getByText('File saved.')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0]!).data['vayad.draft.00000000-0000-4000-8000-000000000001']).toContain('Customer record');
  await action(page,'Export device data').click();
  await expect(page.getByRole('alert')).toContainText('Device data could not be read');
  expect(writes).toHaveLength(1);
});

for (const kind of ['invoice PDF','personal records'] as const) {
  for (const target of ['Android picker', 'browser'] as const) {
    test('a reset before the '+target+' handoff blocks the old '+kind, async ({page})=>{
      const isPdf=kind==='invoice PDF';
      const native=target==='Android picker';
      const key='vayad.record-version.'+identity(1);
      const files:string[]=[];
      page.on('download',d=>files.push(d.suggestedFilename()));
      if (native) {
        await page.exposeFunction('writeDocument',()=>files.push('native'));
        await page.addInitScript(key=>{
          let value:string|null=null;
          const VayadSecureSession={read:async()=>({value}),write:async(data:{value:string})=>{value=data.value;},clear:async()=>{value=null;}};
          const VayadPDF={
            choose:async()=>{
              // The picker returns before a pending storage event can update the UI.
              localStorage.setItem(key,crypto.randomUUID());
              return {ticket:'user-choice'};
            },
            save:Reflect.get(window,'writeDocument'),
          };
          Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession,VayadPDF}}});
        },key);
      }
      const endpoint=isPdf?'**/templates/VAY-001/draft.pdf*':'**/rest/v1/rpc/export_personal_records';
      let fetched=false;
      await page.route(endpoint,async route=>{
        fetched=true;
        if(!native) await page.evaluate(k=>localStorage.setItem(k,crypto.randomUUID()),key);
        if(isPdf)return route.fulfill({contentType:'application/pdf',body:'%PDF-1.4\ncontent\n%%EOF'});
        return route.fulfill({json:{version:1,exported_at:'2026-12-19T12:00:00Z',drafts:[],clients:[],recurring_drafts:[],
          recurring_runs:[],privacy_requests:[],business_profile:null}});
      });
      await signIn(page,isPdf?'invoices/new':'settings/data');
      if(isPdf) {
        await editLine(page,1,{description:'Website'});
        await action(page,'Review').click();
        await answerSender(page);
      }
      await action(page,isPdf?'Download PDF':'Download personal records').click();
      await expect.poll(()=>fetched).toBe(true);
      const result=isPdf?/PDF unavailable|device data changed/i:/Could not finish saving|Download incomplete|device data changed/i;
      await expect(page.getByText(result).first()).toBeVisible();
      expect(files).toEqual([]);
    });
  }
}

for(const acceptLoss of [false,true]) {
  test('a full device on upgrade protects the previous draft until '+(acceptLoss?'confirmed logout':'a successful retry'),async({page})=>{
    const {login}=await prepare(page);
    const key='vayad.draft.'+identity(1);
    await page.evaluate(k=>{
      localStorage.setItem(k,JSON.stringify({currency:'PHP',clientName:'Previous client',lines:[{description:'Editing'}]}));
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(name,value) {
        if(name.startsWith('vayad.record-version.'))throw new DOMException('No space left','QuotaExceededError');
        return set.call(this,name,value);
      };
      Reflect.set(window,'restoreStorage',()=>{Storage.prototype.setItem=set;});
    },key);
    await login();
    await expect(page.getByRole('alert')).toContainText('Device storage is full');
    await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
    await action(page,'Log out').click();
    const confirmation=page.getByRole('dialog');
    await expect(confirmation).toContainText('removes this account’s open invoice, contacts and chats');
    await confirmation.getByRole('button',{name:'Cancel'}).click();
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toContain('Previous client');
    if(acceptLoss) {
      await action(page,'Log out').click();
      await confirmation.getByRole('button',{name:'Log out and clear'}).click();
      await expect(page.getByLabel('Email address')).toBeEditable();
      await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
    } else {
      await page.evaluate(()=>Reflect.get(window,'restoreStorage')());
      await action(page,'Try again').click();
      await skipSetupToHome(page);
      await page.goto('/#invoices/new');
      await expect(page.locator('.bill-to')).toContainText('Previous client');
    }
  });
}

for (const change of ['reset','logout','navigate','current'] as const) {
  test('Premium print from the review rechecks the document after '+change,async ({page})=>{
    const now = Date.UTC(2026,11,21,4);
    await page.clock.install({time:new Date(now)});
    const {login}=await prepare(page,true);
    await login();
    await page.getByText('Skip for now').click();
    // Skip finishes a Back navigation. Follow Home's action after that navigation has finished.
    await action(page,'New invoice').click();
    await editLine(page,1,{description:'Website'});
    await action(page,'Review').click();
    await answerSender(page);
    await page.getByRole('button',{name:'More for this invoice'}).click();
    const print=page.getByRole('menuitem',{name:'Print',exact:true});
    await expect(print).toBeEnabled();
    await page.clock.pauseAt(now+120_000);
    const title=await page.title();
    await page.evaluate(()=>{
      const printed:string[]=[];
      Object.assign(window,{printed,print:()=>{
        printed.push(document.title);
        window.dispatchEvent(new Event('afterprint'));
      }});
    });
    // The invoice is saved before it is printed. The change comes while that save is on its way.
    let answer=()=>{};
    const changed=new Promise<void>(resolve=>{answer=resolve;});
    await page.route('**/api/v1/personal/drafts/*',async r=>{ await changed; await r.fallback(); });
    await Promise.all([page.waitForRequest('**/api/v1/personal/drafts/*'), print.click()]);
    await expect(print).toBeHidden();
    // Leaving the page stops the save at once, so its end is awaited from before the change.
    const isSave=(request:{url():string})=>request.url().includes('/api/v1/personal/drafts/');
    const over=Promise.race([page.waitForEvent('requestfinished',isSave), page.waitForEvent('requestfailed',isSave)]);
    if (change==='reset') await page.evaluate(id=>localStorage.setItem('vayad.record-version.'+id,crypto.randomUUID()),identity(1));
    if (change==='logout') await page.context().clearCookies();
    if (change==='navigate') await page.evaluate(()=>{location.hash='#clients';});
    answer();
    await over;
    const printed=async()=>{ await page.clock.runFor(150); return await page.evaluate(()=>Reflect.get(window,'printed')); };
    if (change==='current') await expect.poll(printed).toEqual(['invoice-INV-0001']);
    // As many looks as the print above may need.
    else for(let look=0;look<8;look++) expect(await printed()).toEqual([]);
    expect(await page.title()).toBe(change==='navigate'?'Clients · Vayad':title);
  });
}

/* A shared computer: the page is closed when the sign-in ends, so nothing on screen can clear up. */
const kept = (page:Page) => page.evaluate(()=>Object.keys(localStorage).filter(key=>key.endsWith('00000000-0000-4000-8000-000000000001')).sort());
async function leaveRecords(page:Page) {
  const session=await prepare(page);
  await session.login();
  await skipSetupToHome(page);
  await page.goto('/#invoices/new');
  await setDetails(page,{client:'Private content'});
  await expect.poll(()=>kept(page)).toContain('vayad.draft.'+identity(1));
  // The kinds other screens store, and one that doesn't exist yet.
  await page.evaluate(()=>{ for(const kind of ['profile','contacts','chats','draft.demo','later']) localStorage.setItem('vayad.'+kind+'.00000000-0000-4000-8000-000000000001','{"accountNumber":"0001"}'); });
  await page.goto('about:blank');
  return session;
}

test('a sign-in ended from another device takes its records from a browser that was closed',async({page})=>{
  await leaveRecords(page);
  await page.route('**/auth/v1/user',route=>route.fulfill({status:403,json:{error_code:'session_not_found',msg:'Session not found'}}));
  await page.goto('/');
  await expect.poll(()=>kept(page)).toEqual([]);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.preferences'))).not.toBeNull();
});

test('an offline start keeps the draft for the same person',async({page})=>{
  await leaveRecords(page);
  await page.route('**/auth/v1/user',route=>route.abort());
  await page.goto('/#invoices/new');
  await expect(page.getByText('We couldn’t verify your session.',{exact:false})).toBeVisible();
  expect(await kept(page)).toContain('vayad.draft.'+identity(1));
  await page.unroute('**/auth/v1/user');
  await action(page,'Try again').click();
  await expect(page.locator('.bill-to')).toContainText('Private content');
});

test('the next person to get in on a shared computer finds nothing of the last one',async({page,context})=>{
  const session=await leaveRecords(page);
  await context.clearCookies();
  await page.goto('/#signin');
  await expect(page.getByLabel('Email address')).toBeVisible();
  expect(await kept(page)).toContain('vayad.draft.'+identity(1));
  await session.login(2);
  // Free keeps one account on a device. Someone it has no place for sees nothing and takes nothing: the
  // last person may only have mistyped their address, and nobody else has their invoice.
  await expect(page.getByRole('heading',{name:'Device limit reached'})).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Private content');
  expect(await kept(page)).toContain('vayad.draft.'+identity(1));
  // This account left nothing here, so leaving has nothing to ask.
  await action(page,'Use another account').click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(await kept(page)).toContain('vayad.draft.'+identity(1));
  // With a place on the device, the next person starts with a clean one.
  session.setPaid(true);
  await session.login(2);
  // The header can appear while the new account's profile loads. Setup replaces it.
  const skip = action(page,'Skip for now');
  await expect(skip).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Private content');
  await expect.poll(()=>kept(page)).toEqual([]);
  await skip.click();
  await expect(page.locator('.app-header')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Private content');
  expect(await kept(page)).toEqual([]);
});
