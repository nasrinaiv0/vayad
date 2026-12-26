import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {noHorizontalOverflow} from './helpers';

// Consolidated Settings: merged pages keep their old links, every control has a real effect,
// and the new pages hold up at phone through desktop widths in both themes.
const PAGES = ['appearance', 'language-region', 'invoice-defaults', 'notifications', 'data', 'help-about', 'privacy'] as const;
const WIDTHS = [320, 375, 390, 430, 768, 1024, 1440] as const;
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('vayad.preferences') ?? '{}') as Record<string, unknown>);

test('the index groups related settings and drops duplicate or placeholder rows', async ({page}) => {
  await page.goto('/#settings');
  for (const name of ['Appearance', 'Language & region', 'Notifications', 'Invoice defaults', 'Data & storage', 'Support & about']) {
    await expect(page.locator('.settings-index .grouped-label', {hasText: name}).first()).toBeVisible();
  }
  for (const gone of ['Liquid Glass', 'Corner style', 'Home currency', 'Payment terms', 'Cloud sync', 'Face ID / Fingerprint', 'Push notifications']) {
    await expect(page.locator('.settings-index .grouped-label', {hasText: gone})).toHaveCount(0);
  }
  await expect(page.locator('.settings-index .grouped-label', {hasText: 'AI data sharing'})).toHaveCount(0);
});

test('search finds a merged setting by its old name', async ({page}) => {
  await page.goto('/#settings');
  await page.getByRole('searchbox', {name: 'Search settings'}).fill('squircle');
  await expect(page.locator('.settings-index .grouped-label', {hasText: 'Appearance'})).toBeVisible();
  await page.getByRole('searchbox', {name: 'Search settings'}).fill('zzzz');
  await expect(page.getByText('No settings match')).toBeVisible();
});

for (const [old, heading, block] of [
  ['theme', 'Appearance', 'Theme'], ['glass', 'Appearance', 'Liquid Glass'], ['layout', 'Appearance', 'Layout'],
  ['currency', 'Language & region', 'Home currency'], ['terms', 'Invoice defaults', 'Payment terms'], ['clear', 'Data & storage', 'Clear records'],
  ['report', 'Support & about', 'Report a problem'],
] as const) {
  test(`legacy link #settings/${old} opens ${heading} at “${block}”`, async ({page}) => {
    await page.goto('/#settings/' + old);
    await expect(page.getByRole('heading', {name: heading, level: 1})).toBeVisible();
    const target = page.getByRole('heading', {name: block, exact: true, level: 2});
    await expect(target).toBeVisible();
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
  });
}

test('appearance controls persist, apply app-wide and reset', async ({page}) => {
  await page.goto('/#settings/appearance');
  await page.getByRole('radio', {name: 'Dark', exact: true}).click();
  await page.getByRole('radio', {name: 'Compact'}).click();
  await page.getByRole('radio', {name: 'Large', exact: true}).click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-density', 'compact');
  await expect(root).toHaveAttribute('data-text-size', 'large');
  expect(await stored(page)).toMatchObject({density: 'compact', textSize: 'large'});
  await page.reload();
  await expect(root).toHaveAttribute('data-density', 'compact');
  await page.getByRole('button', {name: 'Reset appearance'}).click();
  await expect(root).toHaveAttribute('data-theme', 'system');
  await expect(root).toHaveAttribute('data-density', 'comfortable');
  await expect(page.getByRole('button', {name: 'Reset appearance'})).toBeDisabled();
});

test('date format changes every rendered date and survives reload', async ({page}) => {
  await page.goto('/#settings/language-region');
  const sample = page.locator('[aria-label="Format preview"] dd').nth(1);
  await page.getByRole('radio', {name: 'Y-M-D'}).click();
  await expect(sample).toHaveText('2026-12-31');
  await page.getByRole('radio', {name: 'D M Y'}).click();
  await expect(sample).toHaveText('31 Dec 2026');
  await page.getByRole('radio', {name: 'M D Y'}).click();
  await expect(sample).toHaveText('Dec 31, 2026');
  await page.reload();
  await expect(page.getByRole('radio', {name: 'M D Y'})).toHaveAttribute('aria-checked', 'true');
});

