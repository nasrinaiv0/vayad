import {identity, prepare} from './sessionFixture';
import {expect, test, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer, request} from 'node:http';
import {once} from 'node:events';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:390,height:844}, reducedMotion:'reduce'});
const pdf = '**/api/v1/guest/invoice.pdf';
const review = '**/api/v1/guest/review';
const marker = 'vayad.guest-pdf.v1';
const fixture = '%PDF-1.7\n% Test transport\n%%EOF\n';
const reply = {status:200,contentType:'application/pdf',body:fixture};
const button = (page: Page, name: string) => page.getByRole('button',{name,exact:true});
const dialog = (page: Page) => page.getByRole('dialog',{name:'Guest invoice'});
const field = (page: Page, name: string) => dialog(page).getByLabel(name,{exact:true});
const picker = (page: Page, name: string) => dialog(page).getByRole('combobox',{name,exact:true});

async function open(page:Page, entry='/') {
  await page.goto(entry);
  await expect(button(page,'Continue as guest')).toBeVisible();
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(dialog(page)).toBeVisible();
}
async function fill(page:Page, number = 'G-1') {
  await field(page,'Your name or business').fill('Guest Sender');
  await field(page,'Client name').fill('Guest Recipient');
  await field(page,'Invoice number').fill(number);
  await field(page,'Issue date').fill('2028-02-28');
  await picker(page,'Payment terms').selectOption('7');
  await picker(page,'Currency').selectOption('PHP');
  await field(page,'Description').fill('Design work');
  await field(page,'Quantity').fill('2');
  await field(page,'Unit price').fill('125.50');
}
async function ready(page:Page, number?:string, entry?:string) {
  await open(page,entry);
  await fill(page,number);
  await button(page,'Review invoice').click();
  await expect(button(page,'Download PDF')).toBeVisible();
}

