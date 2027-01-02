import {invoices, keepBook} from './invoiceBook';
import {prepare,identity,skipSetupToHome} from './sessionFixture';
import {expect, test} from '@playwright/test';
import {answerSender, editLine, reviewPage, setDetails} from './helpers';
import AxeBuilder from '@axe-core/playwright';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});

for(const paid of [false,true]) {
  test((paid?'Paid':'Free')+' setup keeps the sign-in confirmation clear of Close and Skip',async({page})=>{
    await page.clock.install();
    const {login}=await prepare(page,paid);
    await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now())+1000));
    await login();
    // Let the lazy setup route replace its fallback before the confirmation expires.
    await expect(page.locator('.signin-celebration')).toBeVisible();
    const bar=page.locator('.ob-bar');
    await expect.poll(async()=>{
      await page.clock.runFor(100);
      return bar.isVisible();
    },{intervals:[100,150,250,500]}).toBe(true);
    await expect(bar.getByRole('button',{name:'Skip for now'})).toBeVisible();
    const status=bar.getByRole('status').filter({hasText:/signed in/i});
    const progress=bar.getByRole('list',{name:/Step 1 of/});
    await expect(status).toBeVisible();
    await expect(progress).toHaveCSS('opacity','0');
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[390,844],[768,1024],[320,568]] as const) {
      await page.setViewportSize({width,height});
      await page.evaluate(size=>document.documentElement.dataset.textSize=size,width===320?'larger':'normal');
      const layout=await bar.evaluate(el=>{
        const [close,skip]=Array.from(el.querySelectorAll('button'),b=>b.getBoundingClientRect());
        const message=el.querySelector('.signin-celebration-card')!.getBoundingClientRect();
        return {
          clear:!!close && !!skip && close.right<=message.left && message.right<=skip.left,
          fits:el.scrollWidth<=el.clientWidth+1,
        };
      });
      expect(layout).toEqual({clear:true,fits:true});
      await expect(page.locator('.fox-chase:visible')).toHaveCount(1);
    }
    const skip=bar.getByRole('button',{name:'Skip for now'});
    if(!paid) {
      const position=await skip.boundingBox();
      await page.clock.runFor(1500);
      await expect(status).toHaveCount(0);
      await expect(progress).toHaveCSS('opacity','1');
      expect(await skip.boundingBox()).toEqual(position);
    }
    // In the paid case skip immediately, before the timer can dismiss the message.
    await skip.click();
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole('status').filter({hasText:/signed in/i})).toHaveCount(0);
  });
}

