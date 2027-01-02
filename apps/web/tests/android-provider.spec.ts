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
    await expect(page.getByLabel('Email address')).toBeVisible({timeout: 15_000});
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

test('Android ignores an in-flight browser return after switching to an email code',async ({page})=>{
  await page.addInitScript(()=>{
    let value:string|null=null, pending=false;
    const VayadSecureSession={
      read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;},
      openProvider:async()=>{pending=true;},cancelProvider:async()=>{pending=false;},
      takeProvider:async()=>pending ? new Promise(resolve=>{
        Reflect.set(window,'finishReturn',()=>resolve({code:'old-code',verifier:'d'.repeat(43)}));
      }) : {},
    };
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  await prepare(page);
  let exchanged=false;
  await page.route('**/auth/v1/token?grant_type=pkce',r=>{
    exchanged=true;
    return r.fulfill({json:grant()});
  });
  await button(page,'Continue with Google').click();
  await page.evaluate(()=>window.dispatchEvent(new Event('vayadProviderReturn')));
  await page.waitForFunction(()=>'finishReturn' in window);
  await page.getByLabel('Email address').fill(email);
  await button(page,'Email me a sign-in code').click();
  await expect(page.getByLabel('Sign-in code')).toBeEditable();
  await page.evaluate(()=>Reflect.get(window,'finishReturn')());
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(button(page,'Skip for now')).toBeVisible();
  expect(exchanged).toBe(false);
});

test('Android keeps only Vayad credentials even with a large provider grant, and logout survives restart', async ({page}) => {
  let saved: string | null = null;
  await page.exposeFunction('readSession', () => ({value:saved}));
  await page.exposeFunction('writeSession', ({value}:{value:string}) => {
    if (Buffer.byteLength(value) > 16_384) throw new Error('Native vault limit exceeded');
    saved = value;
  });
  await page.exposeFunction('clearSession', () => { saved = null; });
  await page.addInitScript(() => {
    let pending = false;
    const VayadSecureSession = {
      read:Reflect.get(window,'readSession'), write:Reflect.get(window,'writeSession'), clear:Reflect.get(window,'clearSession'),
      openProvider:async () => { pending = true; },
      takeProvider:async () => {
        if (!pending) return {};
        pending = false;
        return {code:'login', verifier:'c'.repeat(43)};
      },
    };
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession}}});
  });
  const {login}=await prepare(page);
  await page.route('**/auth/v1/token?grant_type=pkce', r => r.fulfill({json:{
    ...grant(), provider_token:'a'.repeat(8192), provider_refresh_token:'b'.repeat(8192),
  }}));
  await button(page,'Continue with Google').click();
  await page.evaluate(() => window.dispatchEvent(new Event('vayadProviderReturn')));
  await button(page,'Skip for now').click({timeout:5000});
  expect(saved).toBeTruthy();
  expect(saved).not.toContain('provider_token');
  expect(saved).not.toContain('provider_refresh_token');
  expect(JSON.parse(saved ?? '{}')).toMatchObject({refresh_token:'fixture',user:{id:identity(1)}});
  await page.reload();
  await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
  await button(page,'Log out').click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  expect(saved).toBeNull();
  await page.goto('/#invoices/new');
  await page.reload();
  await expect(page.getByLabel('Email address')).toBeVisible({timeout:15_000});
  await expect(page.locator('.app-header,.bill-to')).toHaveCount(0);
  await login(2);
  await button(page,'Skip for now').click({timeout:5000});
  expect(JSON.parse(saved ?? '{}')).toMatchObject({user:{id:identity(2)}});
  // The new account resumes the protected bookmark. Only Home has the account button.
  await page.goto('/#home');
  await page.reload();
  await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
  await expect(page.getByText('person2@example.test',{exact:true})).toBeVisible();
  await expect(page.getByText('person1@example.test',{exact:true})).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath('android-switch.png'),animations:'disabled'});
  const before=saved;
  await button(page,'Add another account').click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(button(page,'Back')).toBeVisible();
  await page.screenshot({path:test.info().outputPath('android-add.png'),animations:'disabled'});
  expect(saved).toBe(before);
  await button(page,'Back').click();
  await expect(page.getByText('person2@example.test',{exact:true})).toBeVisible();
  await button(page,'Add another account').click();
  expect(await page.evaluate(()=>window.vayadBack!())).toBe(true);
  expect(saved).toBe(before);
  await button(page,'Add another account').click();
  await login(3);
  await expect(button(page,'Switch account')).toBeVisible();
  expect(saved).toBe(before);
  await button(page,'Switch account').click();
  await expect(button(page,'Skip for now')).toBeVisible();
  expect(JSON.parse(saved ?? '{}')).toMatchObject({user:{id:identity(3)}});
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain('refresh_token');
});
