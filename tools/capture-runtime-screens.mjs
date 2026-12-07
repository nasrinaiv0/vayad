// Captures the 13 runtime screens at each original reference's viewport and theme, using
// fictional demo data, for side-by-side review against docs/vayad/design-references.
//
// Start the demo API and the dev server first (the same commands as playwright.config.ts), then:
//   node tools/capture-runtime-screens.mjs [baseURL]
// Output: artifacts/compare/runtime/<device>/<theme>/<nn-screen>.png (git-ignored), plus
// artifacts/compare/runtime/capture.json with the exact commit, route and viewport.
import {execFileSync} from 'node:child_process';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4173';
const OUT = 'artifacts/compare/runtime';
const DEVICES = {
  mobile: {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true},
  tablet: {viewport: {width: 834, height: 1194}, isMobile: true, hasTouch: true},
  desktop: {viewport: {width: 1440, height: 1024}, isMobile: false, hasTouch: false},
};
const THEMES = ['light', 'dark'];

// The same fictional draft the editor reference shows.
const DRAFT = {
  currency: 'PHP', clientName: 'Horizon Studio', issueDate: '2026-12-06', termsDays: 30, notes: '',
  lines: [
    {id: 0, description: 'Consulting', quantity: '8', unit: 'hours', unit_price: '1500.00', discount_percent: '0', tax_percent: '0'},
    {id: 1, description: 'Project services', quantity: '1', unit: '', unit_price: '3000.00', discount_percent: '0', tax_percent: '0'},
  ],
};

/** [file stem, hash route, optional interaction that reaches the reference state] */
const SCREENS = [
  ['01-home', '#home'],
  ['02-invoices', '#invoices'],
  ['03-templates', '#templates'],
  ['04-clients', '#clients'],
  ['05-editor', '#invoices/new'],
  ['06-invoice', '#invoices/i48'],
  // Choosing a design jumps to its preview, as tapping a template does.
  ['07-template-preview', '#templates', page => page.getByRole('button', {name: /^Preview /}).first().click()],
  ['08-client-detail', '#clients/horizon'],
  ['09-settings', '#settings'],
  ['10-help', '#help'],
  ['11-account', '#home', page => page.getByRole('banner').getByRole('button', {name: /Switch account/}).click()],
  ['12-ai', '#home', async page => {
    const box = page.locator('#composer-input');
    await box.click();
    await box.fill('Create a consulting invoice for Horizon Studio. 3 hours × ₱1,500');
    await box.press('Enter');
  }],
  ['13-share', '#invoices/i48', page => page.getByRole('button', {name: 'Share invoice'}).click()],
];

const commit = execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {encoding: 'utf8'}).trim() !== '';
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? {executablePath: process.env.PW_CHROMIUM_PATH} : {});
const records = [];
try {
  for (const [device, options] of Object.entries(DEVICES)) {
    for (const theme of THEMES) {
      // Reduced motion makes captures deterministic; it changes no static styling.
      const context = await browser.newContext({...options, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'Asia/Manila'});
      await context.addInitScript(([themeValue, draft]) => {
        localStorage.setItem('vayad.appearance', themeValue);
        localStorage.setItem('vayad.draft.guest', JSON.stringify(draft));
      }, [theme, DRAFT]);
      for (const [stem, route, act] of SCREENS) {
        const page = await context.newPage();
        await page.goto(BASE + '/' + route, {waitUntil: 'networkidle'});
        await page.evaluate(() => document.fonts.ready);
        if (act) { await act(page); await page.waitForLoadState('networkidle'); }
        await page.waitForTimeout(400);
        const dir = `${OUT}/${device}/${theme}`;
        await mkdir(dir, {recursive: true});
        await page.screenshot({path: `${dir}/${stem}.png`});
        records.push({device, theme, screen: stem, route, viewport: options.viewport});
        await page.close();
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
await writeFile(`${OUT}/capture.json`, JSON.stringify({commit, dirty_worktree: dirty, base: BASE, captured_at: new Date().toISOString(), screens: records}, null, 2));
console.log(`Captured ${records.length} screens at ${commit.slice(0, 7)}${dirty ? ' (uncommitted changes)' : ''}`);
