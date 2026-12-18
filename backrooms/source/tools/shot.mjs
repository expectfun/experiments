// Render still frames headlessly:
//   bun tools/shot.mjs outDir name=x,y,z,yaw,pitch[@t] ... [--size=1280x720]
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const size = args.find((a) => a.startsWith('--size='))?.slice(7) ?? '1280x720';
const extra = args.find((a) => a.startsWith('--q='))?.slice(4) ?? '';
const [outDir, ...shots] = args.filter((a) => !a.startsWith('--'));
const [width, height] = size.split('x').map(Number);
const exe = resolve(homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');

const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[error]', e.message));
for (const s of shots) {
  const [name, spec] = s.split('=');
  const [pose, t = '3'] = spec.split('@');
  await page.goto(`file://${resolve('index.html')}?shot=${pose}&t=${t}${extra ? `&${extra}` : ""}`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const out = join(outDir, `${name}.png`);
  await page.screenshot({ path: out });
  console.log('wrote', out);
}
await browser.close();