test('one blank Standard invoice uses server totals, then a download, with no account or saved form', async ({page})=>{
  // This test server has no receipt database. Render the real Standard PDF for the reviewed values.
  const document = execFileSync('uv', ['run','--locked','python','-c',`
import sys
from services.api.guest_invoice import GuestInvoice, STANDARD_ID, entry_for, render_draft
invoice = GuestInvoice.model_validate_json(sys.stdin.buffer.read())
sys.stdout.buffer.write(render_draft(invoice.content(), None, entry_for(STANDARD_ID), "portrait", repeatable=True))
`], {input:JSON.stringify({sender:'Guest Sender',client:'Guest Recipient',number:'G-2',issue_date:'2028-02-28',
    currency:'PHP',payment_terms_days:7,items:[{description:'Design work',quantity:'2',unit_price:'125.50'}]})});
  expect(document.subarray(0,5).toString()).toBe('%PDF-');
  const calls: string[] = [];
  page.on('request',req=>{
    const path = new URL(req.url()).pathname;
    if (!path.startsWith('/api/v1/guest/')) return;
    expect(req.method()).toBe('POST');
    expect(req.headers()).not.toHaveProperty('authorization');
    expect(req.headers()).not.toHaveProperty('x-vayad-workspace');
    expect(req.headers()).not.toHaveProperty('cookie');
    if (path.endsWith('review')) expect(req.postDataJSON()).not.toHaveProperty('guest_id');
    calls.push(path);
  });
  await page.route(pdf,async route=>{
    expect(route.request().postDataJSON()).toMatchObject({
      guest_id:expect.stringMatching(/^[\da-f-]{36}$/),
      invoice:{number:'G-2',client:'Guest Recipient',currency:'PHP',payment_terms_days:7,items:[{quantity:'2',unit_price:'125.50'}]},
    });
    await route.fulfill({...reply,body:document});
  });
  await open(page);
  await expect(field(page,'Your name or business')).toHaveValue('');
  await expect(button(page,'Review invoice')).toBeDisabled();
  await expect(dialog(page).getByRole('button',{name:/share|send|premium|automation|archive|business profile/i})).toHaveCount(0);
  await fill(page);
  expect(calls).toEqual([]);
  await button(page,'Review invoice').click();
  await expect(dialog(page)).toContainText('251.00');
  await expect(dialog(page)).toContainText(/Mar(ch)? 6, 2028|6 Mar(ch)? 2028/);
  await button(page,'Edit invoice').click();
  await field(page,'Invoice number').fill('G-2');
  await button(page,'Review invoice').click();
  const download = page.waitForEvent('download');
  await button(page,'Download PDF').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('invoice-G-2.pdf');
  expect((await readFile(await file.path())).equals(document)).toBe(true);
  await expect(button(page,'Edit invoice')).toHaveCount(0);
  const copy = page.waitForEvent('download');
  await button(page,'Save another copy').click();
  expect((await readFile(await (await copy).path())).equals(document)).toBe(true);
  expect(calls).toEqual(['/api/v1/guest/review','/api/v1/guest/review','/api/v1/guest/invoice.pdf']);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBe('used');
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]))).not.toMatch(/Guest Recipient|Guest Sender|Design work|G-2|%PDF/);
  await dialog(page).getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Sign in to make another invoice.')).toBeVisible();
  await page.reload();
  await expect(button(page,'Continue as guest')).toHaveCount(0);
  await expect(button(page,'Browse templates')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test('review is editable and local validation respects currency and item limits',async ({page})=>{
  await open(page);
  await fill(page);
  await picker(page,'Currency').selectOption('JPY');
  await expect(button(page,'Review invoice')).toBeDisabled();
  await field(page,'Unit price').fill('100');
  await field(page,'Quantity').fill('0');
  await expect(button(page,'Review invoice')).toBeDisabled();
  await field(page,'Quantity').fill('1');
  await field(page,'Tax (%)').fill('101');
  await expect(button(page,'Review invoice')).toBeDisabled();
  await field(page,'Tax (%)').fill('10');
  await expect(button(page,'Review invoice')).toBeEnabled();
  for(let i=1;i<10;i++) await button(page,'Add item').click();
  await expect(button(page,'Add item')).toHaveCount(0);
  await expect(button(page,'Review invoice')).toBeDisabled();
  for(let i=10;i>1;i--) await button(page,'Remove item '+i).click();
  await button(page,'Review invoice').click();
  await expect(dialog(page)).toContainText('110');
  await button(page,'Close').click();
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(field(page,'Client name')).toHaveValue('');
});

test('a malformed response, blocked redirect and failed render leave a retry with the same key',async ({page})=>{
  // WebKit cannot fulfill a synthetic 307. Serve Vite through a loopback port so
  // the redirect really is same-origin, including its potential destination.
  const requests:string[]=[];
  const redirect = createServer((incoming,response)=>{
    if (incoming.url==='/api/v1/guest/invoice.pdf' || incoming.url==='/blocked-redirect') {
      requests.push(incoming.method+' '+incoming.url);
      incoming.resume();
      if (incoming.url==='/blocked-redirect') response.writeHead(400);
      else response.writeHead(307,{Location:'/blocked-redirect'});
      response.end();
      return;
    }
    const app = request({hostname:'127.0.0.1',port:4174,method:incoming.method,path:incoming.url,
      headers:{...incoming.headers,host:'127.0.0.1:4174'}},upstream=>{
      response.writeHead(upstream.statusCode ?? 502,upstream.headers);
      upstream.pipe(response);
    });
    app.on('error',()=>response.destroy());
    incoming.pipe(app);
  });
  redirect.listen(0,'127.0.0.1');
  await once(redirect,'listening');
  try {
    const address = redirect.address();
    if(!address || typeof address==='string') throw new Error('Expected a local test port');
    const ids:string[]=[];
    await page.route(pdf,async route=>{
      ids.push(route.request().postDataJSON().guest_id);
      if (ids.length===1) await route.fulfill({status:503});
      else if (ids.length===2) await route.fulfill({...reply,body:'%PDF-truncated'});
      else if (ids.length===3) await route.continue();
      else await route.fulfill(reply);
    });
    await page.addInitScript(()=>localStorage.setItem('vayad.film.seen','1'));
    await ready(page,'G-1','http://127.0.0.1:'+address.port+'/');
    for(let i=1;i<=3;i++) {
      await button(page,'Download PDF').click();
      await expect(dialog(page).getByRole('alert')).toBeVisible();
      await expect(button(page,'Download PDF')).toBeEnabled();
      expect(ids).toHaveLength(i);
    }
    const file=page.waitForEvent('download');
    await button(page,'Download PDF').click();
    await file;
    expect(new Set(ids).size).toBe(1);
    expect(requests).toEqual(['POST /api/v1/guest/invoice.pdf']);
  } finally {
    redirect.close();
    redirect.closeAllConnections();
  }
});

test('storage failure cannot fall back to unlimited downloads or private storage',async({page})=>{
  await ready(page);
  let sent=0;
  await page.route(pdf,async route=>{sent++;await route.fulfill(reply);});
  await page.evaluate(key=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k===key) throw new DOMException('blocked','SecurityError');set.call(this,k,v);};
  },marker);
  await button(page,'Download PDF').click();
  await expect(dialog(page).getByRole('alert')).toContainText(/storage/i);
  expect(sent).toBe(0);
  await button(page,'Close').click();
  await expect(button(page,'Sign in')).toBeVisible();
});

