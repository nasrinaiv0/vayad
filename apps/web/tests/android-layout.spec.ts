import {expect, test, type Page} from '@playwright/test';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174',hasTouch:true, viewport:{width:320,height:640},reducedMotion:'reduce'});

async function androidAccount(page:Page) {
  await page.addInitScript(()=>{
    let value:string|null=null;
    const vault={read:async()=>({value}), write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession:vault}}});
  });
  const session=await prepare(page,true);
  await session.login();
  await skipSetupToHome(page);
}

test('Android navigation stays flat with large text and five reachable destinations',async({page})=>{
  await androidAccount(page);
  await page.screenshot({path:test.info().outputPath('home.png')});
  await expect(page.locator('.dock button')).toHaveCount(5);
  await expect(page.locator('.bottom .composer')).toHaveCSS('box-shadow','none');
  await expect(page.locator('.bottom .edge-blur')).toBeHidden();
});

test('Aries asks before sending and renders an authenticated answer after Allow',async({page})=>{
  await androidAccount(page);
  const calls:string[]=[];
  await page.route('**/api/v1/assistant/chat',async route=>{
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    calls.push(route.request().postDataJSON().messages.at(-1).text);
    await route.fulfill({json:{source:'model',text:'Start by adding up your costs.',card:null,nothing_done:false}});
  });
  await page.evaluate(()=>document.documentElement.style.fontSize='21px');
  const prompt='What should I charge for a logo?';
  await page.locator('#composer-input').fill(prompt);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const consent=page.getByRole('region',{name:'Let Aries AI answer?'});
  const allow=consent.getByRole('button',{name:'Allow',exact:true});
  await expect(allow).toBeVisible();
  await allow.scrollIntoViewIfNeeded();
  await page.screenshot({path:test.info().outputPath('allow.png')});
  expect(calls).toEqual([]);
  const boxes=await consent.locator('button').evaluateAll(ns=>ns.map(n=>n.getBoundingClientRect().toJSON()));
  expect.soft(boxes[0].height).toBe(boxes[1].height);
  expect.soft(boxes[0].width).toBeCloseTo(boxes[1].width,0);
  expect.soft(boxes.every(b=>b.x>=0 && b.right<=320 && b.height>=44)).toBe(true);
  await allow.tap();
  await expect(page.getByText('Start by adding up your costs.')).toBeVisible();
  expect(calls).toEqual([prompt]);
  await page.screenshot({path:test.info().outputPath('reply.png')});
});

test('Android automation keeps every date plus on screen when adding steps',async({page})=>{
  await androidAccount(page);
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Automation'}).click();
  const map=page.locator('.map-view');
  await expect(map).toBeVisible();
  for(const count of [4,5,6]){
    const plus=map.locator('.map-timing .map-plus');
    await expect(plus).toHaveCount(count);
    await page.screenshot({path:test.info().outputPath('plan-'+count+'.png')});
    const bounds=await map.evaluate(el=>{
      const frame=el.getBoundingClientRect();
      return [...el.querySelectorAll('.map-plus > span')].every(n=>{
        const r=n.getBoundingClientRect();
        return r.width>=20 && r.left>=frame.left && r.right<=frame.right;
      });
    });
    expect.soft(bounds).toBe(true);
    if(count<6) await plus.first().tap();
  }
});

test('folding during a conversation keeps unsent text and reachable controls',async({page})=>{
  await androidAccount(page);
  const input=page.locator('#composer-input');
  await input.fill('Keep this unsent');
  for(const [width,height] of [[344,882],[768,896],[896,768],[720,360],[320,640]] as const){
    await page.setViewportSize({width,height});
    await expect(input).toHaveValue('Keep this unsent');
    await expect(page.getByRole('button',{name:'Send',exact:true}),String(width)+'×'+height).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});
