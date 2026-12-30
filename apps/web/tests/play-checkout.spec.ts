import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});

const catalog = {mode:'test',store:'play',product:'vayad_premium',account:'a'.repeat(64),monthly:'monthly',annual:'annual'};
const live = {...catalog,mode:'live',purchasable:true};
type Catalog = typeof catalog & {purchasable?:boolean};
const prices = {monthly:'₱99.00',annual:'₱999.00'};
const order = {status:'purchased',token:'fixture-token-only'};
type Result = {status:string; token?:string};
const button = (page:Page, name:string) => page.getByRole('button',{name,exact:true});

async function open(page:Page, options:{initial?:Result;enabled?:boolean;plans?:Catalog;paid?:boolean}={}) {
  const {initial={status:'empty'},enabled=true,paid=false}=options;
  let plans=options.plans??catalog;
  let response={mode:plans.mode,active:true,state:'ACTIVE',plan:'annual',expires_at:'2099-01-01T00:00:00Z'};
  let grant=false;
  let paused:Promise<void>|undefined;
  const offers:unknown[]=[],restores:unknown[]=[];
  const buys: unknown[] = [], receipts: unknown[] = [];
  let restore = initial, buy:Result = order, price = prices, approval=enabled, unavailable=false;
  await page.exposeFunction('getPrices', (input:unknown) => { offers.push(input); return price; });
  await page.exposeFunction('startPlay', async (input:unknown) => { buys.push(input); await paused; return buy; });
  await page.exposeFunction('getHistory', (input:unknown) => { restores.push(input); return restore; });
  await page.addInitScript(()=>{
    let value:string|null=null;
    const VayadSecureSession={read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},
      clear:async()=>{value=null;},takeProvider:async()=>({})};
    const VayadPlayCheckout={offers:Reflect.get(window,'getPrices'),buy:Reflect.get(window,'startPlay'),restore:Reflect.get(window,'getHistory')};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession,VayadPlayCheckout}}});
  });
  await page.route('**/api/v1/store/*', route => {
    const request=route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers().authorization).toMatch(/^Bearer /);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    if(request.url().endsWith('/catalog')){
      expect(request.postDataJSON()).toEqual({store:'play'});
      return route.fulfill({json:approval?plans:{mode:'off'}});
    }
    expect(request.url()).toMatch(/\/verify$/);
    receipts.push(request.postDataJSON());
    if(grant&&!unavailable) setPaid(true);
    return unavailable ? route.fulfill({status:503,json:{detail:'Unavailable'}}) :
      route.fulfill({json:response});
  });
  const {login,setPaid}=await prepare(page,paid);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#premium');
  await expect(page.getByRole('heading',{name:'Vayad Premium',exact:true})).toBeVisible();
  return {buys,receipts,offers,restores,login,setPaid,change:(value:Catalog)=>{plans=value;},
    pause:(promise:Promise<void>)=>{paused=promise;},verify:(overrides:Partial<typeof response>,paid=false)=>{
      response={...response,...overrides};grant=paid;
    },approve:(value:boolean)=>{approval=value;},fail:(value:boolean)=>{unavailable=value;},
    next:(result:Result)=>{buy=result;},history:(result:Result)=>{restore=result;},quote:(value:typeof prices)=>{price=value;}};
}

async function confirm(page:Page) {
  await button(page,'Test annual subscription').click();
  const dialog=page.getByRole('dialog',{name:'Test with Google Play'});
  await expect(dialog).toContainText('test payment method');
  const proceed=button(page,'Continue to Google Play');
  await expect(proceed).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await proceed.click();
}

test('Play shows localized prices, requires a license tester and verifies securely', async ({page}) => {
  const shop=await open(page);
  for(const price of Object.values(prices)) await expect(page.getByText(price,{exact:true})).toBeVisible();
  for(const width of [320,390,640]){
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:test.info().outputPath('play-checkout.png'),animations:'disabled'});
  await confirm(page);
  await expect(page.getByRole('status').filter({hasText:'Annual test subscription verified'})).toBeVisible();
  expect(shop.buys).toEqual([{...catalog,plan:'annual',price:prices.annual}]);
  expect(shop.receipts).toEqual([{store:'play',purchase_token:order.token}]);
  expect(await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage,location.href,document.body.textContent])))
    .not.toContain(order.token);
  await expect(button(page,'Test annual subscription')).not.toBeEnabled();
  await page.goto('/#home');
  await expect(page.locator('.device-workspace')).toBeVisible();
});

