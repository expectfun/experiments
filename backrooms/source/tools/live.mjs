// Smoke-test a deployed copy: bun tools/live.mjs https://.../backrooms/ out.png
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const [url, out] = process.argv.slice(2);
const exe = resolve(homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${url}?shot=0,1.6,9,0.15,0`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
console.log('secure context:', await page.evaluate(() => window.isSecureContext), '· navigator.xr:', await page.evaluate(() => !!navigator.xr));
await page.screenshot({ path: out });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
