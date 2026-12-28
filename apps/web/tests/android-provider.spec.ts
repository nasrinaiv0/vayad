import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
const email = 'person1@example.test';
const button = (page: Page, name: string) => page.getByRole('button', {name, exact: true});

function grant() {
  const id = identity(1);
  const access_token = ['eyJhbGciOiJIUzI1NiJ9',
    Buffer.from(JSON.stringify({sub: id, aal: 'aal1', exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  return {access_token, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600,
    user: {id, email, role: 'authenticated', aud: 'authenticated', app_metadata: {}, user_metadata: {}}};
}

for (const provider of ['Apple','Google']) {
  test('Android completes '+provider+' through the external browser and consumes one PKCE return',async ({page})=>{
    await page.addInitScript(()=>{
      let value:string|null=null;
      let result:object={};
      const VayadSecureSession={
        read:async()=>({value}), write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;},
        openProvider:async(input:{provider:string})=>{
          document.body.dataset.opened=input.provider;
          result={code:'one-use-code',verifier:'a'.repeat(43)};
        },
        takeProvider:async()=>{const current=result;result={};return current;},
      };
      Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
    });
    await prepare(page);
    const exchanges:unknown[]=[];
    await page.route('**/auth/v1/token?grant_type=pkce',async route=>{
      exchanges.push(route.request().postDataJSON());
      await route.fulfill({json:grant()});
    });
    await expect(button(page,'Continue with '+provider)).toBeVisible();
    await page.screenshot({path:test.info().outputPath('android-providers.png')});
    await button(page,'Continue with '+provider).click();
    await expect(page.locator('body')).toHaveAttribute('data-opened',provider.toLowerCase());
    expect(exchanges).toHaveLength(0);
    await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
    await expect(button(page,'Skip for now')).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
    await button(page,'Skip for now').click();
    await expect(page.locator('.app-header')).toBeVisible();
    expect(exchanges).toEqual([expect.objectContaining({auth_code:'one-use-code',code_verifier:'a'.repeat(43)})]);
    const visible=await page.evaluate(()=>JSON.stringify([location.href,localStorage,sessionStorage,document.cookie]));
    expect(visible).not.toContain('one-use-code');
    expect(visible).not.toContain('a'.repeat(43));
  });
}

test('Android cold return uses the pending native verifier before opening the account',async({page})=>{
  await prepare(page);
  await page.addInitScript(()=>{
    let value:string|null=null;
    const VayadSecureSession={
      read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;},
      takeProvider:async()=>({code:'cold-code',verifier:'b'.repeat(43)}),
    };
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await page.route('**/auth/v1/token?grant_type=pkce',r=>r.fulfill({json:grant()}));
  await page.goto('/');
  await expect(button(page,'Skip for now')).toBeVisible();
});

test('Android provider cancellation offers retry and keeps the account closed',async({page})=>{
  await page.addInitScript(()=>{
    let pending=false;
    const VayadSecureSession={
      read:async()=>({value:null}),write:async()=>{},clear:async()=>{},
      openProvider:async()=>{pending=true;},
      takeProvider:async()=>pending?{retry:true}:{},
    };
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await prepare(page);
  await button(page,'Continue with Google').click();
  await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
  await expect(page.getByRole('alert')).toContainText('Sign-in didn’t finish');
  await expect(button(page,'Email me a sign-in code')).toBeEnabled();
  await expect(page.locator('.app-header')).toHaveCount(0);
});
