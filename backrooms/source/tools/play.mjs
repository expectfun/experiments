// Scripted playthrough: collects every note the way a player would and saves screenshots.
//   bun tools/play.mjs outDir
import { chromium } from 'playwright-core';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';

const outDir = process.argv[2];
const exe = resolve(homedir(), 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[error]', e.message));
await page.goto(`file://${resolve('index.html')}?shot=0,1.6,9,0,0`);
await page.waitForFunction(() => window.__ready);

const pose = (...a) => page.evaluate((a) => window.__pose(...a), a);
const walk = (s, keys = ['KeyW']) => page.evaluate(([s, k]) => window.__walk(s, k), [s, keys]);
const notes = () => page.evaluate(() => [...window.__game.state.collected].sort());
const shot = (n) => page.screenshot({ path: join(outDir, `p-${n}.png`) });
const step = async (label, fn) => {
  const r = await fn();
  console.log(label.padEnd(34), JSON.stringify({ notes: await notes(), zone: r?.zone, sub: r?.sub }));
};

await step('1 walk onto the floor note', async () => { await pose(1.2, 1.6, 8.5, 0); return walk(2.2); });
await shot('1-note');
await step('2 UV at the wall', async () => {
  await page.evaluate(() => { window.__game.state.uv = true; });
  await pose(-6.5, 1.6, 2, Math.PI / 2, 0.02);
  return walk(1.2, []);
});
await shot('2-uvwall');
await step('   UV footprints near spawn', async () => { await pose(1, 1.6, 8.5, 0.5, -0.55); return walk(0.1, []); });
await shot('2b-footprints');
await step('3 look into the closet', async () => { await pose(-3, 1.6, 5.2, 0, -0.38); return walk(1.4, []); });
await shot('3-closet');
await step('   enter hall: note 3 absent', async () => { await pose(-3, 1.6, 3.6, 0, -0.3); return walk(1.2); });
await shot('3b-hall-no-note');
await step('   lobby: figure through frame', async () => { await pose(4, 1.6, 6.5, 0, 0.05); return walk(0.1, []); });
await shot('f-figure-lobby');
await step('4 pool ceiling under fountain', async () => { await pose(4, 1.6, 4.5, 0); await walk(1.2); return walk(5.6); });
await shot('4-pool');
await step('5 corridor x7 loops', async () => { await pose(6, 1.6, -17, 0); return walk(43); });
await shot('5-chair');
await step('   chair close-up', async () => { await pose(6, 1.6, -22.6, 0, -0.5); return walk(0.1, []); });
await shot('5b-chair');
// the stairs: three loops, starting at the tower door
await step('6 Penrose: arrive', async () => { await pose(300, 1.6, -22, 0); return walk(2); });
await page.evaluate(() => { window.__game.state.uv = false; });
for (let loop = 0; loop < 3; loop++) {
  const r = await page.evaluate(async () => {
    // walk the square: N side west, then W south, S east, E north, back to N
    const legs = [[Math.PI / 2, 7.5], [Math.PI, 15], [-Math.PI / 2, 15], [0, 15], [Math.PI / 2, 7.5]];
    const g = window.__game;
    let r;
    // align to the walkway centreline before walking
    const p0 = window.__walk(0.01, []);
    for (const [yaw, dist] of legs) {
      const s = window.__walk(0.01, []);
      window.__pose(s.pos[0], s.pos[1], s.pos[2], yaw);
      r = window.__walk(dist / 2.1, ['KeyW']);
    }
    return { ...r, words: g.state.wordsSeen.size };
  });
  console.log(`   loop ${loop + 1}`.padEnd(34), JSON.stringify({ notes: await notes(), words: r.words, pos: r.pos, sub: r.sub }));
}
await shot('6-stairs');
await step('   stairs corner view', async () => { await pose(-300 + 3.5, 6.6 + 2, -7.5, Math.PI / 2, -0.35); return walk(0.1, []); });
await shot('6b-word');
await step('   a painted landing', async () => { await pose(-292.5, 5.0, -3.5, 0, -0.6); return walk(0.05, []); });
await shot('6c-landing');
await step('end: return to the start', async () => {
  await pose(1.2, 1.6, 8, 0);
  const r = await walk(1);
  return r;
});
await shot('7-here');
const hint = await page.evaluate(() => document.getElementById('hint').textContent);
console.log('hint:', hint);
await page.keyboard.press('KeyE');
// the ending runs on game time; step through it and photograph it
const ended = () => page.evaluate(() => window.__game.state.ended);
let t = 0;
for (const [at, name] of [[4, '8a-lights'], [7.5, '8b-dark'], [10.2, '8c-figure'], [15, '8d-words'], [24, '8e-all']]) {
  await walk(at - t, ['KeyW']); // holding W: you should not move
  t = at;
  await shot(name);
  if (name === '8d-words') {
    await page.keyboard.press('KeyE');
    console.log('E pressed mid-ending, still ended:', await ended());
  }
}
const pos = await page.evaluate(() => window.__walk(0.01, []).pos);
console.log('position held during ending:', JSON.stringify(pos));
await page.keyboard.press('KeyE');
await walk(0.1, []);
console.log('after E at the end: ended =', await ended(), '· notes =', JSON.stringify(await notes()),
  '· playthrough =', await page.evaluate(() => window.__game.state.playthrough));
await shot('8f-restart');
await browser.close();
