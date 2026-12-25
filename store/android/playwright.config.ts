import {fileURLToPath} from 'node:url';
import {defineConfig} from '@playwright/test';
import base from '../../playwright.config';

/** npx playwright test --config store/android/playwright.config.ts */
const cwd = fileURLToPath(new URL('../..', import.meta.url));
export default defineConfig({
  ...base, testDir: '.', fullyParallel: true, outputDir: '../build/android/runs',
  webServer: [base.webServer ?? []].flat().map(server => ({...server, cwd})),
});