test('tabs share one installation key before requests and accept only the winning invoice',async({page,context})=>{
  const second=await context.newPage();
  const ids:string[]=[];
  let received!:()=>void;
  const both = new Promise<void>(resolve=>{received=resolve;});
  await context.route(pdf,async route=>{
    const {guest_id:id,invoice} = route.request().postDataJSON();
    ids.push(id);
    if (ids.length===2) received();
    await both;
    await route.fulfill(invoice.number==='G-1'?reply:{status:409});
  });
  await Promise.all([ready(page,'G-1'),ready(second,'G-2')]);
  const save=page.waitForEvent('download');
  await Promise.all([button(page,'Download PDF').click(),button(second,'Download PDF').click(),save]);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(1);
  await expect(dialog(second)).toContainText(/used your guest PDF/);
  await expect(button(second,'Download PDF')).toHaveCount(0);
  await second.close();
});

for (const changed of ['due date','total']) test('a changed '+changed+' cannot reach the file picker',async({page})=>{
  await page.route(review,async route=>{
    const res=await route.fetch();
    const result=await res.json();
    if (changed==='total') result.totals.total='500.00';
    else result.due_date='2099-12-31';
    await route.fulfill({json:result});
  });
  await open(page);await fill(page);
  await button(page,'Review invoice').click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await expect(button(page,'Download PDF')).toHaveCount(0);
  await expect(field(page,'Invoice number')).toHaveValue('G-1');
});

test('Android Back edits the form, canceled and failed saves retry the same PDF without sharing',async({page})=>{
  await page.addInitScript(()=>{
    const attempts:string[]=[];
    const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
    const VayadPDF={
      choose:async({title}:{title:string})=>{attempts.push(title);return attempts.length===1?{cancelled:true}:{ticket:'single-use'};},
      save:async({ticket,base64}:{ticket:string;base64:string})=>{
        if(attempts.length===2) throw new Error('Disk full');
        attempts.push(ticket,atob(base64));
      },
    };
    Object.assign(window,{attempts,Capacitor:{getPlatform:()=>'android',Plugins:{VayadSecureSession,VayadPDF}}});
  });
  let sent=0;
  await page.route(pdf,async route=>{sent++;await route.fulfill(reply);});
  await ready(page);
  await page.evaluate(()=>window.vayadBack?.());
  await expect(field(page,'Client name')).toHaveValue('Guest Recipient');
  await button(page,'Review invoice').click();
  await button(page,'Download PDF').click();
  await expect(dialog(page)).toContainText(/Choose a folder/);
  await button(page,'Download PDF').click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await button(page,'Download PDF').click();
  await expect(dialog(page)).toContainText('PDF saved');
  expect(await page.evaluate(()=>Reflect.get(window,'attempts'))).toEqual(['invoice-G-1.pdf','invoice-G-1.pdf','invoice-G-1.pdf','single-use',fixture]);
  expect(sent).toBe(1);
});

test('Android Back leaves an unsaved guest invoice without returning to a private editor',async({page})=>{
  await open(page);
  await fill(page);
  expect(await page.evaluate(()=>window.vayadBack?.())).toBe(true);
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page,'Continue as guest')).toBeVisible();
  expect(await page.evaluate(()=>window.vayadBack?.())).toBe(false);
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(field(page,'Client name')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await button(page,'Browse templates').click();
  await expect(button(page,'Sign in to use this')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Sign in to create an invoice.');
});

for (const colorScheme of ['light','dark'] as const) {
  test('guest form fits a compact phone and large text in '+colorScheme,async({page})=>{
    await page.emulateMedia({colorScheme});
    await page.addInitScript(()=>localStorage.setItem('vayad.preferences',JSON.stringify({textSize:'larger',intro:false})));
    await open(page);
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[320,568],[390,664],[844,390],[820,1180]] as const) {
      await page.setViewportSize({width,height});
      await expect.poll(()=>dialog(page).evaluate(el=>[el,...el.querySelectorAll<HTMLElement>('.sheet-content,.guest-form,.guest-fields')].every(e=>e.scrollWidth<=e.clientWidth+1))).toBe(true);
      await expect(button(page,'Review invoice')).toBeInViewport({ratio:0.95});
    }
    const result=await new AxeBuilder({page}).include('dialog[open]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
    expect(result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
  });
}

