import {expect, test, type Page} from '@playwright/test';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});

const catalog = {mode:'test',store:'play',product:'vayad_premium',account:'a'.repeat(64),monthly:'monthly',annual:'annual'};
const prices = {monthly:'₱99.00',annual:'₱999.00'};
const order = {status:'purchased',token:'fixture-token-only'};
type Result = {status:string; token?:string};
const button = (page:Page, name:string) => page.getByRole('button',{name,exact:true});

async function open(page:Page, initial:Result={status:'empty'}, enabled=true) {
  const buys: unknown[] = [], receipts: unknown[] = [];
  let restore = initial, buy:Result = order, price = prices, approval=enabled, unavailable=false;
  await page.exposeFunction('getPrices', () => price);
  await page.exposeFunction('startPlay', (input:unknown) => { buys.push(input); return buy; });
  await page.exposeFunction('getHistory', () => restore);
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
      return route.fulfill({json:approval?catalog:{mode:'off'}});
    }
    expect(request.url()).toMatch(/\/verify$/);
    receipts.push(request.postDataJSON());
    return unavailable ? route.fulfill({status:503,json:{detail:'Unavailable'}}) :
      route.fulfill({json:{mode:'test',active:true,state:'ACTIVE',plan:'annual',expires_at:'2099-01-01T00:00:00Z'}});
  });
  const {login}=await prepare(page);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#premium');
  await expect(page.getByRole('heading',{name:'Vayad Premium',exact:true})).toBeVisible();
  return {buys,receipts,approve:(value:boolean)=>{approval=value;},fail:(value:boolean)=>{unavailable=value;},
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
  const shop=await open(page,{status:'empty'},false);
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
  const shop=await open(page,order);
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
  const shop=await open(page,{status:'wrongAccount'});
  await expect(page.getByText(/account that made the purchase/)).toBeVisible();
  await expect(button(page,'Test annual subscription')).not.toBeEnabled();
  expect(shop.receipts).toEqual([]);
});