test('Free offers a personal walkthrough and blocks every paid workspace directly',async ({page})=>{
  const {requests,login}=await prepare(page);
  await login();
  await expect(page.locator('.step-guide')).toBeVisible();
  await expect(page.getByRole('radio',{name:/business/})).toHaveCount(0);
  await page.getByText('Skip for now').click();
  await expect(page.getByLabel('Ask AI or create an invoice')).toHaveCount(0);
  await expect(page.getByRole('navigation',{name:'Primary'}).getByRole('button')).toHaveCount(5);
  await page.goto('/#invoices');
  await expect(page.getByRole('heading',{name:'Invoices',exact:true})).toBeVisible();
  await expect(page.getByRole('radio',{name:'Archived'})).toHaveCount(0);
  for(const target of ['automation','settings/automation','settings/ai','settings/sync','settings/business','settings/recurring','settings/automation-history','settings/methods','settings/terms-policies','settings/branding','settings/connected','settings/backup']){
    await page.goto('/#'+target);
    const compare=page.getByRole('button',{name:'Compare plans',exact:true});
    await expect(compare).toBeVisible();
    await expect(compare.locator('svg')).toHaveCount(0);
    await expect(page.locator('.studio,.flow-path,.ob-form,.account-actions')).toHaveCount(0);
  }
  // Help answers everyone, whatever the plan.
  await page.goto('/#help');
  await expect(page.getByRole('heading',{name:/Help/}).first()).toBeVisible();
  await expect(page.getByRole('button',{name:'Compare plans',exact:true})).toHaveCount(0);
  await page.goto('/#clients');
  await page.getByRole('button',{name:'Add client'}).first().click();
  await page.getByLabel('Client name').fill('Local contact');
  await page.getByRole('button',{name:'Save client'}).click();
  await expect(page.getByRole('heading',{level:1,name:'Local contact'})).toBeVisible();
  await page.getByRole('button',{name:'New invoice'}).click();
  await expect(page.getByText('Local contact').first()).toBeVisible();
  await expect(page.getByText(/Schedule an email|Schedule a follow-up/)).toHaveCount(0);
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  const review=reviewPage(page);
  await expect(review.getByRole('button',{name:'Download PDF'})).toBeVisible();
  await expect(review.getByRole('button',{name:/Send|^Save$/})).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('a paid archive moves an invoice without changing or deleting it', async ({page})=>{
  const {login}=await prepare(page,true);
  const {book,refuse}=await keepBook(page,invoices(1));
  const [kept]=book;
  let finish!: () => void;
  const pending = new Promise<void>(done=>{finish=done;});
  const writes:string[]=[];
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices');
  const more=page.getByRole('button',{name:'More for invoice INV-0101'});
  const archive=async()=>{await more.click();await page.getByRole('menuitem',{name:'Archive'}).click();};
  await expect(more).toBeVisible();
  refuse(true);
  await archive();
  await expect(page.getByText(/couldn’t confirm the move/i)).toBeVisible();
  // The next move happens, but its answer is lost.
  await page.route('**/rest/v1/invoice_draft_archive*',async r=>{
    const req=r.request();
    expect(req.headers().authorization).toMatch(/^Bearer /);
    writes.push(req.method());
    if (req.method()==='POST') {
      expect(req.postDataJSON()).toEqual({draft_id:kept!.id});
      kept!.archived=true;
      await pending;
      return r.abort();
    }
    const params=new URL(req.url()).searchParams;
    expect(params.get('draft_id')).toBe('eq.'+kept!.id);
    expect(params.get('owner_id')).toBe('eq.'+identity(1));
    kept!.archived=false;
    return r.fulfill({json:[{draft_id:kept!.id}]});
  });
  await archive();
  await expect(page.getByRole('button',{name:/^Haven Coffee/})).toBeDisabled();
  finish();
  await expect(page.getByText('No invoices yet')).toBeVisible();
  await expect(page.getByText(/couldn’t confirm the move/i)).toBeVisible();
  await page.getByRole('radio',{name:'Archive'}).click();
  await expect(page.getByRole('button',{name:/^Haven Coffee/})).toBeVisible();
  await more.click();
  await page.getByRole('menuitem',{name:'Restore'}).click();
  await expect(page.getByText('Nothing in the archive')).toBeVisible();
  await page.getByRole('radio',{name:'All',exact:true}).click();
  await expect(more).toBeVisible();
  expect(writes).toEqual(['POST','DELETE']);
  expect(kept!.archived).toBe(false);
});

test('Automation on Free is a page of its own that says what Premium does today',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#automation');
  await expect(page.getByRole('heading',{level:1,name:'Automation'})).toBeVisible();
  await expect(page.locator('.plan-required')).toContainText('Vayad says when each one is ready, and you send it.');
  // A page of Settings already has its title in the bar.
  await page.goto('/#settings/automation');
  await expect(page.getByRole('heading',{level:1})).toHaveCount(1);
});

test('a person without a shared business sees no link to its history',async ({page})=>{
  const {login}=await prepare(page,true);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#clients');
  await expect(page.getByRole('button',{name:'Add client'})).toBeVisible();
  // The history is asked for only where a shared business exists, so nothing can arrive late.
  await page.waitForTimeout(300);
  await expect(page.getByRole('button',{name:'Business collection history'})).toHaveCount(0);
});

test('Free can import spreadsheet rows without an AI analysis action', async ({page})=>{
  const {login,requests}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button',{name:'Import line items from a spreadsheet'}).click();
  await page.getByRole('dialog',{name:'Import line items'}).locator('input[type=file]').setInputFiles({
    name:'quote.csv',mimeType:'text/csv',buffer:Buffer.from('Description,Qty,Unit price\nDesign,2,75\n'),
  });
  const review=page.getByRole('dialog',{name:'Review import'});
  await expect(review.getByRole('region',{name:'Imported rows'})).toContainText('Design');
  await expect(review.getByRole('button',{name:/Analyze with NasrinAI/})).toHaveCount(0);
  await review.getByRole('button',{name:'Add 1 item'}).click();
  await expect(page.locator('.lines .row-item')).toContainText('Design');
  expect(requests).toEqual([]);
});

test('Free releases its one account spot after logout and accepts a different login',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.locator('.profile').click();
  const panel=page.getByRole('dialog',{name:'Your account'});
  await expect(panel.getByText('River Lane')).toBeVisible();
  await expect(panel.getByText('Free', {exact:true})).toBeVisible();
  await expect(panel.getByRole('button',{name:'Add another account'})).toBeVisible();
  await expect(panel.getByRole('button',{name:'Security'})).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
  await panel.getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect((await page.context().cookies()).some(cookie=>cookie.name.includes('auth-token'))).toBe(false);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('person1@');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'))).toBeNull();
  await login(2);
  await page.getByText('Skip for now').click();
  await page.locator('.profile').click();
  await expect(page.getByText('person2@example.test',{exact:true})).toBeVisible();
  await expect(page.getByText('person1@example.test',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Add another account'}).click();
  await login(3);
  await page.getByRole('button',{name:'Switch account',exact:true}).click();
  await expect(page.getByText('Skip for now')).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('vayad.accountSlots.v1')!).ids)).toHaveLength(1);
});