test('browser Back returns to the same form, then Welcome without keeping its contents',async({page})=>{
  await ready(page);
  await page.goBack();
  await expect(field(page,'Client name')).toHaveValue('Guest Recipient');
  await page.goBack();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page,'Continue as guest')).toBeVisible();
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(field(page,'Client name')).toHaveValue('');
});

test('a lost response keeps one UUID across a reload, with no invoice in storage',async({page})=>{
  const ids:string[]=[];
  await page.route(pdf,async route=>{
    ids.push(route.request().postDataJSON().guest_id);
    if(ids.length===1) await route.abort();
    else await route.fulfill(reply);
  });
  await ready(page);
  await button(page,'Download PDF').click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBe(ids[0]);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]))).not.toMatch(/Guest Recipient|Guest Sender|Design work|G-1|%PDF/);
  await page.reload();
  await expect(dialog(page)).toHaveCount(0);
  await ready(page);
  const saved=page.waitForEvent('download');
  await button(page,'Download PDF').click();
  await saved;
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
});

test('review cannot spend the allowance after leaving a slow request',async({page})=>{
  let release!:()=>void;
  const waiting = new Promise<void>(resolve=>{release=resolve;});
  await page.route(review,async route=>{await waiting;await route.continue();});
  await open(page);
  await fill(page);
  const sending=page.waitForRequest(review);
  await button(page,'Review invoice').click();
  await sending;
  await page.goBack();
  release();
  await expect(dialog(page)).toHaveCount(0);
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(field(page,'Your name or business')).toHaveValue('');
  await expect(button(page,'Download PDF')).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBeNull();
});

test('the first item fits a phone, and the total stays visible above the review buttons',async({page})=>{
  await open(page);
  await page.evaluate(()=>document.fonts.ready);
  const aboveFooter = (selector:string) => dialog(page).evaluate((sheet, selector)=>{
    const element = sheet.querySelector(selector)!.getBoundingClientRect();
    const footer = sheet.querySelector('footer')!.getBoundingClientRect();
    return element.bottom <= footer.top + 1;
  },selector);
  expect(await aboveFooter('.guest-form')).toBe(true);
  await fill(page);
  await button(page,'Review invoice').click();
  await expect(button(page,'Download PDF')).toBeVisible();
  await page.setViewportSize({width:320,height:568});
  await expect.poll(()=>aboveFooter('.guest-total')).toBe(true);
  const audit = await new AxeBuilder({page}).include('dialog[open]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
  expect(audit.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
});

test('Android without a file picker keeps its allowance',async({page})=>{
  await page.addInitScript(()=>{
    const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
    Object.assign(window,{Capacitor:{getPlatform:()=>'android',Plugins:{VayadSecureSession}}});
  });
  let sent=0;
  await page.route(pdf,async route=>{sent++;await route.fulfill(reply);});
  await ready(page);
  await button(page,'Download PDF').click();
  await expect(dialog(page).getByRole('alert')).toContainText(/save a PDF/);
  expect(sent).toBe(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBeNull();
});

test('a failed second save keeps the first PDF available even if the used marker could not be written',async({page})=>{
  await ready(page);
  let sent = 0;
  await page.route(pdf,async route=>{sent++;await route.fulfill(reply);});
  await page.evaluate(key=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){if(k===key && v==='used') throw new DOMException('blocked','SecurityError');set.call(this,k,v);};
  },marker);
  const saved=page.waitForEvent('download');
  await button(page,'Download PDF').click();
  await saved;
  await page.evaluate(()=>{
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){HTMLAnchorElement.prototype.click=click;throw new DOMException('blocked','SecurityError');};
  });
  await button(page,'Save another copy').click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await expect(button(page,'Save another copy')).toBeEnabled();
  await expect(dialog(page).getByRole('button',{name:'Sign in',exact:true})).toBeEnabled();
  const copy=page.waitForEvent('download');
  await button(page,'Save another copy').click();
  await copy;
  expect(sent).toBe(1);
  await button(page,'Close').click();
  await expect(button(page,'Continue as guest')).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toMatch(/^[\da-f-]{36}$/);
});


