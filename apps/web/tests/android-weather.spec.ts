import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174', viewport:{width:360,height:800}, hasTouch:true});

type Event = 'start'|'refresh'|'cancel'|'web location'|'web forecast';
async function androidWeather(page:Page, mode:'ready'|'denied'|'missing'|'pending'|'bad'='ready') {
  const events:Event[]=[];
  await page.exposeFunction('weatherEvent',(event:Event)=>events.push(event));
  await page.route('https://api.met.no/**',route=>{ events.push('web forecast'); return route.abort(); });
  await page.addInitScript(mode=>{
    const record=(window as unknown as {weatherEvent:(event:Event)=>Promise<void>}).weatherEvent;
    Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_:unknown,deny:(error:{code:number})=>void)=>{
      void record('web location'); deny({code:1});
    }}});
    let value:string|null=null;
    const VayadSecureSession={read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;}};
    const VayadWeather=mode==='missing'?undefined:{
      forecast:async({initial}:{initial:boolean})=>{
        await record(initial?'start':'refresh');
        if(mode==='denied') return {state:'denied'};
        const forecasts=[{time:new Date().toISOString(),symbol:mode==='bad'?'notrain':'rain'}];
        const result={state:'ready',forecasts,refreshAfter:10800000};
        if(mode==='pending') return new Promise(resolve=>Object.assign(window,{finishWeather:()=>resolve(result)}));
        return result;
      },
      cancel:async()=>{await record('cancel');}
    };
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android', Plugins:{VayadSecureSession,VayadWeather}}});
  },mode);
  const {login}=await prepare(page,false);
  await login();
  await skipSetupToHome(page);
  await page.goto('/#settings/theme');
  const toggle=page.getByRole('switch',{name:'Local weather'});
  await expect(toggle).not.toBeChecked();
  expect(events).toEqual([]);
  return {toggle,events,scene:page.locator('.weather-scene')};
}

test('Android discloses the provider before opt-in and respects motion, reset and a flat dock',async({page})=>{
  const {toggle,events,scene}=await androidWeather(page);
  await expect(toggle).toHaveAccessibleDescription(/approximate location.*IP.*MET Norway/);
  await expect(page.locator('#weather-info')).toContainText('0.1°');
  await expect(page.getByRole('link',{name:'Weather terms'})).toHaveAttribute('href','https://api.met.no/doc/TermsOfService');
  await toggle.tap();
  await expect(scene).toHaveAttribute('data-sky','rain');
  await expect(scene).toHaveAttribute('aria-hidden','true');
  const animation=()=>scene.evaluate(el=>getComputedStyle(el,'::after').animationName);
  await expect.poll(animation).toBe('rainfall');
  await page.screenshot({path:test.info().outputPath('permission.png')});
  const audit=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
  expect(audit.violations.map(v=>[v.id,v.nodes[0]?.target])).toEqual([]);
  await page.getByRole('radio',{name:'Dark'}).tap();
  await page.goto('/#home');
  await expect(page.locator('.dock button')).toHaveCount(5);
  await expect(page.locator('.dock-pill')).toHaveCSS('box-shadow','none');
  await page.screenshot({path:test.info().outputPath('rain-dark.png')});
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect.poll(animation).toBe('none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/#settings/theme');
  await page.getByRole('switch',{name:'Reduce motion'}).tap();
  await expect.poll(animation).toBe('none');
  await page.getByRole('button',{name:'Reset appearance'}).tap();
  await expect(toggle).not.toBeChecked();
  await expect(scene).toHaveCount(0);
  await expect.poll(()=>events).toEqual(['start','cancel']);
});

for(const mode of ['denied','missing','bad'] as const) {
  test('Android '+mode+' weather returns to the default without browser location or retry',async({page})=>{
    const {toggle,events,scene}=await androidWeather(page,mode);
    await toggle.tap();
    await expect(page.getByRole('status').filter({hasText:mode==='denied'?/Location access is off/:/Weather unavailable/})).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(scene).toHaveCount(0);
    await page.getByRole('radio',{name:'Dark'}).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    if(mode==='denied') {
      await page.setViewportSize({width:320,height:640});
      await page.screenshot({path:test.info().outputPath('denied.png')});
    }
    expect(events.filter(e=>e!=='cancel')).toEqual(mode==='missing'?[]:['start']);
  });
}

test('Android logout cancels a pending location and ignores its eventual result',async({page})=>{
  const {toggle,events,scene}=await androidWeather(page,'pending');
  await toggle.tap();
  await expect.poll(()=>events).toEqual(['start']);
  await page.goto('/#home');
  await page.locator('.profile').tap();
  await page.getByRole('dialog',{name:'Your account'}).getByRole('button',{name:'Log out'}).tap();
  await expect(page.getByLabel('Email address')).toBeEditable();
  await expect.poll(()=>events).toEqual(['start','cancel']);
  await page.evaluate(()=>(window as unknown as {finishWeather:()=>void}).finishWeather());
  await expect(scene).toHaveCount(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/weather|locationforecast/);
});

test('revocation while in the app stops weather and consumes no further location',async({page})=>{
  const {toggle,events,scene}=await androidWeather(page);
  await toggle.tap();
  await expect(scene).toHaveAttribute('data-sky','rain');
  await page.evaluate(()=>window.dispatchEvent(new Event('vayadWeatherRevoked')));
  await expect(toggle).not.toBeChecked();
  await expect(scene).toHaveCount(0);
  await expect.poll(()=>events).toEqual(['start','cancel']);
});

test('weather stays local and usable as an Android phone unfolds and folds back',async({page})=>{
  const {toggle,events,scene}=await androidWeather(page);
  await toggle.tap();
  await expect(scene).toHaveAttribute('data-sky','rain');
  for(const [width,height] of [[768,896],[896,768],[344,882]] as const) {
    await page.setViewportSize({width,height});
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeInViewport();
    expect(await page.locator('.weather-setting').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    if(width===768) await page.screenshot({path:test.info().outputPath('foldable-weather.png'),animations:'disabled'});
  }
  expect(events).toEqual(['start']);
  await toggle.tap();
  await expect.poll(()=>events).toEqual(['start','cancel']);
});
