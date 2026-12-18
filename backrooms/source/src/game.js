import * as THREE from 'three';
import { KIND, surface, ink, globalUniforms } from './materials.js';

// "Notes from yourself": six notes, each found by breaking a different rule,
// a UV flashlight that shows footprints you haven't made yet, and an ending
// in which you leave the first note for the next one.

const WORDS = ['THE', 'WAY', 'OUT', 'IS', 'TO', 'LEAVE', 'THE', 'FIRST', 'NOTE', 'FOR', 'YOURSELF', 'AGAIN'];

function noteText(i, playthrough) {
  return [
    (playthrough > 0 ? 'Again. You know the way. You always do.\n\n' : '') +
      "If you're reading this, you came in the way I did: through a wall that wasn't there.\n\n" +
      "The rooms don't add up. Stop adding.\n\n" +
      "There's a violet light in your pocket [F]. It shows what the yellow hides. Follow my footsteps. They're newer than they look.",
    'Written in light on the wall:\n\nLOOK INTO THE CLOSET.\nDON\'T GO IN.\n\nThe letters lean the same way mine do.',
    "You're reading this from outside the room it's in. Inside, it isn't there. I checked eleven times.\n\n" +
      'Here, what exists depends on where you stand when you look.\n\nThe pool is the same. Go through the frame, and look up.',
    'Upside down, the water finally makes sense.\n\n' +
      "I know I've been here before. The footprints are mine, and I haven't made them yet.\n\n" +
      'Count the chair in the corridor. It counts you back.',
    'Seven. It always takes seven.\n\n' +
      "The chair doesn't move. The corridor just forgets it a little less each time.\n\n" +
      'The stairs past the hall say the last thing. Keep climbing until they finish the sentence.',
    'Painted on the landings, one loop at a time:\n\n' + WORDS.join(' ') + '.',
  ];
}
const TITLES = ['the floor', 'the wall', 'the closet', 'the ceiling', 'the chair', 'the stairs'];

