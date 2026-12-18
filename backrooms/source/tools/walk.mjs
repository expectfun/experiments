// Walk-through check: start at a pose, hold W, report where you end up and screenshot.
//   bun tools/walk.mjs outDir name=x,y,z,yaw:seconds ...
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';

const [outDir, ...runs] = process.argv.slice(2);
const exe = resolve(homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('[error]', e.message));
for (const r of runs) {
  const [name, spec] = r.split('=');
  const [pose, secs] = spec.split(':');
  await page.goto(`file://${resolve('index.html')}?shot=${pose},0`);
  await page.waitForFunction(() => window.__ready);
  const res = await page.evaluate((s) => window.__walk(s, ['KeyW']), Number(secs));
  console.log(name, JSON.stringify(res));
  await page.screenshot({ path: join(outDir, `${name}.png`) });
}
await browser.close();
