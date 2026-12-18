// Checks the debug shortcut: look up at the south-east corner lamp, press E, the ending starts.
import { chromium } from 'playwright-core';
import { homedir } from 'os';
import { resolve, join } from 'path';

const outDir = process.argv[2];
const exe = resolve(homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`file://${resolve('index.html')}?shot=0,1.6,9,0,0`);
await page.waitForFunction(() => window.__game);
const pose = (...a) => page.evaluate((a) => window.__pose(...a), a);
const walk = (s, keys = []) => page.evaluate(([s, k]) => window.__walk(s, k), [s, keys]);
const ended = () => page.evaluate(() => window.__game.state.ended);

await pose(15.2, 1.6, 15.2, 0, 0.3);
await walk(0.1);
await page.keyboard.press('KeyE');
await walk(0.1);
console.log('looking ahead, E -> ended:', await ended());
await pose(15.2, 1.6, 15.2, 0, 1.2);
await walk(0.1);
await page.screenshot({ path: join(outDir, 'skip-0-lamp.png') });
await page.keyboard.press('KeyE');
await walk(0.1);
console.log('looking up at the lamp, E -> ended:', await ended(),
  '· notes:', JSON.stringify(await page.evaluate(() => [...window.__game.state.collected].sort())));
await walk(26);
await page.screenshot({ path: join(outDir, 'skip-1-end.png') });
await browser.close();