test('notification switches control the bell and Home, and unavailable channels are not switchable', async ({page}) => {
  await page.goto('/#settings/notifications');
  await expect(page.getByRole('listitem').filter({hasText: 'Push notifications'})).toContainText('Not available yet');
  await expect(page.getByRole('switch', {name: 'Push notifications'})).toHaveCount(0);
  const overdue = page.getByRole('switch', {name: 'Overdue'});
  await expect(overdue).toHaveAttribute('aria-checked', 'true');
  await overdue.click();
  expect((await stored(page)).overdueAlerts).toBe(false);
  await page.getByRole('switch', {name: 'In-app notifications'}).click();
  await expect(overdue).toBeDisabled();
  await page.getByRole('switch', {name: 'In-app notifications'}).click();
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await page.getByRole('button', {name: /^Back to (home|invoices|clients|templates|automation)/}).click();
  await expect(page.getByRole('heading', {name: 'Follow-ups'})).toBeVisible();
  await expect(page.getByText('Overdue invoices', {exact: true})).toHaveCount(0);
});

test('reset preferences restores defaults from Data & storage', async ({page}) => {
  await page.goto('/#settings/appearance');
  await page.getByRole('radio', {name: 'Compact'}).click();
  await page.goto('/#settings/data');
  await page.getByRole('button', {name: 'Reset preferences'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Reset', exact: true}).click();
  await expect(page.getByText('Preferences reset.')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'comfortable');
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`consolidated pages fit at ${width}px (${theme})`, async ({page}) => {
      await page.setViewportSize({width, height: 800});
      await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
      for (const id of PAGES) {
        await page.goto('/#settings/' + id);
        await expect(page.locator('#panel-title')).toBeVisible();
        await page.locator('.settings-scroll').evaluate(el => el.scrollTo(0, el.scrollHeight));
        await noHorizontalOverflow(page);
        const overflow = await page.locator('.settings-scroll').evaluate(el => el.scrollWidth - el.clientWidth);
        expect(overflow, id).toBeLessThanOrEqual(0);
      }
    });
  }
  test(`consolidated pages pass accessibility checks (${theme})`, async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
    for (const id of PAGES) {
      await page.goto('/#settings/' + id);
      await expect(page.locator('#panel-title')).toBeVisible();
      const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations, id).toEqual([]);
    }
  });
}

test('diagnostics never include arbitrary link data and work without clipboard access', async ({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
  await page.goto('/#settings/report?email=someone@example.test');
  await expect(page.getByRole('textbox',{name:'Diagnostics',exact:true})).not.toHaveValue(/someone|email|example.test/);
  await page.getByRole('button',{name:'Copy diagnostics'}).click();
  await expect(page.getByText('Select the text and copy it.')).toBeVisible();
});

test('search finds the old setting titles after grouping', async ({page})=>{
  await page.goto('/#settings');
  for(const [term, panel] of [['Home currency','Language & region'],['Cloud sync','Data & storage'],
    ['Default date range','Invoice defaults'],['Text size & font','Appearance']] as const){
    await page.getByRole('searchbox',{name:'Search settings'}).fill(term);
    await expect(page.getByRole('button',{name:new RegExp('^'+panel)})).toBeVisible();
  }
});

test('clear and export explain which sensitive device records they affect', async ({page})=>{
  await page.goto('/#settings/data');
  await expect(page.locator('[aria-labelledby=device-export-title]')).toContainText(/contacts.*bank/i);
  await page.getByRole('button',{name:'Clear data on this device'}).click();
  await expect(page.getByRole('dialog')).toContainText(/contacts/i);
});

test('keyboard users can change theme and reach a linked panel without losing focus', async ({page})=>{
  await page.goto('/#settings/appearance');
  const themes=page.getByRole('radiogroup',{name:'Theme'});
  await themes.getByRole('radio',{name:'System'}).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(themes.getByRole('radio',{name:'Dark'})).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await page.goto('/#settings/report');
  await expect(page.locator('#sec-title-report')).toBeFocused();
});
