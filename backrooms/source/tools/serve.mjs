// Static server for trying the game on a headset: bun run serve
// WebXR only runs on https or localhost; see the README note printed below.
import { networkInterfaces } from 'node:os';
import { resolve, join, normalize } from 'node:path';

const root = resolve(import.meta.dir, '..');
const port = Number(process.env.PORT ?? 8080);

Bun.serve({
  port,
  hostname: '0.0.0.0',
  fetch(req) {
    let path = decodeURIComponent(new URL(req.url).pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root) || file.includes('node_modules')) return new Response('not found', { status: 404 });
    return new Response(Bun.file(file));
  },
  error: () => new Response('not found', { status: 404 }),
});

const ips = Object.values(networkInterfaces()).flat().filter((i) => i?.family === 'IPv4' && !i.internal).map((i) => i.address);
console.log(`serving ${root}
  on this Mac:      http://localhost:${port}
  on the network:   ${ips.map((ip) => `http://${ip}:${port}`).join('  ')}

Quest over USB (WebXR works, it counts as localhost):
  adb reverse tcp:${port} tcp:${port}   then open http://localhost:${port} in the Quest browser`);
