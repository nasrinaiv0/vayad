import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {editLine, setDetails} from './helpers';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});
const action = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const arrive = async (page: Page) => {
  await page.goto('/');
  await expect(page.getByRole('heading',{name:/Invoicing, minus the fuss/})).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
};

test('the welcome illustration uses an empty invoice and the printed plane in both themes', async ({page}) => {
  await arrive(page);
  const paper = page.locator('.welcome-sheet');
  await expect(paper).toBeVisible();
  expect(await paper.innerText()).not.toMatch(/\d|[₱$€£]|studio|coffee|sample|demo/i);
  await expect(paper).toContainText('Invoice');
  await expect(paper).toContainText('Total');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({colorScheme});
    await expect(paper.locator('svg.brand-mark path').first()).toHaveCSS('fill', 'rgb(209, 185, 57)');
    await expect(paper.locator('svg.brand-mark path').last()).toHaveCSS('fill', 'rgb(0, 0, 0)');
    await expect(page.locator('.welcome-brand svg.brand-mark path').last())
      .toHaveCSS('fill', colorScheme === 'dark' ? 'rgb(246, 247, 250)' : 'rgb(0, 0, 0)');
  }
});

test('local draft survives reload and browser back, with no private, fixture or provider access',async ({page})=>{
  const unexpected:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.host.includes('supabase') || url.pathname.startsWith('/api/')) unexpected.push(url.pathname);
  });
  await page.addInitScript(()=>localStorage.setItem('vayad.draft.11111111-1111-4111-8111-111111111111','private'));
  await arrive(page);
  await action(page,'Create an invoice').click();
  await expect(page).toHaveURL(/#local\/invoices\/new$/);
  await expect(page.locator('.app-header')).toContainText('Local mode');
  await expect(page.locator('.intro,.onboarding,.signin')).toHaveCount(0);
  await setDetails(page,{client:'Moon Studio'});
  await editLine(page,1,{description:'Design',quantity:'2',unit_price:'124.50'});
  await page.reload();
  await expect(page.locator('.bill-to')).toContainText('Moon Studio');
  await action(page,'Review draft').click();
  const dialog=page.getByRole('dialog',{name:'Review draft'});
  await expect(dialog).toContainText('249.00');
  await expect(dialog.getByRole('button',{name:/Save private|Share|Schedule/})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goBack();
  await expect(action(page,'Create an invoice')).toBeVisible();
  await action(page,'Create an invoice').click();
  await expect(page.locator('.bill-to')).toContainText('Moon Studio');
  expect(unexpected).toEqual([]);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.11111111-1111-4111-8111-111111111111'))).toBe('private');
});

