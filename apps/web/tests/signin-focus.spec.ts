import {test,expect} from '@playwright/test';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844},colorScheme:'dark',reducedMotion:'reduce'});

for (const android of [false,true]) {
  test((android?'Android':'Web')+' sign-in uses one focus surface without yellow lines',async({page})=>{
    if (android) await page.addInitScript(()=>{
      const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
      Object.assign(window,{Capacitor:{getPlatform:()=>'android',Plugins:{VayadSecureSession}}});
    });
    await page.goto('/#signin');
    for (const label of ['Email address','Password']) {
      if (label==='Password') await page.getByRole('button',{name:'Use a password'}).click();
      const input=page.getByLabel(label,{exact:true});
      const box=input.locator('..');
      await input.blur();
      const idle=await box.evaluate(el=>getComputedStyle(el).backgroundColor);
      await input.click();
      await page.keyboard.type(label==='Password'?'sample':'long.address.for.layout@example.test');
      await expect(input).toBeFocused();
      await expect(input).toHaveCSS('box-shadow','none');
      await expect(box).toHaveCSS('box-shadow','none');
      await expect(input).toHaveCSS('outline-style','none');
      await expect(box).not.toHaveCSS('background-color',idle);
    }
  });
}