test('no approved catalog means no Play buttons and no checkout',async({page})=>{
  const shop=await open(page,{enabled:false});
  await expect(page.getByText('Plan preview only. No payment is taken.')).toBeVisible();
  await expect(button(page,'Restore purchases')).toHaveCount(0);
  await expect(button(page,'Test annual subscription')).toHaveCount(0);
  expect(shop.buys).toEqual([]);
});

test('Play rechecks the private switch before opening a sheet',async({page})=>{
  const shop=await open(page);
  await expect(button(page,'Test annual subscription')).toBeEnabled();
  shop.approve(false);
  await confirm(page);
  await expect(page.getByText('Plan preview only. No payment is taken.')).toBeVisible();
  expect(shop.buys).toEqual([]);
  expect(shop.receipts).toEqual([]);
});

test('Play recovers an interrupted purchase on launch without buying again',async({page})=>{
  const shop=await open(page,{initial:order});
  await expect(page.getByText(/Annual test subscription verified/)).toBeVisible();
  expect(shop.receipts).toEqual([{store:'play',purchase_token:order.token}]);
  expect(shop.buys).toEqual([]);
});

test('Play cancellation, new price and pending orders never verify until a purchase exists',async({page})=>{
  const shop=await open(page);
  shop.next({status:'cancelled'});
  await confirm(page);
  await expect(page.getByText(/Checkout canceled/)).toBeVisible();
  shop.next({status:'changed'});
  shop.quote({...prices,annual:'₱980.00'});
  await confirm(page);
  await expect(page.getByText('₱980.00',{exact:true})).toBeVisible();
  shop.next({status:'pending'});
  await confirm(page);
  await expect(page.getByText(/Waiting for Google Play/)).toBeVisible();
  expect(shop.receipts).toEqual([]);
  shop.history(order);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/Annual test subscription verified/)).toBeVisible();
  expect(shop.buys).toHaveLength(3);
});

test('server failure leaves Play unconfirmed until a verified restore',async({page})=>{
  const shop=await open(page);
  shop.fail(true);
  await confirm(page);
  await expect(page.getByText(/couldn’t verify/i)).toBeVisible();
  await expect(button(page,'Test annual subscription')).not.toBeEnabled();
  shop.fail(false);
  shop.history(order);
  await button(page,'Restore purchases').click();
  await expect(page.getByText(/Annual test subscription verified/)).toBeVisible();
  expect(shop.receipts).toHaveLength(2);
  expect(shop.buys).toHaveLength(1);
});

test('Play does not verify someone else’s purchase',async({page})=>{
  const shop=await open(page,{initial:{status:'wrongAccount'}});
  await expect(page.getByText(/account that made the purchase/)).toBeVisible();
  await expect(button(page,'Test annual subscription')).not.toBeEnabled();
  expect(shop.receipts).toEqual([]);
});

async function consent(page:Page,term:'annual'|'monthly'='annual') {
  await button(page,term==='annual'?'Subscribe annually':'Subscribe monthly').click();
  const dialog=page.getByRole('dialog',{name:'Subscribe with Google Play'});
  await expect(dialog).toContainText(prices[term]+(term==='annual'?' per year':' per month'));
  await expect(dialog).toContainText(/renews automatically/i);
  await expect(dialog).toContainText(/cancel.*Google Play/i);
  await expect(dialog).not.toContainText(/license tester/i);
  const proceed=button(page,'Continue to Google Play');
  await expect(proceed).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await expect(proceed).toBeEnabled();
  return proceed;
}