test('a second Premium account keeps its own invoice and one spot through downgrade and upgrade',async ({page})=>{
  const {login,setPaid}=await prepare(page,true);
  for (const n of [1,2]) {
    await login(n);
    if(n>1) await page.getByRole('button',{name:'Switch account',exact:true}).click();
    await skipSetupToHome(page);
    await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
    if (n===1) {
      await page.locator('.profile').click();
      await page.getByRole('button',{name:'Add another account'}).click();
    }
  }
  await page.goto('/#invoices/new');
  await setDetails(page,{client:'My private invoice'});
  const draft=()=>page.evaluate(id=>localStorage.getItem('vayad.draft.'+id),identity(2));
  await expect.poll(draft).toContain('My private invoice');
  const slots=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('vayad.accountSlots.v1')!));
  const before=await slots();
  expect(before.ids).toHaveLength(2);
  setPaid(false);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(slots).toMatchObject({ids:[before.active],active:before.active});
  await expect(page.locator('.bill-to')).toContainText('My private invoice');
  await page.context().clearCookies();
  await page.goto('/#signin');
  await page.reload();
  await login(1);
  await expect(page.getByText(/one account on this device/i)).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);
  await page.getByRole('button',{name:'Use another account'}).click();
  expect(await draft()).toContain('My private invoice');
  await login(2);
  await expect(page.locator('.app-header')).toBeVisible();
  await expect(page.getByLabel('Ask AI or create an invoice')).toHaveCount(0);
  setPaid(true);
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('My private invoice');
});

test('a failed plan check never shows a paid account the Free device limit or closes an open workspace',async ({page})=>{
  const {login}=await prepare(page,true);
  for (const n of [1,2]) {
    await login(n);
    if(n>1) await page.getByRole('button',{name:'Switch account',exact:true}).click();
    await page.getByText('Skip for now').click();
    await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
    if (n===1) {
      await page.locator('.profile').click();
      await page.getByRole('button',{name:'Add another account'}).click();
    }
  }
  // Second account open; the background recheck fails (e.g. the phone returns without signal).
  await page.route('**/api/v1/capabilities',r=>r.fulfill({status:503,json:{detail:'unavailable'}}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(500);
  await expect(page.locator('.app-header')).toBeVisible();
  await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
  await expect(page.getByText(/Device limit reached/i)).toHaveCount(0);
  // Starting up while the plan cannot be checked explains that, instead of claiming the Free limit.
  await page.reload();
  await expect(page.getByText('We couldn’t check your plan. Check your connection, then try again.')).toBeVisible();
  await expect(page.getByText(/one account on this device/i)).toHaveCount(0);
  await page.unroute('**/api/v1/capabilities');
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.locator('.app-header')).toBeVisible();
});

test('a plan that can’t be checked never costs a Free person what is on this device',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const key='vayad.contacts.'+identity(1);
  await page.evaluate(([name,clients])=>localStorage.setItem(name!,clients!),
    [key,JSON.stringify([{id:identity(50),name:'Dirk',email:''}])]);
  await page.route('**/api/v1/capabilities',r=>r.fulfill({status:503,json:{detail:'unavailable'}}));
  await page.reload();
  await expect(page.getByText('We couldn’t check your plan.',{exact:false})).toBeVisible();
  await expect(page.locator('.access-retry .button.primary')).toHaveText('Try again');
  await page.getByRole('button',{name:'Log out',exact:true}).click();
  const question=page.getByRole('dialog',{name:'Log out and clear device data?'});
  await expect(question).toBeVisible();
  expect(await page.evaluate(name=>localStorage.getItem(name),key)).toContain('Dirk');
  await question.getByRole('button',{name:'Cancel'}).click();
  await page.unroute('**/api/v1/capabilities');
  await page.getByRole('button',{name:'Try again'}).click();
  await page.goto('/#clients');
  await expect(page.getByText('Dirk')).toBeVisible();
});

test('a denied session locks the current workspace until a verified retry',async ({page})=>{
  const {login}=await prepare(page,true);
  await login();
  await page.getByText('Skip for now').click();
  await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
  await page.route('**/api/v1/capabilities',r=>r.fulfill({status:401,json:{detail:'Verified session required'}}));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button',{name:'Sign in again'})).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);
  await expect(page.getByText(/Device limit reached/i)).toHaveCount(0);
  await page.unroute('**/api/v1/capabilities');
  await page.reload();
  await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
});

test('a malformed plan response cannot claim a device slot',async ({page})=>{
  const {login}=await prepare(page);
  await page.route('**/api/v1/capabilities',async r=>{
    const response=await r.fetch();
    await r.fulfill({response,json:{...await response.json(),verified_identity:true,premium_designs:'false'}});
  });
  await login();
  await expect(page.getByText(/couldn’t check your plan/)).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'))).toBeNull();
});

test('returning sign-in focuses Home and leaves the account button reachable',async ({page})=>{
  const {login}=await prepare(page,true);
  // A returning person has already seen setup. Nothing else moves focus after the code field disappears.
  await page.evaluate(id=>sessionStorage.setItem('vayad.onboarding.offered.'+id,'1'),identity(1));
  await login();
  await expect(page.getByRole('heading',{name:'Home',level:1,exact:true})).toBeVisible();
  await expect(page.locator('main#content')).toBeFocused();
  await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
  await expect(page.getByRole('dialog',{name:'Your account'})).toContainText('person1@example.test');
});

