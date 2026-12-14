import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';

/* WCAG 2.2 AA axe pass over nine primary screens and two dialogs at the 390 px reference, both themes.
   The full 13-screen x 6-viewport sweep is recorded in docs/vayad/claude-completion-record.md. */
const SCREENS: ReadonlyArray<[string, string, ((page: import('@playwright/test').Page) => Promise<void>)?]> = [
  ['home', '#home'], ['invoices', '#invoices'], ['invoice detail', '#invoices/i44'], ['editor', '#invoices/new'],
  ['templates', '#templates'], ['clients', '#clients'], ['client detail', '#clients/atlas'], ['settings', '#settings'], ['help', '#help'],
  ['account switcher', '#home', async page => { await page.getByRole('button', {name: /Switch account/}).click(); }],
  ['share panel', '#invoices/i44', async page => { await page.getByRole('button', {name: 'Share invoice'}).click(); }],
];

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});
    for (const [name, hash, act] of SCREENS) {
      test(`${name} has no WCAG 2.2 AA violations`, async ({page}) => {
        await page.addInitScript(value => localStorage.setItem('vayad.appearance', value), theme);
        await page.goto('/' + hash);
        await page.waitForLoadState('networkidle');
        if (act) await act(page);
        await page.waitForTimeout(300);
        const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        expect(result.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
      });
    }
  });
}