test('live checkout quotes the selected term, asks for consent and refreshes server membership',async({page})=>{
  const shop=await open(page,{plans:live});
  await expect(button(page,'Subscribe annually')).toBeEnabled();
  await expect(page.locator('.premium-hero')).not.toContainText(/test|preview/i);
  await page.getByRole('radio',{name:/Monthly/}).click();
  await page.screenshot({path:test.info().outputPath('phone-plans.png'),animations:'disabled'});
  await consent(page,'monthly');
  await button(page,'Cancel').click();
  expect(shop.buys).toHaveLength(0);
  const proceed=await consent(page,'monthly');
  await page.screenshot({path:test.info().outputPath('phone-consent.png'),animations:'disabled'});
  for(const [width,height] of [[320,640],[768,896],[896,768],[344,882]] as const){
    await page.setViewportSize({width,height});
    await expect(proceed).toBeEnabled();
    expect(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(width===768) await page.screenshot({path:test.info().outputPath('foldable-consent.png'),animations:'disabled'});
  }
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  expect(audit.violations.map(v=>[v.id,v.nodes[0]?.target])).toEqual([]);
  shop.verify({plan:'monthly'},true);
  await proceed.click();
  await expect(page.getByText(/Premium is active on this account/)).toBeVisible();
  await expect(button(page,'Subscribe monthly')).toHaveCount(0);
  await expect(button(page,'Restore purchases')).toBeEnabled();
  expect(shop.restores).toEqual([live]); // Only the initial lookup, even after the account upgrades.
  expect(shop.buys).toEqual([{...live,plan:'monthly',price:prices.monthly}]);
  expect(shop.receipts).toEqual([{mode:'live',store:'play',purchase_token:order.token}]);
  expect(await page.evaluate(()=>JSON.stringify([sessionStorage,localStorage,location.href,document.body.textContent])))
    .not.toContain(order.token);
  await page.goto('/#settings/help');
  await expect(button(page,'Personalized support')).toBeVisible();
});

test('live verification never grants Premium without a fresh account report',async({page})=>{
  const shop=await open(page,{plans:live});
  await (await consent(page)).click();
  await expect(page.getByRole('status').filter({hasText:/check.*Premium|confirm.*Premium/i})).toBeVisible();
  expect(shop.receipts).toHaveLength(1);
  await expect(button(page,'Subscribe annually')).not.toBeEnabled();
  await page.goto('/#home');
  await expect(page.locator('.device-workspace')).toBeVisible();
  await page.goto('/#premium');
  shop.history(order);
  shop.verify({},true);
  await button(page,'Restore purchases').click();
  await expect(page.getByText(/Premium is active on this account/)).toBeVisible();
  expect(shop.buys).toHaveLength(1);
});

for(const paid of [true,false]){
  test('live '+(paid?'paid account':'paused sales')+' restores without querying prices or launching a purchase',async({page})=>{
    const plans={...live,purchasable:paid};
    const shop=await open(page,{plans,paid});
    await expect(button(page,'Restore purchases')).toBeEnabled();
    expect(shop.restores).toEqual([plans]);
    expect(shop.offers).toEqual([]);
    await expect(page.getByRole('button',{name:/Subscribe/})).toHaveCount(0);
    shop.history(order);
    shop.verify({},true);
    await button(page,'Restore purchases').click();
    await expect(page.getByText(/Premium is active on this account/)).toBeVisible();
    await expect(button(page,'Restore purchases')).toBeEnabled();
    expect(shop.restores).toEqual([plans,plans]); // Launch and the explicit restore only.
    expect(shop.receipts).toEqual([{mode:'live',store:'play',purchase_token:order.token}]);
    expect(shop.buys).toEqual([]);
    expect(shop.offers).toEqual([]);
  });
}

test('a change from license testing to live prices always requires fresh consent',async({page})=>{
  const shop=await open(page);
  await expect(button(page,'Test annual subscription')).toBeEnabled();
  shop.change(live);
  await confirm(page);
  await expect(button(page,'Subscribe annually')).toBeEnabled();
  expect(shop.buys).toEqual([]);
  expect(shop.receipts).toEqual([]);
  const proceed=await consent(page);
  shop.change({...live,purchasable:false});
  await proceed.click();
  await expect(button(page,'Subscribe annually')).toHaveCount(0);
  await expect(button(page,'Restore purchases')).toBeEnabled();
  expect(shop.buys).toEqual([]);
});

test('a mismatched receipt cannot cross from test to live, even after restoring',async({page})=>{
  const shop=await open(page,{plans:live});
  shop.verify({mode:'test'});
  await (await consent(page)).click();
  await expect(page.getByRole('status').filter({hasText:/couldn’t verify/i})).toBeVisible();
  await expect(button(page,'Subscribe annually')).not.toBeEnabled();
  shop.history(order);
  shop.verify({mode:'live',active:false,state:'EXPIRED'});
  await button(page,'Restore purchases').click();
  await expect(page.getByRole('status').filter({hasText:/no longer active/i})).toBeVisible();
  await page.goto('/#home');
  await expect(page.locator('.device-workspace')).toBeVisible();
});

test('leaving the account during a Play sheet drops the old token before verification',async({page})=>{
  const shop=await open(page,{plans:live});
  let resolve!:()=>void;
  shop.pause(new Promise<void>(done=>{resolve=done;}));
  await (await consent(page)).click();
  await expect.poll(()=>shop.buys).toHaveLength(1);
  await page.goto('/#home');
  await page.locator('.profile').click();
  await page.getByRole('dialog',{name:'Your account'}).getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  shop.change({...live,account:'b'.repeat(64)});
  await shop.login(2);
  await expect.poll(()=>shop.restores).toHaveLength(2);
  resolve();
  await page.goto('/#premium');
  await expect(button(page,'Subscribe annually')).toBeEnabled();
  expect(shop.receipts).toHaveLength(0);
});

test('the web preview never loads the Play catalog, even with a plugin object',async({page})=>{
  await page.addInitScript(()=>Object.assign(window,{Capacitor:{getPlatform:()=> 'web',Plugins:{VayadPlayCheckout:{}}}}));
  const calls:string[]=[];
  await page.route('**/api/v1/store/*',route=>{calls.push(route.request().url());return route.abort();});
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#premium');
  await expect(page.getByText('Plan preview only. No payment is taken.')).toBeVisible();
  await expect(button(page,'Restore purchases')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('a live catalog with no purchase permission flag cannot start billing',async({page})=>{
  const shop=await open(page,{plans:{...catalog,mode:'live'}});
  await expect(page.getByText('Plan preview only. No payment is taken.')).toBeVisible();
  await expect(button(page,'Restore purchases')).toHaveCount(0);
  expect(shop.offers).toHaveLength(0);
  expect(shop.restores).toHaveLength(0);
});

test('a changed account binding invalidates consent even when both prices stay the same',async({page})=>{
  const shop=await open(page,{plans:live});
  await consent(page);
  const revised={...live,account:'b'.repeat(64)};
  shop.change(revised);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button(page,'Subscribe annually')).toBeEnabled();
  await button(page,'Subscribe annually').click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(button(page,'Continue to Google Play')).toBeDisabled();
  expect(shop.buys).toEqual([]);
  expect(shop.receipts).toEqual([]);
});

test('a live pending order can resume without another buy and never unlocks on the device',async({page})=>{
  const shop=await open(page,{plans:live});
  shop.next({status:'pending'});
  await (await consent(page)).click();
  await expect(page.getByRole('status').filter({hasText:/Waiting for Google Play/})).toBeVisible();
  await expect(button(page,'Subscribe annually')).not.toBeEnabled();
  expect(shop.receipts).toHaveLength(0);
  await page.goto('/#home');
  await expect(page.locator('.device-workspace')).toBeVisible();
  shop.history(order);
  shop.verify({},true);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>shop.receipts.length).toBeGreaterThan(0);
  await page.goto('/#premium');
  await expect(page.getByText(/Premium is active on this account/)).toBeVisible();
  expect(shop.buys).toHaveLength(1);
  expect(shop.receipts).toEqual([{store:'play',mode:'live',purchase_token:order.token}]);
  expect(shop.restores).toEqual([live,live]);
});

for (const selling of [true,false]) {
  test('an expired restore with sales '+(selling?'open':'paused')+' never repeats the Play lookup', {tag:'@packaged'}, async({page})=>{
    const paused={...live,purchasable:false};
    const after=selling?live:paused;
    const shop=await open(page,{plans:paused,paid:true});
    await expect(button(page,'Restore purchases')).toBeEnabled();
    shop.history(order);
    shop.verify({active:false,state:'EXPIRED'});
    shop.change(after);
    shop.setPaid(false);
    await button(page,'Restore purchases').click();
    await expect(page.getByRole('status').filter({hasText:/no longer active/i})).toBeVisible();
    await expect(button(page,'Restore purchases')).toBeEnabled();
    if(selling) await expect(button(page,'Subscribe annually')).toBeEnabled();
    else await expect(button(page,'Subscribe annually')).toHaveCount(0);
    expect(shop.restores).toEqual([paused,after]);
    expect(shop.receipts).toEqual([{store:'play',mode:'live',purchase_token:order.token}]);
    expect(shop.buys).toEqual([]);
    expect(shop.offers).toEqual(selling?[live]:[]);
  });
}