test('Premium switching reserves three spots until an account logs out',async ({page})=>{
  test.slow(); // Six complete sign-ins, including a rejected fourth account and a return visit.
  const {login}=await prepare(page,true);
  for(const n of [1,2,3]){
    await login(n);
    if(n>1) await page.getByRole('button',{name:'Switch account',exact:true}).click();
    await skipSetupToHome(page);
    await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
    await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
    await expect(page.getByText('person'+n+'@example.test',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Add another account'}).click();
  }
  await login(4);
  await expect(page.getByText(/three accounts on this device/i)).toBeVisible();
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await expect(page.getByText('person3@example.test',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Add another account'}).click();
  await login(2);
  await page.getByRole('button',{name:'Switch account',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Home',exact:true,level:1})).toBeVisible();
  await page.getByRole('banner').getByRole('button',{name:/account/i}).click();
  await expect(page.getByRole('dialog',{name:'Your account'})).toContainText('person2@example.test');
  await page.getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  const remaining=await page.evaluate(()=>JSON.parse(localStorage.getItem('vayad.accountSlots.v1')!));
  expect(remaining.ids).toHaveLength(2);
  expect(remaining.active).toBeNull();
  await login(4);
  await expect(page.getByText('Skip for now')).toBeVisible();
});

test('Free setup applies currency and terms to a blank draft and keeps existing edits',async ({page})=>{
  const {login}=await prepare(page);
  const totals=page.waitForRequest(r=>r.url().endsWith('/api/v1/draft/invoice-totals'));
  await login();
  await page.getByLabel('Your name').fill('River Lane');
  await page.getByRole('button',{name:'Continue'}).click();
  await page.getByRole('combobox',{name:'Currency',exact:true}).selectOption('JPY');
  await page.getByRole('button',{name:'14 days'}).click();
  await page.getByRole('button',{name:'Finish setup'}).click();
  await expect(page.getByText(/invoice you started stays as it is/)).toHaveCount(0);
  await page.getByRole('button',{name:'Start invoicing'}).click();
  await expect(page.getByText(/Net 14 days · JPY/)).toBeVisible();
  const headers=(await totals).headers();
  expect(headers.authorization).toMatch(/^Bearer /);
  expect(headers['x-vayad-workspace']).toBe('personal');
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  await page.getByLabel('Description 1').fill('Design services');
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.goto('/#welcome');
  await page.getByRole('button',{name:'Continue'}).click();
  await page.getByRole('combobox',{name:'Currency',exact:true}).selectOption('EUR');
  await page.getByRole('button',{name:'Finish setup'}).click();
  await expect(page.getByText(/invoice you started stays as it is/)).toBeVisible();
  await page.getByRole('button',{name:'Start invoicing'}).click();
  await expect(page.getByText(/Net 14 days · JPY/)).toBeVisible();
  await expect(page.getByRole('button',{name:/Edit line 1: Design services/})).toBeVisible();
});

test('the plane and fox loop automatically in both directions and respect reduced motion',async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await prepare(page);
  await page.locator('.fox-footfall').waitFor({state:'attached'});
  await expect(page.getByRole('button',{name:/play background|pause background/i})).toHaveCount(0);
  await expect.poll(()=>page.locator('.fox-chase').evaluate(el=>el.getAnimations({subtree:true}).some(a=>
    a.playState==='running' && a.effect?.getTiming().iterations===Infinity))).toBe(true);
  const chase=page.locator('.fox-chase');
  const frames=await chase.evaluate(stage=>{
    const animations=stage.getAnimations({subtree:true});
    const positions=[.16,.25,.43,.57,.74,.84].map(fraction=>{
      for(const anim of animations) anim.currentTime=5800*fraction;
      const x=(name:string)=>{const box=stage.querySelector(name)!.getBoundingClientRect();return box.left+box.width/2};
      const bounds=stage.getBoundingClientRect();
      const glider=stage.querySelector('.fox-glider')!.getBoundingClientRect();
      const runner=stage.querySelector('.fox-walk')!.getBoundingClientRect();
      return {fox:x('.fox-walk'),plane:x('.fox-glider'),pose:getComputedStyle(stage.querySelector('.fox-footfall')!).backgroundPosition,
        inside:[glider,runner].every(b=>b.left>=bounds.left-1 && b.right<=bounds.right+1 && b.top>=bounds.top-1)};
    });
    return {positions,looping:animations.length>=4 && animations.every(a=>a.playState==='running' && a.effect?.getTiming().iterations===Infinity)};
  });
  expect(frames.looping).toBeTruthy();
  expect(frames.positions.every(p=>p.inside)).toBeTruthy();
  expect(new Set(frames.positions.map(p=>p.pose)).size).toBeGreaterThan(2);
  const [a,b,c,d,e,f]=frames.positions;
  expect(b!.fox).toBeGreaterThan(a!.fox);
  expect(c!.fox).toBeGreaterThan(d!.fox);
  expect(f!.fox).toBeGreaterThan(e!.fox);
  expect(a!.plane).toBeGreaterThan(a!.fox);
  expect(d!.plane).toBeLessThan(d!.fox);
  expect(f!.plane).toBeGreaterThan(f!.fox);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(chase.locator('.fox-walk')).toBeHidden();
  await expect(chase.locator('.fox-wave')).toBeVisible();
  expect(await chase.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
});

test('a Free web download celebrates the handoff without claiming that the file was saved', async ({page})=>{
  const {login}=await prepare(page);
  await page.route('**/templates/VAY-001/draft.pdf*',r=>r.fulfill({contentType:'application/pdf',body:'%PDF-1.4\ncontent\n%%EOF'}));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await editLine(page,1,{description:'Website'});
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  const review=reviewPage(page);
  const download=page.waitForEvent('download');
  await review.getByRole('button',{name:'Download PDF'}).click();
  expect((await download).suggestedFilename()).toBe('invoice-INV-0001.pdf');
  const sheet=page.getByRole('dialog',{name:'Your PDF'});
  await expect(sheet.getByRole('status').filter({hasText:'Download started.'})).toBeVisible();
  await expect(sheet.locator('.fox-chase[data-moment=success]')).toHaveCount(1);
  await expect(sheet).not.toContainText('PDF saved.');
});

test('a Free Android download requires an explicit file selection, including after cancellation',async ({page})=>{
  await page.addInitScript(()=>{
    let choices=0;
    const saved:unknown[]=[];
    Object.assign(window, {saved,Capacitor:{Plugins:{VayadPDF:{
      choose:async()=>++choices===1 ? {cancelled:true} : {ticket:'chosen-on-device'},
      save:async(input:unknown)=>{saved.push(input);},
    }}}});
  });
  const {login}=await prepare(page);
  const pdf='%PDF-1.4\nexample\n%%EOF';
  let count=0;
  await page.route('**/templates/VAY-001/draft.pdf*',r=>{
    expect(r.request().headers().authorization).toMatch(/^Bearer /);
    count++;
    return r.fulfill({contentType:'application/pdf',body:pdf});
  });
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await editLine(page,1,{description:'Website'});
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  const download=page.getByRole('button',{name:'Download PDF'});
  await expect(download).toBeVisible();
  await download.click();
  const again=page.getByRole('dialog',{name:'Your PDF'}).getByRole('button',{name:'Save',exact:true});
  await expect(again).toBeEnabled();
  const saved=()=>page.evaluate(()=>(window as unknown as {saved:unknown[]}).saved);
  expect(await saved()).toEqual([]);
  await expect(page.getByText('PDF saved.')).toHaveCount(0);
  await expect(page.getByText('Download started.')).toHaveCount(0);
  await again.click();
  await expect.poll(saved).toEqual([{ticket:'chosen-on-device',base64:Buffer.from(pdf).toString('base64')}]);
  await expect(page.getByText('PDF saved.')).toBeVisible();
  // The page is made once; a second try only opens the file window again.
  expect(count).toBe(1);
  await expect(page.getByRole('button',{name:/Share invoice/})).toHaveCount(0);
});

test('logging out while the file picker is open cancels access to the previous draft',async ({page})=>{
  await page.addInitScript(()=>{
    Object.assign(window, {saved:false,Capacitor:{Plugins:{VayadPDF:{
      choose:()=>new Promise(resolve=>Object.assign(window,{selectFile:()=>resolve({ticket:'ticket'})})),
      save:()=>Object.assign(window,{saved:true}),
    }}}});
  });
  const {login}=await prepare(page);
  await page.route('**/templates/VAY-001/draft.pdf*',r=>r.fulfill({contentType:'application/pdf',body:'%PDF-1.4\ncontent\n%%EOF'}));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await editLine(page,1,{description:'Website'});
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  await page.getByRole('button',{name:'Download PDF'}).click();
  await page.waitForFunction(()=> 'selectFile' in window);
  const other=await page.context().newPage();
  await other.goto('http://127.0.0.1:4174/#home');
  // The name given at the review is saved, so this tab opens without offering setup again.
  await expect(other.locator('.app-header')).toBeVisible();
  await other.locator('.profile').click();
  await other.getByRole('button',{name:'Log out'}).click();
  await other.getByRole('button',{name:'Log out and clear'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await page.evaluate(()=>(window as unknown as {selectFile:()=>void}).selectFile());
  await page.waitForTimeout(200);
  expect(await page.evaluate(()=>(window as unknown as {saved:boolean}).saved)).toBe(false);
});

test('an unverified plan response grants neither the paid workspace nor a device slot',async ({page})=>{
  const {login}=await prepare(page,true);
  await page.route('**/api/v1/capabilities',async r=>{
    const response=await r.fetch();
    await r.fulfill({response,json:{...await response.json(),verified_identity:false,premium_designs:true}});
  });
  await login();
  await expect(page.getByText(/couldn’t check your plan/)).toBeVisible();
  await expect(page.locator('.app-header')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'))).toBeNull();
});

test('the old support shortcut opens sign-in, and the help shortcut protects templates', {tag:'@packaged'}, async ({page}) => {
  const {requests} = await prepare(page);
  await page.goto('/#local/settings/contact');
  await expect(page.getByLabel('Email address')).toBeEditable();
  await page.goto('/support');
  await page.locator('summary', {hasText: 'How do I use a template?'}).click();
  await page.getByRole('link', {name:'Sign in to view templates'}).click();
  await expect(page).toHaveURL(/#templates$/);
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect(page.locator('.app-header,.bill-to,.design-tile,.designs')).toHaveCount(0);
  expect(requests).toEqual([]);
});

// Owner request, 25 December 2026: help, a report and the service status are open to Free accounts.
test('Free accounts can read help, report a problem and see the service status', async ({page}) => {
  const {login, requests} = await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#settings/contact');
  await expect(page.getByRole('heading', {name:'Contact us', exact:true})).toBeFocused();
  await expect(page.getByRole('link', {name:'support@nasrinai.com'})).toHaveAttribute('href', 'mailto:support@nasrinai.com');
  await expect(page.getByRole('link', {name:'Email this report'})).toHaveAttribute('href', /^mailto:support@nasrinai\.com\?subject=/);
  await expect(page.getByRole('region', {name:'Service status'})).toContainText('Working');
  await page.getByRole('button', {name:'Open Help Center'}).click();
  await expect(page.getByRole('heading', {level:1, name:'Help Center'})).toBeVisible();
  await expect(page.getByText('Where do I start?')).toBeVisible();
  await expect(page.getByRole('button', {name:'Compare plans'})).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('Free grouped Settings keep cloud, provider and backup tools gated', async ({page}) => {
  const {login, requests} = await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  for (const id of ['data', 'invoice-defaults', 'help-about']) {
    await page.goto('/#settings/' + id);
    await expect(page.locator('.panel-body')).toBeVisible();
    await expect(page.locator('#sec-title-backup, #sec-title-sync, #sec-title-branding')).toHaveCount(0);
  }
  await page.goto('/#settings/theme');
  await expect(page.getByRole('switch', {name:'Local weather'})).toBeVisible();
  await page.goto('/#settings/profile');
  await expect(page.getByRole('button',{name:'Remove from this device'})).toBeVisible();
  expect(requests).toEqual([]);
});

test('personal settings do not offer switches limited to the demo dashboard',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#settings/notifications');
  await expect(page.getByText('Email and push alerts aren’t available yet.', {exact: false})).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(0);
  await page.goto('/#settings/invoice-defaults');
  await expect(page.getByRole('heading',{name:'Invoice defaults'})).toBeVisible();
  await expect(page.getByRole('switch',{name:'Show outstanding balances'})).toHaveCount(0);
});

test('a signed-in local clearing link cannot erase account records or expose local work',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.evaluate(()=>{
    localStorage.setItem('vayad.draft.local-v1','private guest text');
    localStorage.setItem('vayad.draft.00000000-0000-4000-8000-000000000001','private account text');
  });
  await page.goto('/#local/settings/data');
  await expect(page.getByRole('heading',{name:'Local data is separate'})).toBeVisible();
  await expect(page.getByText(/Save your invoice and contacts/)).toBeVisible();
  await expect(page.getByRole('button',{name:'Clear data on this device'})).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('private guest text');
  expect(await page.evaluate(()=>localStorage.getItem('vayad.draft.local-v1'))).toBe('private guest text');
  const response=page.waitForResponse('**/api/v1/capabilities');
  await page.getByRole('button',{name:'Back to Vayad'}).click();
  await response;
  await expect(page.getByRole('navigation',{name:'Primary'})).toBeVisible();
  await expect(page).toHaveURL(/#home$/);
});

test('a signed-in reader opening the public templates link stays in their own workspace', {tag:'@packaged'},async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await expect(page.getByRole('navigation',{name:'Primary'})).toBeVisible();
  await page.goto('/support');
  await page.locator('summary', {hasText: 'How do I use a template?'}).click();
  await page.getByRole('link',{name:'Sign in to view templates'}).click();
  await expect(page).toHaveURL(/#templates$/);
  await expect(page.getByRole('heading',{name:'Templates',exact:true}).first()).toBeVisible();
  await expect(page.locator('.app-header')).not.toContainText('Local mode');
});

test('Android keeps the session in the native vault and clears it on logout',async({page})=>{
  const vault={value:null as string|null, writes:0};
  await page.exposeFunction('vaultGet',()=>({value:vault.value}));
  await page.exposeFunction('vaultPut',({value}:{value:string})=>{vault.value=value;vault.writes++;});
  await page.exposeFunction('vaultClear',()=>{vault.value=null;});
  await page.addInitScript(()=>{
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android', Plugins:{VayadSecureSession:{
      read:Reflect.get(window,'vaultGet'),write:Reflect.get(window,'vaultPut'),clear:Reflect.get(window,'vaultClear'),
    }}}});
  });
  const {login}=await prepare(page);
  await expect(page.getByLabel('Email address')).toBeEditable();
  for (const name of ['Continue with Apple','Continue with Google']) {
    await expect(page.getByRole('button',{name,exact:true})).toBeEnabled();
  }
  await login();
  await page.getByText('Skip for now').click();
  expect(vault.writes).toBeGreaterThan(0);
  expect(vault.value).toContain('refresh_token');
  expect((await page.context().cookies()).filter(c=>c.name.includes('auth-token'))).toEqual([]);
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('refresh_token');
  await page.reload();
  await page.locator('.profile').click();
  await page.getByRole('dialog',{name:'Your account'}).getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(vault.value).toBeNull();
});

test('Android does not switch back to browser credentials when the vault is missing',async({page})=>{
  await page.addInitScript(()=>{Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{}}});});
  await prepare(page);
  await expect(page.getByLabel('Email address')).toHaveCount(0);
  await page.goto('/#local/invoices/new');
  await expect(page.getByText(/Sign-in is unavailable/)).toBeVisible();
  await expect(page.locator('.bill-to,.app-header,.bottom')).toHaveCount(0);
  await expect(page.getByLabel('Email address')).toHaveCount(0);
});

test('a cleared account session cannot download a stale draft backup',async({page})=>{
  const {login}=await prepare(page,true);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#settings/backup');
  const backup=page.getByRole('button',{name:'Download backup',exact:true});
  await expect(backup).toBeVisible();
  const downloaded:string[]=[];
  page.on('download',d=>downloaded.push(d.suggestedFilename()));
  await page.context().clearCookies();
  await backup.click();
  await expect(page.getByText('The backup wasn’t saved. Check that you are signed in, then try again.')).toBeVisible({timeout:3500});
  expect(downloaded).toHaveLength(0);
});

test('Free opens an older draft with Standard and keeps its original content for a future upgrade',async({page})=>{
  const {login}=await prepare(page);
  const key='vayad.draft.'+identity(1);
  await page.evaluate(k=>localStorage.setItem(k,JSON.stringify({
    currency:'PHP',clientName:'Previous client',issueDate:'2026-12-01',termsDays:30,notes:'Terms preserved',
    lines:[{description:'Editing',quantity:'2',unit_price:'30.00'}],
    snapshot:{reference:'PO-22',presentation:{sender_label:'Sender',tagline:'',catalog_template:{id:'VAY-090',orientation:'landscape'}}},
  })),key);
  await page.route('**/templates/*/draft.pdf*',r=>r.fulfill({contentType:'application/pdf',body:'%PDF-1.4\ncontent\n%%EOF'}));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Previous client');
  await expect(page.getByText(/Your download uses the Standard design/)).toBeVisible();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  const review=reviewPage(page);
  await expect(review.locator('.catalog-paper')).toHaveCount(0);
  const pdf=page.waitForRequest('**/templates/*/draft.pdf*');
  await review.getByRole('button',{name:'Download PDF'}).click();
  const request=await pdf;
  expect(request.url()).toMatch(/templates\/VAY-001\/draft\.pdf\?orientation=portrait$/);
  const content=request.postDataJSON();
  expect(content).toMatchObject({client_name:'Previous client',reference:'PO-22',invoice:{notes:'Terms preserved'}});
  expect(content.presentation.catalog_template ?? null).toBeNull();
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toContain('VAY-090');
});

test('declined totals keep review locked until the signed service succeeds',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const totals='**/api/v1/draft/invoice-totals';
  await page.route(totals,route=>route.fulfill({status:503,json:{detail:'Totals unavailable'}}));
  await page.goto('/#invoices/new');
  const review=page.getByRole('button',{name:'Review',exact:true});
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await expect(review).toBeDisabled();
  await expect(page.getByRole('button',{name:'Download PDF'})).toHaveCount(0);
  await page.unroute(totals);
  const retry=page.waitForRequest(totals);
  await page.getByRole('button',{name:'Retry',exact:true}).first().click();
  const headers=(await retry).headers();
  expect(headers.authorization).toMatch(/^Bearer /);
  expect(headers['x-vayad-workspace']).toBe('personal');
  await expect(review).toBeEnabled();
});

test('Free plan links have one icon and omit the trailing arrow',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const home=page.locator('.device-workspace').getByRole('button',{name:/Compare plans/});
  await expect(home).toBeVisible();
  await expect(home.locator('svg')).toHaveCount(1);
  await page.locator('.profile').click();
  const plans=page.getByRole('dialog').getByRole('button',{name:'Compare plans'});
  await expect(plans.locator('svg')).toHaveCount(1);
  await plans.click();
  await expect(page.getByRole('heading',{name:'Compare plans'})).toBeVisible();
});

test('the paper plane clears the fox across an entire lap on hero and compact sheets', {tag:'@packaged'}, async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await prepare(page);
  const stage=page.locator('.fox-chase');
  const misses=await stage.evaluate(region=>{
    const glider=region.querySelector<SVGSVGElement>('.fox-glider')!;
    const walk=region.querySelector<HTMLElement>('.fox-walk')!;
    const wave=region.querySelector<HTMLElement>('.fox-wave')!;
    const laps=region.getAnimations({subtree:true}).filter(a=>a.effect!.getTiming().duration===5800);
    if(laps.length<3) throw new Error('Missing chase animations');
    for(const lap of laps) lap.pause();
    const results=[];
    for (const [width,height] of [[110,50],[124,76],[245,88],[320,140],[440,230]] as const) {
      Object.assign((region as HTMLElement).style,{width:width+'px',height:height+'px'});
      const bounds=region.getBoundingClientRect();
      for(let n=0;n<=200;n++) {
        for(const lap of laps) lap.currentTime=5800*n/200;
        const fox=(getComputedStyle(walk).visibility==='visible'?walk:wave).getBoundingClientRect();
        const plane=glider.getBoundingClientRect();
        const overlap=plane.left<fox.right && plane.right>fox.left && plane.top<fox.bottom && plane.bottom>fox.top;
        const outside=[plane,fox].some(b=>b.left<bounds.left-0.5 || b.right>bounds.right+0.5 ||
          b.top<bounds.top-0.5 || b.bottom>bounds.bottom+0.5);
        if(overlap || outside) { results.push({width,phase:n/200,overlap,outside}); break; }
      }
    }
    return results;
  });
  expect(misses).toEqual([]);
});

