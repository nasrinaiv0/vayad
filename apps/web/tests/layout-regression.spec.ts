import {test,expect} from '@playwright/test';

for(const width of [320,390]){
 test(`dock reserves a separate region at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.goto('/');
  const geometry=()=>page.evaluate(()=>({mainBottom:document.querySelector('main')!.getBoundingClientRect().bottom,dockTop:document.querySelector('.bottom')!.getBoundingClientRect().top}));
  const home=await geometry();
  console.log('home geometry',width,home);
  expect(home.mainBottom).toBeLessThanOrEqual(home.dockTop+1);
  await page.getByRole('button',{name:'New draft'}).click();
  const calculate=page.getByRole('button',{name:'Calculate draft'});
  await calculate.scrollIntoViewIfNeeded();
  const bounds=await calculate.boundingBox();
  const invoice=await geometry();
  expect(invoice.mainBottom).toBeLessThanOrEqual(invoice.dockTop+1);
  expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(invoice.dockTop+1);
  await calculate.click();
  await expect(page.getByTestId('quote-total')).toHaveText('PHP 0.00');
 });
}

test('skip link is hidden after pointer navigation and usable by keyboard',async({page})=>{
 await page.setViewportSize({width:320,height:844});
 await page.goto('/');
 const skip=page.getByRole('link',{name:'Skip to content'});
 await page.getByRole('button',{name:'New draft'}).click();
 await expect(page.locator('main')).toBeFocused();
 const state=await skip.evaluate(el=>({focus:document.activeElement===el,rect:el.getBoundingClientRect().toJSON(),clip:getComputedStyle(el).clipPath,position:getComputedStyle(el).position}));
 console.log('pointer skip state',JSON.stringify(state));
 expect(state.focus).toBe(false);
 expect(state.clip).not.toBe('none');
 await page.goto('/');
 await expect(page.getByRole('button',{name:'New draft'})).toBeVisible();
 await page.keyboard.press('Tab');
 await expect(skip).toBeFocused();
 expect(await skip.evaluate(el=>getComputedStyle(el).clipPath)).toBe('none');
 await page.keyboard.press('Enter');
 await expect(page.locator('main')).toBeFocused();
 await expect(skip).not.toBeFocused();
 expect(await skip.evaluate(el=>getComputedStyle(el).clipPath)).not.toBe('none');
});


test('compact portrait has readable controls and an unobscured initial calculate action',async({page})=>{
 await page.setViewportSize({width:320,height:844});
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/');
 await page.getByRole('button',{name:'New draft'}).click();
 const action=page.getByRole('button',{name:'Calculate draft'});
 await expect(action).toBeVisible();
 const layout=await action.evaluate(el=>({button:el.getBoundingClientRect().toJSON(),main:document.querySelector('main')!.getBoundingClientRect().toJSON(),dock:document.querySelector('.bottom')!.getBoundingClientRect().toJSON(),transition:getComputedStyle(el).transitionDuration}));
 console.log('compact action geometry',JSON.stringify(layout));
 expect(layout.button.bottom).toBeLessThanOrEqual(layout.dock.top+1);
 expect(layout.button.height).toBeGreaterThanOrEqual(44);
 expect(layout.transition).toBe('0s');
 const targets=await page.getByRole('navigation',{name:'Primary'}).getByRole('button').evaluateAll(els=>els.map(el=>({w:el.getBoundingClientRect().width,h:el.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el).fontSize)})));
 expect(targets.every(t=>t.w>=44&&t.h>=44&&t.font>=12)).toBe(true);
});

test('short landscape allows all fields and navigation to be reached',async({page})=>{
 await page.setViewportSize({width:667,height:375});
 await page.goto('/');
 await page.getByRole('button',{name:'New draft'}).click();
 await page.getByLabel('Quantity 1').fill('2');
 await page.getByLabel('Unit price 1').fill('0.25');
 await page.getByRole('button',{name:'Calculate draft'}).click();
 await expect(page.getByTestId('quote-total')).toHaveText('PHP 0.50');
 await page.getByRole('button',{name:'Home',exact:true}).click();
 await expect(page.getByRole('button',{name:'New draft'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});
