import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {expect, test, type Page, type TestInfo} from '@playwright/test';
import site from '../../../vercel.json' with {type: 'json'};
import {drawn, graphicsChip} from './helpers';
import {prepare} from './sessionFixture';

/* Development runs without the site's security policy, so whatever the policy refuses only shows up live. This opens
   the production build under the real one: the paper plane keeps its colours and the glass is drawn. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const TYPES: Record<string, string> = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png'};

async function serveBuild(page: Page, info: TestInfo) {
  const policy = site.headers.flatMap(rule => rule.headers).find(header => header.key === 'Content-Security-Policy')?.value ?? '';
  expect(policy).toContain("script-src 'self'; script-src-attr 'none'; style-src 'self'");
  const build = info.outputPath('build');
  execFileSync('npx', ['--no-install', 'vite', 'build', '--logLevel', 'error', '--outDir', build], {stdio: 'pipe', env: {...process.env,
    VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40), VITE_SUPABASE_URL: 'https://vayad-fixture.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_fixture'}});

  // Only the sign-in host differs from the live site: tests use a made-up one.
  const headers = {'Content-Security-Policy': policy.replace(/https:\/\/\w+\.supabase\.co/, 'https://vayad-fixture.supabase.co')};
  const served: string[] = [];
  await page.context().route(url => url.port === '4174' && !url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname;
    const rewrite = site.rewrites.find(rule => rule.source === path);
    const file = join(build, path === '/' ? 'index.html' : rewrite?.destination ?? path);
    if (!existsSync(file)) return route.fulfill({status: 404, headers});
    served.push(path);
    return route.fulfill({body: readFileSync(file), headers: {...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream'}});
  });
  const refused: string[] = [];
  page.on('console', message => { if (/Content Security Policy/i.test(message.text())) refused.push(message.text()); });
  page.on('pageerror', error => refused.push(error.message));

  return {refused, served};
}

test('the built owner URLs start only the owner console under the site security policy', async ({page}, info) => {
  test.slow();
  const {refused} = await serveBuild(page, info);
  for (const route of ['/owner', '/owner/']) {
    await page.goto(route);
    await expect(page.locator('meta[name="vayad-revision"]')).toHaveAttribute('content', 'a'.repeat(40));
    await expect(page.getByRole('button', {name: 'Email me a code'})).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Overview'})).toHaveCount(0);
    expect(await page.evaluate(() => 'vayadBack' in window)).toBe(false);
    expect(refused).toEqual([]);
  }
});

test('the production build draws the paper plane and the glass under the site security policy', async ({page}, info) => {
  test.slow();
  const {refused, served} = await serveBuild(page, info);
  await graphicsChip(page);
  await prepare(page, true);
  await page.getByLabel('Email address').fill('person1@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const colours = () => page.locator('.flight-paper path').evaluateAll(paths => paths.map(path => getComputedStyle(path).fill));
  await expect.poll(colours).toContain('rgb(229, 200, 59)');
  await page.getByLabel('Sign-in code').fill('123456');
  await page.getByText('Skip for now').click();
  for (const part of ['.dock-lens', '.composer']) await drawn(page, part);
  await expect(page.locator('[data-lg-fallback]')).toHaveCount(0);
  expect(served.filter(path => /^\/assets\/liquid-glass-\w+\.js$/.test(path))).toHaveLength(1);
  expect(refused).toEqual([]);
});
