import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {noHorizontalOverflow, setDetails} from './helpers';
import {prepare,identity, skipSetupToHome} from './sessionFixture';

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
    const mark = page.locator('.welcome-brand svg.brand-mark');
    await expect(mark).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(mark).toHaveCSS('box-shadow','none');
    await expect(mark.locator('rect')).toHaveCount(0);
    await expect(mark.locator('path').first()).toHaveCSS('fill', 'rgb(209, 185, 57)');
    await expect(mark.locator('path').last())
      .toHaveCSS('fill', colorScheme === 'dark' ? 'rgb(246, 247, 250)' : 'rgb(0, 0, 0)');
  }
});

test('sign in is explicit and the brand returns to the start',async ({page})=>{
  await arrive(page);
  await action(page,'Sign in').click();
  await expect(page).toHaveURL(/#signin$/);
  await expect(page.getByLabel('Email address')).toBeEditable();
  await action(page,'Vayad home').click();
  await expect(action(page,'Browse templates')).toHaveCount(0);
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
      for (const label of ['Sign in']) {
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

test('signed-out entry offers sign-in only, with no editor or storage bootstrap',async ({page})=>{
  await arrive(page);
  await expect(action(page,'Create an invoice')).toHaveCount(0);
  await expect(page.getByText('Sign in to create an invoice.')).toBeVisible();
  await expect(action(page,'Sign in')).toBeVisible();
  await expect(action(page,'Browse templates')).toHaveCount(0);
  // A slow press on Android must press the control, never select its label.
  for (const label of ['Sign in']) await expect(action(page,label)).toHaveCSS('user-select','none');
  await expect(page.getByText('Sign in to create an invoice.')).toHaveCSS('user-select','auto');
  await expect(page.locator('.app-header,.bill-to,.bottom')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.local-cleared'))).toBeNull();
});

test('old links, private links, browser Back and reload cannot restore an unsigned editor',async ({page})=>{
  const calls:string[]=[];
  page.on('request',r=>{if(r.url().includes('/api/v1/'))calls.push(new URL(r.url()).pathname);});
  await page.addInitScript(()=>{
    localStorage.setItem('vayad.draft.local-v1','private-device-name');
    localStorage.setItem('vayad.contacts.local-v1','local-client');
    localStorage.setItem('vayad.preferences',JSON.stringify({intro:false}));
  });
  for(const route of ['templates','local/templates','local/invoices/new','local/clients','local/settings/backup','local/home','invoices/new','local/invoices/new?status=draft','local/automation']){
    await page.goto('/#'+route);
    await expect(page.getByRole('heading',{name:'Sign in to Vayad'})).toBeVisible();
    await expect(page.locator('.app-header,.bill-to,.bottom,.onboarding,.step-guide')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/private-device-name|local-client/);
  }
  await page.goBack();
  await expect(page.getByLabel('Email address')).toBeEditable();
  await page.reload();
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(calls).toEqual([]);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBe('private-device-name');
});

test('an old device link can clear only unowned records and never opens them',async({page})=>{
  await page.goto('/');
  await page.evaluate(()=>{
    localStorage.setItem('vayad.draft.local-v1','old draft');
    localStorage.setItem('vayad.contacts.local-v1','old contact');
    localStorage.setItem('vayad.draft-sender.local-v1','old sender');
    localStorage.setItem('vayad.draft.11111111-1111-4111-8111-111111111111','signed in');
    localStorage.setItem('vayad.local-cleared','existing');
  });
  await page.goto('/#local/settings/data');
  await expect(page.getByRole('heading',{name:'Previous local data'})).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/old draft|old contact|old sender/);
  await expect(page.locator('.app-header,.bottom,.bill-to')).toHaveCount(0);
  await expect(action(page,'Export device data')).toHaveCount(0);
  await action(page,'Clear previous local data').click();
  await action(page,'Cancel').click();
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBe('old draft');
  await action(page,'Clear previous local data').click();
  await action(page,'Clear').click();
  await expect(page.getByRole('status')).toHaveText('Previous local data cleared.');
  const state=await page.evaluate(()=>({...localStorage}));
  expect(Object.keys(state).filter(key=>key.includes('local-v1'))).toEqual([]);
  expect(state['vayad.local-cleared']).not.toBe('existing');
  expect(state['vayad.draft.11111111-1111-4111-8111-111111111111']).toBe('signed in');
});

test('a blocked clear leaves existing records in place and reports the problem',async({page})=>{
  await page.goto('/#local/settings/data');
  await page.evaluate(()=>{
    localStorage.setItem('vayad.draft.local-v1','untouched');
    Storage.prototype.setItem=()=>{throw new DOMException('Storage blocked','SecurityError');};
  });
  await action(page,'Clear previous local data').click();
  await action(page,'Clear').click();
  await expect(page.getByRole('alert')).toContainText('couldn’t clear');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBe('untouched');
});

test('only a verified account can start a draft and logging out protects every route',async ({page,context})=>{
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#invoices/new');
  await setDetails(page,{client:'Verified client'});
  await expect.poll(()=>page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(1))).toContain('Verified client');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBeNull();
  await page.reload();
  await expect(page.locator('.bill-to')).toContainText('Verified client',{timeout:15000});
  const tab=await context.newPage();
  await tab.goto('http://127.0.0.1:4174/#invoices/new');
  await tab.getByText('Skip for now').click();
  await expect(tab.locator('.app-header')).toBeVisible();
  await page.getByRole('banner').getByRole('button',{name:/^Back to/}).click();
  await page.locator('.profile').click();
  await page.getByRole('button',{name:'Log out'}).click();
  await page.getByRole('button',{name:'Log out and clear'}).click();
  for(const view of [page,tab]) {
    await expect(view.getByLabel('Email address')).toBeEditable();
    await expect(view.locator('.bill-to,.app-header')).toHaveCount(0);
  }
  await page.goBack();
  await expect(page.locator('.bill-to')).toHaveCount(0);
  await page.goto('/#local/invoices/new');
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(await page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(1))).toBeNull();
});

test('installed Android gates bundled designs even offline',async({page})=>{
  const requests:string[]=[];
  await page.route(/\/api\/v1\/|\.supabase\.co\//,route=>{
    requests.push(new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.addInitScript(()=>{
    const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await arrive(page);
  await expect(action(page,'Browse templates')).toHaveCount(0);
  await page.goto('/#templates');
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.bill-to,.app-header,.bottom,.design-tile,.designs')).toHaveCount(0);
  expect(requests).toEqual([]);
});