test('inconsistent totals never reach review, even with a successful response',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  const endpoint='**/api/v1/draft/invoice-totals';
  await page.route(endpoint,async route=>{
    const response=await route.fetch();
    const value=await response.json();
    await route.fulfill({response,json:{...value,total:'99.01'}});
  });
  await page.goto('/#invoices/new');
  const review=page.getByRole('button',{name:'Review',exact:true});
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await expect(review).toBeDisabled();
  await expect(page.getByRole('button',{name:'Download PDF'})).toHaveCount(0);
  await page.unroute(endpoint);
  await page.getByRole('button',{name:'Retry',exact:true}).first().click();
  await expect(review).toBeEnabled();
});

test('a Free account can delete a client saved on this device',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#clients');
  for(const name of ['Client to keep','Client to delete']){
    await page.getByRole('button',{name:'Add client'}).first().click();
    await expect(page.getByRole('dialog').getByRole('button',{name:'Delete client'})).toHaveCount(0);
    await page.getByLabel('Client name').fill(name);
    await page.getByRole('button',{name:'Save client'}).click();
    await expect(page.getByRole('heading',{level:1,name})).toBeVisible();
    await page.goBack();
  }
  await page.getByRole('button',{name:'Client to delete'}).click();
  await expect(page.getByRole('heading',{level:1,name:'Client to delete'})).toBeVisible();
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  await page.getByRole('button',{name:'Client settings'}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Delete client'}).click();
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  await dialog.getByRole('button',{name:'Delete client'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button',{name:'Client to delete'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Client to keep'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'Client to keep'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Client to delete'})).toHaveCount(0);
});

test('after Premium ends, a draft with payment methods still downloads, without them', async ({page}) => {
  const {login} = await prepare(page);
  const key = 'vayad.draft.' + identity(1);
  await page.evaluate(k => localStorage.setItem(k, JSON.stringify({
    currency: 'PHP', clientName: 'Previous client', issueDate: '2026-12-01', termsDays: 30, notes: '',
    lines: [{description: 'Editing', quantity: '2', unit_price: '30.00'}],
    snapshot: {payment_methods: [{name: 'GCash', details: 'Luna Studio\n0917 555 0142', code: null}], presentation: {sender_label: 'Sender', tagline: ''}},
  })), key);
  await page.route('**/templates/*/draft.pdf*', r => r.fulfill({contentType: 'application/pdf', body: '%PDF-1.4\ncontent\n%%EOF'}));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Previous client');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  const pdf = page.waitForRequest('**/templates/*/draft.pdf*');
  await reviewPage(page).getByRole('button', {name: 'Download PDF'}).click();
  // The service refuses a draft with payment methods from an account without Premium.
  expect((await pdf).postDataJSON().payment_methods ?? null).toBeNull();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toContain('GCash');
});

test('an old logout with a stale device entry allows a new Free sign-in',async ({page})=>{
  const {login}=await prepare(page);
  await page.evaluate(()=>localStorage.setItem('vayad.accountSlots.v1',JSON.stringify({salt:'older',ids:['a'.repeat(64)]})));
  await login(2);
  await expect(page.getByText('Skip for now')).toBeVisible();
  const ids=await page.evaluate(()=>JSON.parse(localStorage.getItem('vayad.accountSlots.v1')!).ids);
  expect(ids).toHaveLength(1);
  expect(ids).not.toContain('a'.repeat(64));
});

test('a failed remote revocation still releases a successfully cleared local session',async ({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.locator('.profile').click();
  const read=()=>page.evaluate(()=>localStorage.getItem('vayad.accountSlots.v1'));
  const before=await read();
  expect(before).toBeTruthy();
  await page.route('**/auth/v1/logout*',r=>r.fulfill({status:400,json:{message:'unavailable'}}));
  await page.getByRole('button',{name:'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(await read()).toBeNull();
  await login(2);
  await expect(page.getByText('Skip for now')).toBeVisible();
});