export function createGame({ scene, world, camera, player, zoneAt }) {
  const { cells, penrose } = world;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const params = new URLSearchParams(location.search);

  const state = {
    collected: new Set((params.get('notes') ?? '').split(',').filter(Boolean).map(Number)),
    uv: params.get('uv') === '1',
    corridorLoops: Number(params.get('loops') ?? 0),
    wordsSeen: new Set(),
    playthrough: Number(localStorage.getItem('backrooms.playthrough') ?? 0),
    timers: [0, 0, 0],
    ended: false,
    // what the VR hand-held paper should show
    card: null,
    journalOpen: false,
  };
  let flash = null; // in VR the flashlight is the right controller
  let interactKey = 'E'; // 'A' in VR

  // ── paper notes ──
  function paperTexture(seed) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 340;
    const g = c.getContext('2d');
    g.fillStyle = '#e8e1cc';
    g.fillRect(0, 0, 256, 340);
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(150,120,70,${rnd() * 0.06})`;
      g.beginPath();
      g.arc(rnd() * 256, rnd() * 340, 10 + rnd() * 50, 0, 7);
      g.fill();
    }
    g.strokeStyle = '#2a2833';
    g.lineWidth = 2.2;
    for (let y = 40; y < 310; y += 22) {
      if (rnd() < 0.12) continue;
      g.beginPath();
      let x = 22;
      const end = 200 + rnd() * 34;
      g.moveTo(x, y);
      while (x < end) {
        x += 3 + rnd() * 5;
        g.lineTo(x, y + Math.sin(x * 0.7 + rnd() * 3) * 3.5 - rnd() * 2);
      }
      g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function paper(cell, seed, w = 0.24, h = 0.32) {
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), surface(cell, KIND.SIGN, { map: paperTexture(seed), emit: 0.15 }));
  }
  const flat = (m, x, y, z, yaw, down = false) => {
    m.position.set(x, y, z);
    m.rotation.set(down ? Math.PI / 2 : -Math.PI / 2, yaw, 0, 'YXZ');
    scene.add(m);
    return m;
  };

  const SPOT1 = V(1.2, 0, 6.5);
  const note1 = flat(paper(cells.lobby, 1), SPOT1.x, 0.006, SPOT1.z, 0.35);
  // note 3 lies just inside the hall, and only exists when seen through the closet door
  const note3 = flat(paper(cells.hall, 3, 0.36, 0.48), 300.2, 0.006, 21.7, 2.8);
  note3.userData.virtualOnly = true;
  const note4 = flat(paper(cells.pool, 4), 0.3, 3.594, 297.4, 0.6, true);
  const note5 = paper(cells.corr, 5);
  note5.position.set(0, 0.476, 0);
  note5.rotation.set(-Math.PI / 2, Math.PI, 0, 'YXZ');
  world.chair.add(note5);

  // note 2 is fluorescent writing on a lobby wall
  function writing(lines, w, h) {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = Math.round((1024 * h) / w);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic bold 118px "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';
    lines.forEach((l, i) => {
      g.save();
      g.translate(512, ((i + 0.5) * c.height) / lines.length);
      g.rotate(-0.04 + i * 0.03);
      g.fillText(l, 0, 0);
      g.restore();
    });
    return new THREE.CanvasTexture(c);
  }
  const WALL2 = V(-9.885, 1.45, 2);
  const wall2 = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.4), ink(cells.lobby, writing(['LOOK INTO', 'THE CLOSET.', "DON'T GO IN."], 2.6, 1.4)));
  wall2.position.copy(WALL2);
  wall2.rotation.y = Math.PI / 2;
  scene.add(wall2);
  const here = flat(new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), ink(cells.lobby, writing(['HERE'], 0.9, 0.45))), SPOT1.x, 0.008, SPOT1.z, 0);
  here.visible = false;

  // ── footprints you haven't made yet ──
  const footGeo = new THREE.PlaneGeometry(0.11, 0.27);
  function trail(points, cell, height, down = false) {
    const steps = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = V(points[i][0], 0, points[i][1]), b = V(points[i + 1][0], 0, points[i + 1][1]);
      const len = a.distanceTo(b);
      for (let d = 0; d < len; d += 0.62) steps.push([a.clone().lerp(b, d / len), b.clone().sub(a).normalize()]);
    }
    const mesh = new THREE.InstancedMesh(footGeo, ink(cell), steps.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    steps.forEach(([p, dir], i) => {
      const side = i % 2 ? 1 : -1;
      const x = p.x + dir.z * 0.11 * side, z = p.z - dir.x * 0.11 * side;
      const yaw = down ? Math.atan2(dir.x, dir.z) : Math.atan2(-dir.x, -dir.z);
      e.set(down ? Math.PI / 2 : -Math.PI / 2, yaw, 0, 'YXZ');
      m.compose(V(x, height(x, z), z), q.setFromEuler(e), V(side, 1, 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const floorY = () => 0.005;
  trail([[1.2, 6.1], [-1.5, 5.6], [-5, 5.2], [-8, 3.6], [-9.3, 2.1]], cells.lobby, floorY);
  trail([[-9.2, 2.6], [-6.5, 4.4], [-3, 4.6], [-3, 3.3]], cells.lobby, floorY);
  trail([[-2.6, 4.8], [0.5, 5.8], [4, 5], [4, 3.3]], cells.lobby, floorY);
  trail([[4.6, 5.2], [6.6, 1], [6.5, -6], [6.4, -13], [6, -15.6]], cells.lobby, floorY);
  trail([[6, -16.6], [6.1, -23], [5.9, -29.8]], cells.corr, floorY);
  trail([[300, 22.5], [300.3, 10], [299.7, -10], [300, -23.4]], cells.hall, floorY);
  trail([[0, 308.6], [0.4, 304], [-0.3, 300], [0, 297.9]], cells.pool, () => 3.595, true);
  const S = penrose.sides;
  const pen = (k, s) => { const [x, z] = S[k](s, 7.5); return [penrose.px + x, penrose.pz + z]; };
  trail([pen(2, 0), pen(2, 7.5), pen(3, 7.5), pen(0, 7.5), pen(1, 7.5), pen(2, -0.5)], cells.pen, (x, z) => penrose.tread(x, z) + 0.006);

  // ── the sentence on the Penrose landings: four words per loop ──
  const cornerYaw = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
  const corners = [0, 1, 2, 3].map((k) => {
    const [x, z] = S[k](7.5, 7.5);
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = flat(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), surface(cells.pen, KIND.SIGN, { map: tex, emit: 0, decal: true })),
      penrose.px + x, 2 * k + 2 + 0.007, penrose.pz + z, cornerYaw[k]);
    return { k, pos: V(penrose.px + x, 0, penrose.pz + z), canvas: c, tex, mesh, word: null };
  });
  function paint(corner, word) {
    if (corner.word === word) return;
    corner.word = word;
    const g = corner.canvas.getContext('2d');
    g.clearRect(0, 0, 512, 256);
    g.fillStyle = '#6b1a0c';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${word.length > 6 ? 96 : 130}px Georgia, serif`;
    g.fillText(word, 256, 136);
    corner.tex.needsUpdate = true;
  }

  // ── the figure: only ever seen through a portal ──
  const figure = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 1.15, 4, 12));
  body.position.y = 0.8;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12));
  head.position.y = 1.63;
  figure.add(body, head);
  figure.userData.virtualOnly = true;
  scene.add(figure);
  const figureMats = Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, surface(c, KIND.FLAT, { color: [0.012, 0.011, 0.01] })]));
  const FIGURE = {
    'LEVEL 0': ['pool', 0.75, 306, 0, 310],
    'POOLROOMS (CEILING)': ['lobby', 4.6, 9.4, 4, 3],
    'THE HALL': ['lobby', -3, 7, -3, 2.8],
    CORRIDOR: ['corr', 6, -27.5, 6, -16],
  };
  function placeFigure(zone) {
    const f = FIGURE[zone];
    figure.userData.active = !!f && !state.ended;
    if (!f) return;
    const [cell, x, z, lx, lz] = f;
    body.material = head.material = figureMats[cell];
    figure.position.set(x, 0, z);
    figure.lookAt(lx, 0, lz);
  }
  const virtualOnly = [note3, figure];

  // ── UI ──
  const el = (id, cls) => {
    const d = document.createElement('div');
    d.id = id;
    if (cls) d.className = cls;
    document.body.appendChild(d);
    return d;
  };
  const card = el('notecard');
  const journal = el('journal');
  const status = el('status');
  const hint = el('hint');
  const ending = el('ending');
  let cardTimer = 0;

  function showCard(i) {
    card.innerHTML = `<div class="num">${i + 1} / 6 — ${TITLES[i]}</div>${noteText(i, state.playthrough)[i].replace(/\n/g, '<br>')}<div class="close">[E] close · [J] journal</div>`;
    card.classList.add('on');
    cardTimer = 16;
    state.card = { title: `${i + 1} / 6 — ${TITLES[i]}`, text: noteText(i, state.playthrough)[i] };
  }
  function renderJournal() {
    const texts = noteText(0, state.playthrough);
    journal.innerHTML = '<h2>notes</h2>' + texts.map((t, i) => (state.collected.has(i)
      ? `<div class="entry"><div class="num">${i + 1} — ${TITLES[i]}</div>${t.replace(/\n/g, '<br>')}</div>`
      : `<div class="entry missing"><div class="num">${i + 1}</div>— — —</div>`)).join('') + '<div class="close">[J] close</div>';
  }
  function collect(i) {
    if (state.collected.has(i)) return;
    state.collected.add(i);
    showCard(i);
    renderJournal();
  }

  function action(name) {
    if (name === 'uv') state.uv = !state.uv;
    if (name === 'journal') {
      renderJournal();
      state.journalOpen = journal.classList.toggle('on');
    }
    if (name === 'interact') {
      if (state.ended) restart();
      else if (nearEnding()) finish();
      else { card.classList.remove('on'); cardTimer = 0; state.card = null; }
    }
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyF') action('uv');
    if (e.code === 'KeyJ') action('journal');
    if (e.code === 'KeyE') action('interact');
  });

  function nearEnding() {
    return state.collected.size === 6 && zone === 'LEVEL 0' && Math.hypot(player.pos.x - SPOT1.x, player.pos.z - SPOT1.z) < 1.4;
  }

  const ENDING = [
    'You set the paper down where you found it.',
    'The handwriting is yours. It always was.',
    '',
    "Somewhere behind you, a wall that wasn't there",
    'lets someone in.',
  ];
  function finish() {
    state.ended = true;
    document.exitPointerLock?.();
    ending.innerHTML = [...ENDING, '', `<span class="small">LEVEL 0 · loop ${state.playthrough + 2} · click to begin again</span>`]
      .map((l, i) => `<p style="animation-delay:${1 + i * 1.4}s">${l || '&nbsp;'}</p>`).join('');
    ending.classList.add('on');
    state.card = { title: `LEVEL 0 · loop ${state.playthrough + 2}`, text: ENDING.join('\n') + '\n\n[A] begin again', ending: true };
  }
  ending.addEventListener('click', () => restart());
  function restart() {
    state.playthrough++;
    localStorage.setItem('backrooms.playthrough', String(state.playthrough));
    state.collected.clear();
    state.wordsSeen.clear();
    state.corridorLoops = 0;
    state.timers = [0, 0, 0];
    state.ended = false;
    player.pos.copy(world.spawn.position);
    player.frame.identity();
    player.yaw = world.spawn.yaw;
    player.pitch = 0;
    player.altitude = 0;
    player.loops = 0;
    ending.classList.remove('on');
    state.card = null;
    renderJournal();
  }

  // ── per frame ──
  const fwd = new THREE.Vector3(), to = new THREE.Vector3();
  const eye = new THREE.Vector3(), uvPos = new THREE.Vector3(), uvDir = new THREE.Vector3();
  let zone = '';
  function cone(p) {
    to.copy(p).sub(uvPos);
    const dist = to.length();
    const c = to.divideScalar(dist).dot(uvDir);
    return (state.uv ? 1 : 0) * THREE.MathUtils.smoothstep(c, 0.9, 0.965) * (1 - THREE.MathUtils.smoothstep(dist, 5, 13));
  }

  function update(dt) {
    zone = zoneAt(player.pos);
    camera.getWorldDirection(fwd);
    camera.getWorldPosition(eye);
    if (flash) {
      flash.getWorldPosition(uvPos);
      uvDir.set(0, 0, -1).transformDirection(flash.matrixWorld);
    } else {
      uvPos.copy(eye);
      uvDir.copy(fwd);
    }
    const p = player.pos;
    const flat2 = (q) => Math.hypot(p.x - q.x, p.z - q.z);

    // the flashlight doesn't always behave
    let uvOn = state.uv ? 1 : 0;
    if (state.uv && zone === 'THE HALL') uvOn = Math.random() < 0.12 ? 1 : 0;
    globalUniforms.uUVOn.value = uvOn;
    globalUniforms.uUVPos.value.copy(uvPos);
    globalUniforms.uUVDir.value.copy(uvDir);

    // 1: just paper on the floor
    if (zone === 'LEVEL 0' && flat2(SPOT1) < 1.1) collect(0);
    // 2: only under UV
    if (zone === 'LEVEL 0' && cone(WALL2) > 0.5 && eye.distanceTo(WALL2) < 7) state.timers[0] += dt;
    else state.timers[0] = 0;
    if (state.timers[0] > 0.7) collect(1);
    // 3: only through the closet door, from outside
    const door = V(-3, 0.45, 2.8);
    const look = to.copy(door).sub(eye).normalize().dot(fwd);
    if (zone === 'LEVEL 0' && p.z > 2.85 && flat2(door) < 6 && Math.abs(p.x + 3) < 1.6 && look > 0.93) state.timers[1] += dt;
    else state.timers[1] = 0;
    if (state.timers[1] > 1) collect(2);
    // 4: upside down, under the fountain
    if (zone === 'POOLROOMS (CEILING)' && flat2(note4.position) < 1.2) collect(3);
    // 5: the chair, on the seventh loop
    const k = Math.min(state.corridorLoops, 7);
    world.chair.rotation.y = (Math.PI * k) / 7;
    world.chair.position.x = 6.45 - (0.45 * k) / 7;
    note5.visible = k >= 7 && !state.collected.has(4);
    if (zone === 'CORRIDOR' && k >= 7 && flat2(world.chair.position) < 1.3) collect(4);
    // 6: one loop of the stairs at a time
    const loop = ((Math.round(player.altitude / penrose.RISE) % 3) + 3) % 3;
    for (const c of corners) {
      paint(c, WORDS[loop * 4 + c.k]);
      if (zone === 'ASCENDING' && flat2(c.pos) < 2.6) state.wordsSeen.add(loop * 4 + c.k);
    }
    if (state.wordsSeen.size === 12) collect(5);

    note1.visible = !state.collected.has(0);
    note3.userData.active = !state.collected.has(2);
    note4.visible = !state.collected.has(3);
    here.visible = state.collected.size === 6;
    placeFigure(zone);

    // UI
    if (cardTimer > 0 && (cardTimer -= dt) <= 0) {
      card.classList.remove('on');
      if (!state.ended) state.card = null;
    }
    const glitch = state.uv && zone === 'THE HALL';
    status.innerHTML = `notes ${state.collected.size}/6 &nbsp;·&nbsp; UV <b class="${state.uv ? 'uv' : ''}">${state.uv ? (glitch ? 'no signal' : 'on') : 'off'}</b> [F] &nbsp;·&nbsp; journal [J]`;
    hint.textContent = state.collected.size === 6
      ? (nearEnding() ? `Leave the first note here. [${interactKey}]` : 'Go back to where you started.')
      : '';
  }

  function onCross(name) {
    if (name === 'corridor-end') state.corridorLoops++;
  }

  function onBeforeView(depth) {
    for (const o of virtualOnly) o.visible = depth > 0 && o.userData.active !== false;
  }

  renderJournal();
  const setFlashlight = (o) => { flash = o; };
  const setInteractKey = (k) => { interactKey = k; };
  const journalText = () => noteText(0, state.playthrough)
    .map((t, i) => `${i + 1}. ${TITLES[i]}: ${state.collected.has(i) ? t.split('\n')[0] : '— — —'}`).join('\n\n');
  return { state, update, onCross, onBeforeView, action, setFlashlight, setInteractKey, journalText, hint: () => hint.textContent };
}
