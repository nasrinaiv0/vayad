import {test, expect} from '@playwright/test';

test('workspace renders the original icon and reduced-motion Aries artwork',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  for (const name of ['Vayad app icon','Aries, a cream plush ram with golden horns and yellow scarf']) {
    const image=page.getByRole('img',{name,exact:true});
    await expect(image).toBeVisible({timeout:2000});
    expect(await image.evaluate(el=>el instanceof HTMLImageElement && el.complete && el.naturalWidth>0)).toBe(true);
  }
});
