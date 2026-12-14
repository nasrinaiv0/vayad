import {test,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('catalog access policy, orientations and PDF download',async({page})=>{
  await page.goto('/');
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Templates'}).click();
  await expect(page.getByRole('article',{name:'Fictional invoice preview'})).toBeVisible();
  await expect(page.locator('.template-tile')).toHaveCount(30);
  await page.getByRole('combobox',{name:'Template type'}).selectOption('free');
  await expect(page.locator('.template-tile')).toHaveCount(10);
  await page.getByLabel('Page layout').selectOption('landscape');
  await expect(page.locator('.invoice-paper.landscape')).toBeVisible();
  const sampleLink=page.getByRole('link',{name:'Download sample PDF'});
  await expect(sampleLink).toHaveAttribute('download','vayad-draft.pdf');
  await sampleLink.scrollIntoViewIfNeeded();
  await expect.poll(()=>sampleLink.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);})).toBe(true);
  const [download]=await Promise.all([page.waitForEvent('download'),sampleLink.click()]);
  expect(download.suggestedFilename()).toBe('vayad-draft.pdf');
  expect(await download.failure()).toBeNull();
  await page.getByRole('combobox',{name:'Template type'}).selectOption('premium');
  await expect(page.locator('.template-tile')).toHaveCount(20);
  await page.getByRole('button',{name:/^Preview Black and gold luxury VAY-006 · Premium$/}).click();
  await expect(page.locator('.invoice-paper.luxury')).toBeVisible();
  await expect(page.getByText('Premium design · Preview only')).toBeVisible();
  await expect(page.getByRole('button',{name:'Premium locked'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Download sample PDF'})).toHaveCount(0);
  expect((await page.request.get('/api/v1/templates/VAY-008/preview')).status()).toBe(404);
  expect((await page.request.post('/api/v1/templates/VAY-006/apply',{data:{},headers:{'X-Premium':'true'}})).status()).toBe(401);
});

for(const width of [320,390,834,1440]){
  for(const theme of ['light','dark'] as const){
    test('catalog '+width+' '+theme,async({page},info)=>{
      await page.setViewportSize({width,height:width===834?1194:width===1440?1024:844});
      await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
      await page.goto('/');
      await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Templates'}).click();
      await expect(page.getByRole('article',{name:'Fictional invoice preview'})).toBeVisible();
      await page.getByRole('combobox',{name:'Template type'}).selectOption('free');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
      await page.screenshot({path:info.outputPath('catalog-free.png')});
      await page.getByRole('combobox',{name:'Template type'}).selectOption('premium');
      await page.getByRole('button',{name:/^Preview Black and gold luxury VAY-006 · Premium$/}).click();
      await page.getByLabel('Page layout').selectOption('landscape');
      await expect(page.locator('.invoice-paper.luxury.landscape')).toBeVisible();
      await page.getByRole('heading',{name:'Templates',exact:true}).scrollIntoViewIfNeeded();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
      expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
      await page.screenshot({path:info.outputPath('catalog-premium.png')});
    });
  }
}

test('search, tier filters and preview navigation stay in sync',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Templates'}).click();
  await expect(page.locator('.template-tile')).toHaveCount(30);
  const search=page.getByRole('searchbox',{name:'Search templates'});
  await search.fill('vay-006',{timeout:2500});
  const tile=page.getByRole('button',{name:/^Preview Black and gold luxury VAY-006 · Premium$/});
  await expect(page.locator('.template-tile')).toHaveCount(1);
  await expect(tile).toHaveAttribute('aria-pressed','true');
  // The borderless selected tile must still show a keyboard focus indicator.
  await page.keyboard.press('Tab');
  await tile.focus();
  await expect(tile).toBeFocused();
  await expect.poll(()=>tile.evaluate(el=>el.matches(':focus-visible'))).toBe(true);
  await expect(tile).toHaveCSS('outline-style','solid');
  await expect(tile).toHaveCSS('outline-width','3px');
  await tile.click();
  await expect(page.getByRole('heading',{name:'Black and gold luxury',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Back to templates'}).click();
  await expect(tile).toBeFocused();
  await page.getByRole('combobox',{name:'Template type'}).selectOption('free');
  await expect(page.getByText('No matching templates')).toBeVisible();
  await expect(page.getByRole('article',{name:'Fictional invoice preview'})).toHaveCount(0);
  await page.getByRole('button',{name:'Clear search'}).click();
  await expect(page.locator('.template-tile')).toHaveCount(10);
  await expect(page.locator('.template-tile[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.getByRole('link',{name:'Download sample PDF'})).toBeVisible();
});

test('public catalog flags cannot bypass sign-in or grant access to premium designs',async({page})=>{
  await page.route('**/api/v1/templates',async route=>{
    const response=await route.fetch();
    const catalog=await response.json();
    for(const entry of catalog.templates)entry.can_apply=true;
    await route.fulfill({response,json:catalog});
  });
  await page.goto('/');
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Templates'}).click();
  await expect(page.getByRole('article',{name:'Fictional invoice preview'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Sign in to use for invoice'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Use for invoice',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Download sample PDF'})).toBeVisible();
  await page.getByRole('combobox',{name:'Template type'}).selectOption('premium');
  await expect(page.getByText('Premium design · Preview only')).toBeVisible();
  await expect(page.getByRole('button',{name:'Premium locked'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Download sample PDF'})).toHaveCount(0);
});