test('Standard template starts a local draft, including when the premium collection is unavailable',async ({page})=>{
  await page.route('**/api/v1/designs/collection',route=>route.abort());
  await arrive(page);
  await action(page,'Browse templates').click();
  await expect(page).toHaveURL(/#local\/templates$/);
  await page.getByRole('button',{name:/Standard Included/}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Create an invoice'}).click();
  await expect(page.locator('.editor')).toBeVisible();
  await expect(page).toHaveURL(/#local\/invoices\/new$/);
});

test('local navigation keeps premium and cloud operations inaccessible', async ({page})=>{
  const requests:string[]=[];
  page.on('request',req=>{if(/\/api\/v1\/(personal|capabilities|automation|mail|demo|assistant)|supabase\.co/.test(req.url())) requests.push(req.url());});
  await arrive(page);
  await action(page,'Browse templates').click();
  await expect(page.getByRole('button',{name:/Standard Included/})).toBeVisible();
  await expect(page.locator('.design-tile').nth(1)).toContainText('Premium');
  await page.locator('.design-tile').nth(1).click();
  await expect(page.getByRole('button',{name:'Use for my invoices'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await action(page,'Automation').click();
  await expect(action(page,'Compare plans')).toBeVisible();
  await expect(page).toHaveURL(/#local\/automation$/);
  await action(page,'Settings').click();
  await expect(page.getByRole('heading',{name:'Settings'})).toBeVisible();
  await expect(action(page,'Connected Accounts')).toHaveCount(0);
  await action(page,'Close settings').click();
  await action(page,'Sign in').click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  await page.goBack();
  await expect(action(page,'Compare plans')).toBeVisible();
  expect(requests).toEqual([]);
});

test('sign in is explicit and the brand returns to the start',async ({page})=>{
  await arrive(page);
  await action(page,'Sign in').click();
  await expect(page).toHaveURL(/#signin$/);
  await expect(page.getByLabel('Email address')).toBeEditable();
  await action(page,'Vayad home').click();
  await expect(action(page,'Browse templates')).toBeVisible();
});

for(const colorScheme of ['dark','light'] as const) {
  test('entry controls, motion, contrast and target sizes at every breakpoint in '+colorScheme,async ({page})=>{
    await page.emulateMedia({colorScheme,reducedMotion:'no-preference'});
    await arrive(page);
    const scene=page.locator('.welcome-page');
    await expect(page.locator('.welcome-top button')).toHaveCount(0);
    await expect(page.getByRole('button',{name:/play|pause/i})).toHaveCount(0);
    await expect.poll(()=>scene.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations===Infinity && a.playState==='running').length)).toBeGreaterThan(2);
    for (const [width,height] of [[320,568],[390,844],[430,932],[834,1194],[1440,900],[844,390]] as const) {
      await page.setViewportSize({width,height});
      await expect.poll(()=>page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
      for (const label of ['Sign in','Create an invoice','Browse templates']) {
        const button=action(page,label);
        await expect(button).toBeVisible();
        if (height >= 568) await expect(button).toBeInViewport({ratio:1});
        const box=await button.boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        if (width<=430) expect(box!.y).toBeGreaterThan(height/2);
      }
    }
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(page.locator('.welcome-top button')).toHaveCount(0);
    expect(await scene.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.effect?.getTiming().iterations===Infinity).length)).toBe(0);
    const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    expect(audit.violations).toEqual([]);
  });
}

test('the glider completes a visible loop and the desktop header stays clear of the artwork',async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await arrive(page);
  for (const [width,height] of [[320,568],[390,844],[428,926],[844,390],[1024,768],[1440,900]] as const) {
    await page.setViewportSize({width,height});
    const result=await page.locator('.welcome-plane').evaluate(plane=>{
      const loop=plane.getAnimations()[0]!;
      if(loop.playState!=='running'||loop.effect?.getTiming().iterations!==Infinity) throw new Error('Glider must loop automatically');
      const time=Number(loop.effect!.getTiming().duration);
      const frames=Array.from({length:61},(_,i)=>{
        loop.currentTime=time*i/60;
        const box=plane.getBoundingClientRect();
        return {x:box.x+box.width/2,y:box.y+box.height/2,left:box.left,right:box.right};
      });
      const rect=(name:string)=>document.querySelector(name)!.getBoundingClientRect();
      return {frames, top:rect('.welcome-top').bottom, bottom:rect('.policy-links').top,
        copyCenter:(rect('.welcome-title').top+rect('.welcome-actions').bottom)/2,
        artCenter:(rect('.welcome-scene').top+rect('.welcome-scene').bottom)/2};
    });
    const {frames,top,bottom,copyCenter,artCenter}=result;
    const xs=frames.map(f=>f.x), ys=frames.map(f=>f.y);
    expect(Math.max(...xs)-Math.min(...xs)).toBeGreaterThan(Math.min(180,width*.55));
    expect(Math.max(...ys)-Math.min(...ys)).toBeGreaterThan(120);
    expect(Math.min(...ys)).toBeGreaterThan(top);
    expect(Math.max(...ys)).toBeLessThan(bottom);
    expect(Math.min(...frames.map(f=>f.left)),String(width)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...frames.map(f=>f.right)),String(width)).toBeLessThanOrEqual(width+1);
    expect(xs[0]).toBeCloseTo(xs.at(-1)!,0);
    expect(ys[0]).toBeCloseTo(ys.at(-1)!,0);
    if (width>=1024) expect(Math.abs(copyCenter-artCenter)).toBeLessThan(height*.06);
  }
});

test('local designs lead with the usable invoice and automation demonstrates all four stops',async ({page})=>{
  await arrive(page);
  await action(page,'Browse templates').click();
  await expect(page.getByRole('button',{name:/Standard Included/})).toBeInViewport();
  await expect(page.locator('.designs-plan')).toHaveCount(0);
  await action(page,'Automation').click();
  const preview=page.locator('.automation-flight');
  await expect(preview.getByRole('listitem')).toHaveText(['Schedule','Invoice template','Client','Email preview']);
  await expect(preview.locator('.flight-course svg').first()).toBeVisible();
  await expect(preview.getByRole('button')).toHaveCount(0);
  const trail=preview.locator('.flight-thread path').last();
  await expect(trail).toHaveAttribute('stroke-dashoffset',/.+/);
  const start=await trail.getAttribute('stroke-dashoffset');
  await expect.poll(()=>trail.getAttribute('stroke-dashoffset')).not.toBe(start);
  await expect(action(page,'Compare plans')).toBeVisible();
});

test('local settings, download and clear are isolated from accounts and other open tabs',async ({page,context})=>{
  const privateKey='vayad.draft.11111111-1111-4111-8111-111111111111';
  const requests:string[]=[];
  context.on('request',req=>{if(/\/api\/v1|supabase\.co/.test(req.url()))requests.push(new URL(req.url()).pathname);});
  await arrive(page);
  await page.evaluate(key=>localStorage.setItem(key,'never-export-me'),privateKey);
  await action(page,'Create an invoice').click();
  await setDetails(page,{client:'Guest in this browser'});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('Guest in this browser');
  const tab=await context.newPage();
  await tab.goto('http://127.0.0.1:4174/#local/invoices/new');
  await expect(tab.locator('.bill-to')).toContainText('Guest in this browser');
  await action(page,'Settings').click();
  for(const label of ['Two-factor authentication','Active sessions','Profile','Delete Account','Plan & Usage']){
    await expect(page.getByRole('button',{name:label,exact:true})).toHaveCount(0);
  }
  await page.getByRole('button',{name:/Data & storage/i}).click();
  await expect(page.getByText('Synchronization',{exact:true})).toHaveCount(0);
  const pending=page.waitForEvent('download');
  await action(page,'Export device data').click();
  const download=await pending;
  const text=await (await download.createReadStream()).toArray();
  const contents=Buffer.concat(text).toString('utf8');
  expect(contents).toContain('Guest in this browser');
  expect(contents).not.toContain('never-export-me');
  await action(page,'Clear data on this device').click();
  await page.getByRole('dialog').getByRole('button',{name:'Clear',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:/cleared/})).toBeVisible();
  await expect(tab.locator('.bill-to')).not.toContainText('Guest in this browser');
  expect(await page.evaluate(key=>localStorage.getItem(key),privateKey)).toBe('never-export-me');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBeNull();
  await page.goto('/#local/settings/delete');
  await expect(page.getByRole('heading',{name:'Settings',exact:true})).toBeVisible();
  expect(requests).toEqual([]);
});

test('local setup explains the guest workflow and keeps every illustration looping',async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/#local/home');
  await page.getByRole('button',{name:/Quick setup/}).click();
  await expect(page.locator('.fox-walk')).toHaveCSS('animation-iteration-count','infinite');
  await page.getByLabel('Your name').fill('Studio North');
  await action(page,'Continue').click();
  await action(page,'Continue').click();
  await action(page,'Finish setup').click();
  await expect(page.locator('.device-setup')).toContainText('this browser');
  await expect(page.locator('.device-setup')).not.toContainText(/PDF|log out/i);
  await action(page,'Start invoicing').click();
  await expect(page).toHaveURL(/#local\/invoices\/new$/);
});

// Change storage in this tab to simulate another tab's clear before the storage event arrives.
for (const kind of ['draft','draft-sender','contacts'] as const) {
  test('a delayed clear notification cannot restore local '+kind,async({page})=>{
    const path={draft:'invoices/new','draft-sender':'settings/invoice-defaults',contacts:'clients'}[kind];
    await page.goto('/#local/'+path);
    if(kind==='draft') {
      await setDetails(page,{client:'Erased client'});
      await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('Erased client');
    } else if(kind==='contacts') {
      await action(page,'Add client').click();
      await page.getByLabel('Client name').fill('Old client');
    } else {
      await page.getByLabel('Draft sender name').fill('Old studio');
    }
    const key='vayad.'+kind+'.local-v1';
    await page.evaluate(key=>{
      localStorage.setItem('vayad.local-cleared',crypto.randomUUID());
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
    await page.goto('/#local/invoices/new');
    await setDetails(page,{client:'Guest studio'});
    await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('Guest studio');
    await action(page,'Settings').click();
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
    const message=page.getByRole('status').filter({hasText:blocked?/couldn’t clear/:/Device draft cleared/});
    await expect(message).toBeVisible();
    await page.evaluate(()=>{location.hash='#local/invoices/new';});
    if(blocked)await expect(page.locator('.bill-to')).toContainText('Guest studio');
    else {
      await page.reload();
      await expect(page.locator('.bill-to')).toBeVisible();
      await expect(page.locator('.bill-to')).not.toContainText('Guest studio');
      expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBeNull();
    }
  });
}

test('a public Help Center link opens templates without requiring an account',async({page})=>{
  await page.goto('/support');
  await page.getByRole('link',{name:'Browse templates'}).click();
  await expect(page).toHaveURL(/#local\/templates$/);
  await expect(page.locator('.app-header')).toContainText('Local mode');
});

test('a browser-wide clear retires the first local session and stale edits',async({page,context})=>{
  await page.goto('/#local/invoices/new');
  await setDetails(page,{client:'First visitor'});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('First visitor');
  const tab=await context.newPage();
  await tab.goto('http://127.0.0.1:4174/#local/invoices/new');
  await expect(tab.locator('.bill-to')).toContainText('First visitor');
  await page.evaluate(()=>localStorage.clear());
  await expect(tab.locator('.bill-to')).not.toContainText('First visitor');
  await expect(tab.locator('.bill-to')).toBeVisible();
  expect(await tab.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBeNull();
});

test('export includes unsaved local edits when quota is exhausted and rejects an expired session',async({page})=>{
  await page.goto('/#local/invoices/new');
  await setDetails(page,{client:'Old name'});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('Old name');
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='vayad.draft.local-v1')throw new DOMException('Quota exceeded','QuotaExceededError');
      return original.call(this,key,value);
    };
  });
  await setDetails(page,{client:'Current name'});
  await action(page,'Settings').click();
  await page.getByRole('button',{name:/Data & storage/i}).click();
  const pending=page.waitForEvent('download');
  await action(page,'Export device data').click();
  const download=await pending;
  const file=Buffer.concat(await (await download.createReadStream()).toArray()).toString('utf8');
  expect(JSON.parse(file).data['vayad.draft.local-v1']).toContain('Current name');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toContain('Old name');
  // Simulate a delayed event from another tab where the visitor cleared all site data.
  await page.evaluate(()=>localStorage.clear());
  await action(page,'Export device data').click();
  await expect(page.getByRole('alert')).toContainText('Device data could not be read');
  await expect(action(page,'Download draft backup')).toHaveCount(0);
});

test('Android device export uses the file picker and rechecks local ownership before writing',async({page})=>{
  const writes:string[]=[];
  await page.exposeFunction('storeExport',({ticket,content}:{ticket:string;content:string})=>{
    expect(ticket).toBe('choice');
    writes.push(content);
  });
  await page.addInitScript(()=>{
    let attempt=0;
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android', Plugins:{VayadPDF:{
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
  await page.goto('/#local/invoices/new');
  await setDetails(page,{client:'Guest at the picker'});
  await action(page,'Settings').click();
  await page.getByRole('button',{name:/Data & storage/i}).click();
  await action(page,'Export device data').click();
  await expect(page.getByText('Export cancelled.')).toBeVisible();
  expect(writes).toHaveLength(0);
  await action(page,'Export device data').click();
  await expect(page.getByText('File saved.')).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0]!).data['vayad.draft.local-v1']).toContain('Guest at the picker');
  await action(page,'Export device data').click();
  await expect(page.getByRole('alert')).toContainText('Device data could not be read');
  expect(writes).toHaveLength(1);
});
