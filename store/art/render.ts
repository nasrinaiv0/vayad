import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium, type Browser} from '@playwright/test';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const inline = (path: string, type: string) => `data:${type};base64,${readFileSync(ROOT + path).toString('base64')}`;
export const picture = (path: string) => inline(path, path.endsWith('.webp') ? 'image/webp' : path.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
const font = (set: string, range: string) => `@font-face{font-family:Nunito;font-weight:200 1000;src:url(${inline(`node_modules/@fontsource-variable/nunito/files/nunito-${set}-wght-normal.woff2`, 'font/woff2')}) format('woff2');unicode-range:${range}}`;
/** The peso sign is in the "latin-ext" file. */
const FONTS = font('latin', 'U+0000-00FF,U+2000-206F') + font('latin-ext', 'U+0100-02BA,U+20A0-20C0');

export const open = (): Promise<Browser> => {
  const path = process.env.PW_CHROMIUM_PATH;
  return chromium.launch(path ? {executablePath: path} : {});
};

/** Draws one page at its exact size, without a transparent layer. */
export async function draw(browser: Browser, name: string, width: number, height: number, background: string, body: string): Promise<void> {
  const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1});
  try {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${FONTS}
      *{box-sizing:border-box;margin:0}html,body{width:${width}px;height:${height}px;overflow:hidden;background:${background}}
      body{font-family:Nunito;color:#0a0a0a;position:relative;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
      svg.art{position:absolute;inset:0;width:100%;height:100%;overflow:hidden}</style>${body}`);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, image => image.decode()));
    });
    await page.screenshot({path: name});
  } finally {
    await page.close();
  }
}
