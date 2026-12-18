import * as THREE from 'three';
import { KIND, makeCell, surface, water, sky, droplets, signTexture } from './materials.js';
import { Portal } from './portals.js';

// Cells are separate spaces placed far apart in world coordinates; portals stitch
// them together. Nothing here needs to be geometrically consistent, and much isn't.

export function buildWorld(scene) {
  const colliders = [];
  const zones = [];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  function box(x0, x1, y0, y1, z0, z1, mat, solid = true) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    const m = new THREE.Mesh(g, mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    scene.add(m);
    if (solid && y0 < 1.8 && y1 > 0.2) colliders.push({ x0, x1, z0, z1 });
    return m;
  }

  function decal(text, mat, x, y, z, rotY, size = 1.2) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat(text));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.renderOrder = 1;
    scene.add(m);
  }

  function doorTrim(x, z, w, h, facing, mat, y = 0) {
    const t = 0.08, d = 0.04;
    if (facing === 'z' || facing === '-z') {
      const zz = facing === 'z' ? [z, z + d] : [z - d, z];
      box(x - w / 2 - t, x - w / 2, y, y + h + t, zz[0], zz[1], mat, false);
      box(x + w / 2, x + w / 2 + t, y, y + h + t, zz[0], zz[1], mat, false);
      box(x - w / 2, x + w / 2, y + h, y + h + t, zz[0], zz[1], mat, false);
    } else {
      const xx = facing === 'x' ? [x, x + d] : [x - d, x];
      box(xx[0], xx[1], y, y + h + t, z - w / 2 - t, z - w / 2, mat, false);
      box(xx[0], xx[1], y, y + h + t, z + w / 2, z + w / 2 + t, mat, false);
      box(xx[0], xx[1], y + h, y + h + t, z - w / 2, z + w / 2, mat, false);
    }
  }

  // ───────────────────────── LEVEL 0 (the lobby) ─────────────────────────
  const lobby = makeCell({ ceil: 2.7, spacing: [2.4, 2.4], lightI: 2.4, ambient: 0.1 });
  const L = {
    wall: surface(lobby, KIND.WALL),
    carpet: surface(lobby, KIND.CARPET),
    ceil: surface(lobby, KIND.CEILING),
    wood: surface(lobby, KIND.WOOD),
  };
  const H = 2.7;
  zones.push({ name: 'LEVEL 0', x0: -17, x1: 17, z0: -17, z1: 17 });
  box(-16, 16, -0.1, 0, -16, 16, L.carpet, false);
  box(-16, 16, H, H + 0.1, -16, 16, L.ceil, false);
  // outer walls: west wall has a door at z = -12, north wall has the corridor at x = 6
  box(-16.2, -16, 0, H, -16, -12.45, L.wall);
  box(-16.2, -16, 0, H, -11.55, 16, L.wall);
  box(-16.2, -16, 2.0, H, -12.45, -11.55, L.wall);
  doorTrim(-16, -12, 0.9, 2.0, 'x', L.wood);
  box(16, 16.2, 0, H, -16, 16, L.wall);
  box(-16, 16, 0, H, 16, 16.2, L.wall);
  box(-16, 5.3, 0, H, -16.2, -16, L.wall);
  box(6.7, 16, 0, H, -16.2, -16, L.wall);
  box(5.3, 6.7, 2.2, H, -16.2, -16, L.wall);
  const walls = [
    [-12, -4, -8.1, -7.9], [-10.1, -9.9, -4, 8], [9.9, 10.1, -12, -2], [4, 12, 11.9, 12.1],
    [-6.1, -5.9, 10, 16], [12, 16, -4.1, -3.9], [-16, -13, 3.9, 4.1], [1, 6, -12.1, -11.9],
    [-1.3, -0.7, -6.3, -5.7], [12.7, 13.3, 5.7, 6.3], [-13.3, -12.7, 11.7, 12.3], [-4.3, -3.7, -12.3, -11.7],
    [2.7, 3.3, -6.3, -5.7], [-7.3, -6.7, -1.3, -0.7], [7.7, 8.3, 1.7, 2.3],
  ];
  for (const [x0, x1, z0, z1] of walls) box(x0, x1, 0, H, z0, z1, L.wall);

  // The closet: 1.6 m on the outside.
  const cx = -3, cz = 2;
  box(cx - 0.8, cx + 0.8, 0, H, cz - 0.8, cz - 0.7, L.wall);
  box(cx - 0.8, cx - 0.7, 0, H, cz - 0.7, cz + 0.8, L.wall);
  box(cx + 0.7, cx + 0.8, 0, H, cz - 0.7, cz + 0.8, L.wall);
  box(cx - 0.7, cx - 0.45, 0, H, cz + 0.7, cz + 0.8, L.wall);
  box(cx + 0.45, cx + 0.7, 0, H, cz + 0.7, cz + 0.8, L.wall);
  box(cx - 0.45, cx + 0.45, 2.0, H, cz + 0.7, cz + 0.8, L.wall);
  doorTrim(cx, cz + 0.8, 0.9, 2.0, 'z', L.wood);

  // Free-standing door frame in the middle of the room.
  const fx = 4, fz = 3;
  box(fx - 0.62, fx - 0.5, 0, 2.22, fz - 0.12, fz, L.wood);
  box(fx + 0.5, fx + 0.62, 0, 2.22, fz - 0.12, fz, L.wood);
  box(fx - 0.5, fx + 0.5, 2.1, 2.22, fz - 0.12, fz, L.wood, false);

  const exitMat = surface(lobby, KIND.SIGN, { map: signTexture('EXIT') });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.19), exitMat);
  sign.position.set(6, 2.42, -15.98);
  scene.add(sign);

  // ───────────────────────── The corridor (loops every 12 m) ─────────────────────────
  const corr = makeCell({
    ceil: 2.7, spacing: [24, 2.4], offset: [-6, 0], lightI: 2.0, ambient: 0.07,
    flicker: 0.22, dead: 0.12, stains: 0, periodZ: 12, periodZ0: -30, fogDensity: 0.05,
  });
  const C = { wall: surface(corr, KIND.WALL), carpet: surface(corr, KIND.CARPET), ceil: surface(corr, KIND.CEILING), flat: surface(corr, KIND.FLAT, { color: [0.6, 0.18, 0.08] }) };
  zones.push({ name: 'CORRIDOR', x0: 4.9, x1: 7.1, z0: -32, z1: -16.05 });
  box(5.2, 6.8, -0.1, 0, -31.4, -16.2, C.carpet, false);
  box(5.2, 6.8, H, H + 0.1, -31.4, -16.2, C.ceil, false);
  box(5.0, 5.2, 0, H, -31.4, -16.2, C.wall);
  box(6.8, 7.0, 0, H, -31.4, -16.2, C.wall);
  box(5.0, 7.0, 0, H, -31.6, -31.4, C.wall);
  const corridorChair = chair(6.45, -24.5, C.flat);

  // ───────────────────────── The hall (inside the closet) ─────────────────────────
  const hall = makeCell({
    ceil: 9, spacing: [4, 4], offset: [0, 0], panel: [1.2, 1.2], lightI: 16, ambient: 0.06,
    emissive: 6, fogColor: [0.16, 0.12, 0.04], fogDensity: 0.025, flicker: 0.04, dead: 0.1,
  });
  const HL = { wall: surface(hall, KIND.WALL), carpet: surface(hall, KIND.CARPET), ceil: surface(hall, KIND.CEILING), wood: surface(hall, KIND.WOOD) };
  const hx = 300, HH = 9;
  zones.push({ name: 'THE HALL', x0: hx - 25, x1: hx + 25, z0: -25, z1: 25 });
  box(hx - 24, hx + 24, -0.1, 0, -24, 24, HL.carpet, false);
  box(hx - 24, hx + 24, HH, HH + 0.1, -24, 24, HL.ceil, false);
  box(hx - 24.2, hx - 24, 0, HH, -24, 24, HL.wall);
  box(hx + 24, hx + 24.2, 0, HH, -24, 24, HL.wall);
  // north wall: door out to the stairs
  box(hx - 24, hx - 0.45, 0, HH, -24.2, -24, HL.wall);
  box(hx + 0.45, hx + 24, 0, HH, -24.2, -24, HL.wall);
  box(hx - 0.45, hx + 0.45, 2.0, HH, -24.2, -24, HL.wall);
  doorTrim(hx, -24, 0.9, 2.0, 'z', HL.wood);
  // south wall: door back to the closet
  box(hx - 24, hx - 0.45, 0, HH, 24, 24.2, HL.wall);
  box(hx + 0.45, hx + 24, 0, HH, 24, 24.2, HL.wall);
  box(hx - 0.45, hx + 0.45, 2.0, HH, 24, 24.2, HL.wall);
  doorTrim(hx, 24, 0.9, 2.0, '-z', HL.wood);
  for (let i = -3; i <= 2; i++) for (let j = -3; j <= 2; j++) {
    const px = hx + i * 8 + 4, pz = j * 8 + 4;
    box(px - 0.7, px + 0.7, 0, HH, pz - 0.7, pz + 0.7, HL.wall);
  }

  // ───────────────────────── The poolrooms, entered upside down ─────────────────────────
  // The room itself is an ordinary pool hall. The portal rolls you 180°, so you
  // arrive standing on its ceiling between the lights, with the pool overhead.
  const pool = makeCell({
    ceil: 3.6, spacing: [3, 3], offset: [0, 300], panel: [1.0, 1.0], lightI: 3.2, ambient: 0.35,
    lightColor: [0.92, 0.98, 1.0], fogColor: [0.62, 0.72, 0.74], fogDensity: 0.026, flicker: 0.0, dead: 0.03,
    emissive: 4, stains: 0, water: -0.15,
  });
  const P = { tile: surface(pool, KIND.TILE) };
  const PH = 3.6;
  zones.push({ name: 'POOLROOMS (CEILING)', x0: -16, x1: 16, z0: 284, z1: 316 });
  box(-15, 15, -0.1, 0, 302, 315, P.tile, false);
  box(-15, 15, -0.1, 0, 285, 292, P.tile, false);
  box(-15, -6, -0.1, 0, 292, 302, P.tile, false);
  box(6, 15, -0.1, 0, 292, 302, P.tile, false);
  box(-6, 6, -1.5, -1.4, 292, 302, P.tile, false);
  box(-6.1, -6, -1.4, 0, 292, 302, P.tile, false);
  box(6, 6.1, -1.4, 0, 292, 302, P.tile, false);
  box(-6, 6, -1.4, 0, 291.9, 292, P.tile, false);
  box(-6, 6, -1.4, 0, 302, 302.1, P.tile, false);
  // Fountain in the middle of the pool, straight ahead of the lobby frame. From the
  // ceiling (and through the frame) the jets pour down out of the pool and fall up.
  const WATER = -0.15, FC = new THREE.Vector3(0, 0, 297);
  box(-0.35, 0.35, -1.4, 0.45, FC.z - 0.35, FC.z + 0.35, P.tile, false);
  const drops = { origin: [], vel: [], life: [] };
  const rand = mulberry32(7);
  const emit = (o, v, life, size) => {
    drops.origin.push(o.x, o.y, o.z);
    drops.vel.push(v.x, v.y, v.z);
    drops.life.push(life, rand(), size);
  };
  const splash = (at, n, spread) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, r = rand() * spread;
      const o = V(at.x + Math.cos(a) * r, WATER, at.z + Math.sin(a) * r);
      emit(o, V((rand() - 0.5) * 1.6, 1 + rand() * 1.4, (rand() - 0.5) * 1.6), 0.25 + rand() * 0.35, 0.028);
    }
  };
  const ripples = [];
  // the umbrella: one tall jet that opens into a bell
  for (let i = 0; i < 4500; i++) {
    const a = rand() * Math.PI * 2, h = 0.3 + rand() * 0.3;
    emit(V(FC.x, 0.5, FC.z), V(Math.cos(a) * h, 7.3 + (rand() - 0.5) * 0.25, Math.sin(a) * h), 1.62, 0.065);
  }
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const at = V(FC.x + Math.cos(a) * 0.75, WATER, FC.z + Math.sin(a) * 0.75);
    splash(at, 200, 0.35);
    ripples.push(V(at.x, 0.5, at.z));
  }
  // a ring of arcing jets from the rim, all landing near the centre
  const JETS = 10, T = 1.3;
  for (let j = 0; j < JETS; j++) {
    const a = (j / JETS) * Math.PI * 2;
    const o = V(FC.x + Math.cos(a) * 5.4, 0.02, FC.z + Math.sin(a) * 4.4);
    const target = V(FC.x + Math.cos(a) * 1.6, WATER, FC.z + Math.sin(a) * 1.6);
    const v = target.clone().sub(o).divideScalar(T);
    v.y = (WATER - o.y + 4.9 * T * T) / T;
    for (let i = 0; i < 1400; i++) {
      emit(o, V(v.x + (rand() - 0.5) * 0.16, v.y + (rand() - 0.5) * 0.14, v.z + (rand() - 0.5) * 0.16), T + 0.05, 0.058);
    }
    splash(target, 260, 0.18);
    ripples.push(V(target.x, 1, target.z));
    box(o.x - 0.08, o.x + 0.08, -0.02, 0.06, o.z - 0.08, o.z + 0.08, P.tile, false); // nozzle
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(drops.origin, 3));
  dg.setAttribute('aOrigin', new THREE.Float32BufferAttribute(drops.origin, 3));
  dg.setAttribute('aVel', new THREE.Float32BufferAttribute(drops.vel, 3));
  dg.setAttribute('aLife', new THREE.Float32BufferAttribute(drops.life, 3));
  const fountain = new THREE.Points(dg, droplets(pool));
  fountain.frustumCulled = false;
  fountain.renderOrder = 2;
  scene.add(fountain);

  const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(12, 10), water(pool, ripples));
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(0, WATER, 297);
  scene.add(waterMesh);
  box(-15, 15, PH, PH + 0.1, 285, 315, P.tile, false);
  box(-15.2, -15, 0, PH, 285, 315, P.tile);
  box(15, 15.2, 0, PH, 285, 315, P.tile);
  box(-15, 15, 0, PH, 284.8, 285, P.tile);
  box(-15, 15, 0, PH, 315, 315.2, P.tile);
  for (const [x, z] of [[-9, 290], [9, 290], [-9, 304], [9, 304], [-3, 288], [3, 288]]) {
    box(x - 0.35, x + 0.35, 0, PH, z - 0.35, z + 0.35, P.tile);
  }
  // the matching frame hangs from the ceiling
  const bx = 0, bz = 310;
  box(bx - 0.62, bx - 0.5, PH - 2.22, PH, bz, bz + 0.12, P.tile);
  box(bx + 0.5, bx + 0.62, PH - 2.22, PH, bz, bz + 0.12, P.tile);
  box(bx - 0.5, bx + 0.5, PH - 2.22, PH - 2.1, bz, bz + 0.12, P.tile, false);

  // ───────────────────────── Loop of three ─────────────────────────
  // A corridor around a square block with only three corners. The missing fourth
  // corner is a seam that rotates you 90°: turn left three times, you are home.
  const rz = -300;
  const ring = makeCell({
    ceil: 2.7, spacing: [2, 2], offset: [-1, -1], panel: [0.9, 0.9], lightI: 1.6, ambient: 0.09,
    flicker: 0, dead: 0, stains: 0, fogDensity: 0.04,
  });
  const R = { wall: surface(ring, KIND.WALL), carpet: surface(ring, KIND.CARPET), ceil: surface(ring, KIND.CEILING), wood: surface(ring, KIND.WOOD) };
  zones.push({ name: 'LOOP OF THREE', x0: -6, x1: 6, z0: rz - 6, z1: rz + 6 });
  box(-5, 5, -0.1, 0, rz - 5, rz + 5, R.carpet, false);
  box(-5, 5, H, H + 0.1, rz - 5, rz + 5, R.ceil, false);
  box(-3, 3, 0, H, rz - 3, rz + 3, R.wall); // the block
  box(-5.2, 5.2, 0, H, rz - 5.2, rz - 5, R.wall); // north
  box(5, 5.2, 0, H, rz - 5, rz + 1.4, R.wall); // east
  box(-5.2, 1.4, 0, H, rz + 5, rz + 5.2, R.wall); // south
  box(1.2, 1.4, 0, H, rz + 3, rz + 5, R.wall); // south corridor, sealed behind the seam
  box(3, 5, 0, H, rz + 1.2, rz + 1.4, R.wall); // east corridor, sealed behind the seam
  box(-5.2, -5, 0, H, rz - 5, rz - 0.45, R.wall); // west, with the door
  box(-5.2, -5, 0, H, rz + 0.45, rz + 5, R.wall);
  box(-5.2, -5, 2.0, H, rz - 0.45, rz + 0.45, R.wall);
  doorTrim(-5, rz, 0.9, 2.0, 'x', R.wood);
  const paint = (t) => surface(ring, KIND.SIGN, {
    map: signTexture(t, '#5a1208', null, 256, 256, 'bold 220px Helvetica, Arial, sans-serif'), emit: 0, decal: true,
  });
  decal('1', paint, 4, 1.5, rz - 4.99, 0);
  decal('2', paint, -4.99, 1.5, rz - 4, Math.PI / 2);
  decal('3', paint, -4, 1.5, rz + 4.99, Math.PI);

  // ───────────────────────── Ascending (a walkable Penrose staircase) ─────────────────────────
  // Stairs wrap a tower that never ends, up or down. Every flight climbs; the
  // seam halfway along the south side quietly lowers the world by one storey.
  const px = -300, pz = 0, RISE = 8;
  const pen = makeCell({
    ceil: 1e4, floor: -1e4, lightI: 0, ambient: 0.5, sunI: 1.6, sunDir: [0.45, 0.8, 0.35],
    lightColor: [1, 0.93, 0.8], fogColor: [0.5, 0.42, 0.28], fogDensity: 0.022, stains: 0, sky: true,
  });
  const PN = { tower: surface(pen, KIND.WALL), stone: surface(pen, KIND.CONCRETE), wood: surface(pen, KIND.WOOD) };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(110, 48, 24), sky(pen));
  dome.position.set(px, 0, pz);
  dome.renderOrder = -1;
  scene.add(dome);
  zones.push({ name: 'ASCENDING', x0: px - 12, x1: px + 12, z0: pz - 12, z1: pz + 12 });
  // tower, with a recessed doorway on the north face (landing height 5)
  box(px - 6, px + 6, -150, 150, pz - 4.8, pz + 6, PN.tower);
  box(px - 6, px - 0.45, -150, 150, pz - 6, pz - 4.8, PN.tower);
  box(px + 0.45, px + 6, -150, 150, pz - 6, pz - 4.8, PN.tower);
  box(px - 0.45, px + 0.45, 7, 150, pz - 6, pz - 4.8, PN.tower);
  box(px - 0.45, px + 0.45, -150, 5, pz - 6, pz - 4.8, PN.tower, false); // below the threshold: not a wall
  doorTrim(px, pz - 6, 0.9, 2.0, '-z', PN.wood, 5);

  const flight = (s) => (s < -1 ? (s + 6) / 5 : s <= 1 ? 1 : 1 + (s - 1) / 5);
  // side k: S (travel +x), E (-z), N (-x), W (+z). s runs -6..6 along travel,
  // w runs 6..9 outward from the tower face.
  const sides = [
    (s, w) => [s, w],
    (s, w) => [w, -s],
    (s, w) => [-s, -w],
    (s, w) => [-w, s],
  ];
  const sideBase = (k, s) => 2 * k + (k === 0 && s < 0 ? RISE : 0);
  function slab(k, s0, s1, top) {
    const [ax, az] = sides[k](s0, 6), [bx2, bz2] = sides[k](s1, 9);
    box(px + Math.min(ax, bx2), px + Math.max(ax, bx2), top - 0.6, top, pz + Math.min(az, bz2), pz + Math.max(az, bz2), PN.stone, false);
    const [cx2, cz2] = sides[k](s0, 9), [dx, dz] = sides[k](s1, 9.15);
    box(px + Math.min(cx2, dx), px + Math.max(cx2, dx), top, top + 0.95, pz + Math.min(cz2, dz), pz + Math.max(cz2, dz), PN.stone, false);
  }
  const STEPS = 7;
  for (let k = 0; k < 4; k++) {
    for (const [a, b] of [[-6, -1], [1, 6]]) {
      for (let i = 0; i < STEPS; i++) {
        const s0 = a + (i * 5) / STEPS, s1 = s0 + 5 / STEPS;
        slab(k, s0, s1, sideBase(k, s0) + flight(a) + (i + 1) / STEPS);
      }
    }
    if (k === 0) {
      slab(0, -1, 0, RISE + 1);
      slab(0, 0, 1, 1);
    } else slab(k, -1, 1, sideBase(k, 0) + 1);
    // corner after side k, at height 2k + 2
    const [cxa, cza] = sides[k](6, 6), [cxb, czb] = sides[k](9, 9);
    const top = 2 * k + 2;
    box(px + Math.min(cxa, cxb), px + Math.max(cxa, cxb), top - 0.6, top, pz + Math.min(cza, czb), pz + Math.max(cza, czb), PN.stone, false);
    for (const [s0, s1, w0, w1] of [[6, 9.15, 9, 9.15], [9, 9.15, 6, 9]]) {
      const [ex, ez] = sides[k](s0, w0), [fx2, fz2] = sides[k](s1, w1);
      box(px + Math.min(ex, fx2), px + Math.max(ex, fx2), top, top + 0.95, pz + Math.min(ez, fz2), pz + Math.max(ez, fz2), PN.stone, false);
    }
  }
  // parapet colliders around the outside
  colliders.push(
    { x0: px - 9.15, x1: px + 9.15, z0: pz + 9, z1: pz + 9.15 },
    { x0: px - 9.15, x1: px + 9.15, z0: pz - 9.15, z1: pz - 9 },
    { x0: px + 9, x1: px + 9.15, z0: pz - 9.15, z1: pz + 9.15 },
    { x0: px - 9.15, x1: px - 9, z0: pz - 9.15, z1: pz + 9.15 },
  );

  function penroseGround(x, z) {
    const lx = x - px, lz = z - pz;
    if (Math.abs(lx) > 10 || Math.abs(lz) > 10) return null;
    if (lz >= 6 && lx >= 6) return 2;
    if (lz <= -6 && lx >= 6) return 4;
    if (lz <= -6 && lx <= -6) return 6;
    if (lz >= 6 && lx <= -6) return 8;
    if (lz >= 6) return flight(lx) + (lx < 0 ? RISE : 0);
    if (lx >= 6) return 2 + flight(-lz);
    if (lz <= -6) return 4 + flight(-lx);
    if (lx <= -6) return 6 + flight(lz);
    return null;
  }

  // ───────────────────────── Portals ─────────────────────────
  const lobbyFog = [0.2, 0.15, 0.05];
  const link = (a, b) => { a.linkTo(b); b.linkTo(a); };

  const closetOut = new Portal({ name: 'closet', position: V(cx, 1.0, cz + 0.8), yaw: 0, width: 0.9, height: 2.0, fallback: lobbyFog });
  const hallDoor = new Portal({ name: 'hall-door', position: V(hx, 1.0, 24), yaw: Math.PI, width: 0.9, height: 2.0, fallback: lobbyFog });
  link(closetOut, hallDoor);

  const corrEnd = new Portal({ name: 'corridor-end', position: V(6, 1.35, -30), yaw: 0, width: 1.7, height: 2.8, fallback: lobbyFog });
  const corrStart = new Portal({ name: 'corridor-start', position: V(6, 1.35, -18), yaw: Math.PI, width: 1.7, height: 2.8, render: false });
  corrEnd.linkTo(corrStart);

  const frameA = new Portal({ name: 'frame', position: V(fx, 1.05, fz), yaw: 0, width: 1.0, height: 2.1, fallback: [0.62, 0.72, 0.74] });
  const frameB = new Portal({ name: 'frame-pool', position: V(bx, PH - 1.05, bz), yaw: Math.PI, roll: Math.PI, width: 1.0, height: 2.1, fallback: lobbyFog });
  link(frameA, frameB);

  const lobbyWest = new Portal({ name: 'lobby-west', position: V(-16, 1.0, -12), yaw: Math.PI / 2, width: 0.9, height: 2.0, fallback: lobbyFog });
  const ringDoor = new Portal({ name: 'ring-door', position: V(-5, 1.0, rz), yaw: Math.PI / 2, width: 0.9, height: 2.0, fallback: lobbyFog });
  link(lobbyWest, ringDoor);

  const seamSouth = new Portal({ name: 'ring-seam', position: V(0, 1.35, rz + 4), yaw: -Math.PI / 2, width: 2.1, height: 2.8, fallback: lobbyFog });
  const seamEast = new Portal({ name: 'ring-seam-east', position: V(4, 1.35, rz), yaw: Math.PI, width: 2.1, height: 2.8, fallback: lobbyFog });
  link(seamSouth, seamEast);

  const hallNorth = new Portal({ name: 'hall-north', position: V(hx, 1.0, -24), yaw: 0, width: 0.9, height: 2.0, fallback: lobbyFog });
  const towerDoor = new Portal({ name: 'tower-door', position: V(px, 6.0, pz - 6), yaw: Math.PI, width: 0.9, height: 2.0, fallback: [0.5, 0.42, 0.28] });
  link(hallNorth, towerDoor);

  // the Penrose seam: a huge plane from the tower face out into the void
  const seamW = 120, seamH = 400;
  const penHigh = new Portal({ name: 'penrose-up', position: V(px, RISE, pz + 6 + seamW / 2), yaw: -Math.PI / 2, width: seamW, height: seamH, fallback: [0.5, 0.42, 0.28] });
  const penLow = new Portal({ name: 'penrose-down', position: V(px, 0, pz + 6 + seamW / 2), yaw: Math.PI / 2, width: seamW, height: seamH, fallback: [0.5, 0.42, 0.28] });
  link(penHigh, penLow);

  const portals = [closetOut, hallDoor, corrEnd, corrStart, frameA, frameB, lobbyWest, ringDoor, seamSouth, seamEast, hallNorth, towerDoor, penHigh, penLow];

  function mulberry32(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The chair is a group so the game can turn it; it is built around its own origin.
  function chair(x, z, mat) {
    const g = new THREE.Group();
    const s = 0.42;
    const part = (x0, x1, y0, y1, z0, z1) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      g.add(m);
    };
    part(-s / 2, s / 2, 0.42, 0.47, -s / 2, s / 2);
    part(-s / 2, s / 2, 0.47, 0.9, s / 2 - 0.04, s / 2);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const lx = (dx * (s - 0.05)) / 2, lz = (dz * (s - 0.05)) / 2;
      part(lx - 0.02, lx + 0.02, 0, 0.42, lz - 0.02, lz + 0.02);
    }
    g.position.set(x, 0, z);
    scene.add(g);
    return g;
  }

  // stepped tread height (the visible stone), as opposed to the smooth walking ramp
  const flightStep = (s) => (s < -1 ? Math.ceil(((s + 6) / 5) * STEPS - 1e-6) / STEPS : s <= 1 ? 1 : 1 + Math.ceil(((s - 1) / 5) * STEPS - 1e-6) / STEPS);
  function penroseTread(x, z) {
    const lx = x - px, lz = z - pz;
    if (lz >= 6 && lx >= 6) return 2;
    if (lz <= -6 && lx >= 6) return 4;
    if (lz <= -6 && lx <= -6) return 6;
    if (lz >= 6 && lx <= -6) return 8;
    if (lz >= 6) return flightStep(lx) + (lx < 0 ? RISE : 0);
    if (lx >= 6) return 2 + flightStep(-lz);
    if (lz <= -6) return 4 + flightStep(-lx);
    return 6 + flightStep(lz);
  }

  return {
    portals,
    colliders,
    zones,
    groundAt: penroseGround,
    spawn: { position: V(0, 1.6, 9), yaw: 0 },
    cells: { lobby, corr, hall, pool, ring, pen },
    chair: corridorChair,
    penrose: { px, pz, RISE, sides, tread: penroseTread },
  };
}