test('Back before the guest form loads discards the pending opening',async({page})=>{
  let release!:()=>void;
  const held = new Promise<void>(resolve=>{release=resolve;});
  const module='**/GuestInvoiceSheet.tsx*';
  await page.route(module,async route=>{await held;await route.continue();});
  await page.goto('/');
  const loading=page.waitForRequest(module);
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await loading;
  await page.goBack();
  const loaded=page.waitForResponse(module);
  release();
  // A response alone can arrive before the sheet's dependent modules finish.
  // Join the same module load and let React complete its pending render.
  await page.evaluate(async url=>{
    await import(url);
    await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  },(await loaded).url());
  await expect(dialog(page)).toHaveCount(0);
  await button(page,'Continue as guest').click();
  await button(page,'Not now').click();
  await expect(field(page,'Client name')).toHaveValue('');
});

test('leaving during file validation keeps the retry key and never starts the stale download',async({page})=>{
  await ready(page);
  await page.route(pdf,async route=>{await route.fulfill(reply);});
  await page.evaluate(()=>{
    const text=Blob.prototype.text;
    Blob.prototype.text=async function() {
      const content=await text.call(this);
      if (content==='%PDF-') {
        Blob.prototype.text=text;
        await new Promise<void>(resolve=>Reflect.set(window,'releasePdfCheck',resolve));
      }
      return content;
    };
  });
  let downloaded=false;
  page.on('download',()=>{downloaded=true;});
  await button(page,'Download PDF').click();
  await page.waitForFunction(()=>typeof Reflect.get(window,'releasePdfCheck')==='function');
  const retry = await page.evaluate(key=>localStorage.getItem(key),marker);
  expect(retry).toMatch(/^[\da-f-]{36}$/);
  await page.evaluate(()=>{location.hash='signin';});
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.evaluate(()=>Reflect.get(window,'releasePdfCheck')());
  await page.getByRole('button',{name:'Vayad home'}).click();
  await expect(button(page,'Continue as guest')).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBe(retry);
  expect(downloaded).toBe(false);
});

test('guest access is optional, does not persist the email and never spends the PDF',async({page})=>{
  const attempts: unknown[]=[];
  await page.route('**/api/v1/guest/entry',async route=>{
    attempts.push(route.request().postDataJSON());
    await route.fulfill({status:403,json:{detail:'Denied'}});
  });
  await page.goto('/');
  await button(page,'Continue as guest').click();
  await expect(button(page,'Open review workspace')).toBeDisabled();
  await page.getByLabel('Admin email',{exact:true}).fill('invitation@example.test');
  await button(page,'Open review workspace').click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(attempts).toEqual([{email:'invitation@example.test'}]);
  await button(page,'Not now').click();
  await expect(dialog(page)).toBeVisible();
  await page.goBack();
  await button(page,'Continue as guest').click();
  await expect(page.getByLabel('Admin email',{exact:true})).toHaveValue('');
  await button(page,'Close').click();
  await expect(page.getByLabel('Admin email',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBeNull();
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,history.state]))).not.toContain('invitation@example.test');
  expect(attempts).toHaveLength(1);
});

test('an accepted invite still checks the session and the server plan',async({page})=>{
  await prepare(page,true);
  const id=identity(1);
  const access=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:id,aal:'aal1',exp:2147483647})).toString('base64url'),'fixture0'].join('.');
  const paths:string[]=[];
  page.on('request',r=>paths.push(new URL(r.url()).pathname));
  await page.route('**/api/v1/guest/entry',async r=>{
    expect(r.request().postDataJSON()).toEqual({email:'invited@example.test'});
    await r.fulfill({json:{access_token:access,refresh_token:'synthetic',expires_in:3600,
      user:{id,email:'person1@example.test'},valid_until:'2038-01-01T00:00:00Z'}});
  });
  await page.goto('/');
  await button(page,'Continue as guest').click();
  await page.getByLabel('Admin email',{exact:true}).fill('invited@example.test');
  await button(page,'Open review workspace').click();
  await expect.poll(()=>paths).toContain('/api/v1/capabilities');
  expect(paths).toContain('/auth/v1/user');
  expect(paths).not.toContain('/auth/v1/otp');
  await expect(page.getByRole('dialog',{name:'Guest access'})).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),marker)).toBeNull();
});
