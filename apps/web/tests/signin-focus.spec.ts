import {test,expect} from '@playwright/test';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844},colorScheme:'dark',reducedMotion:'reduce'});

for (const android of [false,true]) {
  test((android?'Android':'Web')+' sign-in uses one focus surface without yellow lines',async({page})=>{
    if (android) await page.addInitScript(()=>{
      const VayadSecureSession={read:async()=>({value:null}),write:async()=>{},clear:async()=>{}};
      Object.assign(window,{Capacitor:{getPlatform:()=>'android',Plugins:{VayadSecureSession}}});
    });
    await page.goto('/#signin');
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByRole('button',{name:/password|guest|tester/i})).toHaveCount(0);
    const input=page.getByLabel('Email address',{exact:true});
    const box=input.locator('..');
    await input.blur();
    const idle=await box.evaluate(el=>getComputedStyle(el).backgroundColor);
    await input.click();
    await page.keyboard.type('long.address.for.layout@example.test');
    await expect(input).toBeFocused();
    await expect(input).toHaveCSS('box-shadow','none');
    await expect(box).toHaveCSS('box-shadow','none');
    await expect(input).toHaveCSS('outline-style','none');
    await expect(box).not.toHaveCSS('background-color',idle);
  });
}
