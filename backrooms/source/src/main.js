import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { globalUniforms } from './materials.js';
import { PortalRenderer } from './portals.js';
import { buildWorld } from './world.js';
import { createGame } from './game.js';
import { setupVR } from './vr.js';

const params = new URLSearchParams(location.search);
// ?shot=x,y,z,yaw,pitch[,roll]&t=seconds renders one still frame (used for headless previews)
const shot = params.get('shot')?.split(',').map(Number);
// ?stereo=1 previews the VR render path (two eyes, per-eye portals) on a normal screen
const stereo = params.get('stereo') === '1';

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!shot });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 600);
const world = buildWorld(scene);
const portals = new PortalRenderer(renderer, scene, world.portals);

// ── post: portal-aware scene pass → bloom → tone map → VHS grain ──
class PortalScenePass extends Pass {
  constructor() { super(); this.needsSwap = false; }
  render(_r, _w, readBuffer) { portals.render(camera, readBuffer); }
}
const VHS = {
  uniforms: { tDiffuse: { value: null }, uTime: globalUniforms.uTime, uRes: { value: new THREE.Vector2() } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 c = uv - .5;
      float ca = .0025 * dot(c, c) * 4.;
      vec3 col = vec3(texture2D(tDiffuse, uv + c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ca).b);
      float g = h(uv * uRes + fract(uTime * 7.3) * 100.) - .5;
      col += g * .055;
      col *= .97 + .03 * sin(uv.y * uRes.y * 1.4 + uTime * 30.);
      col *= 1. - .55 * pow(length(c * vec2(1.1, 1.3)), 2.2);
      gl_FragColor = vec4(col, 1.);
    }`,
};
const composer = new EffectComposer(renderer);
composer.addPass(new PortalScenePass());
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.35, 1.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const vhs = new ShaderPass(VHS);
composer.addPass(vhs);

function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  const pr = renderer.getPixelRatio();
  portals.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr));
  vhs.uniforms.uRes.value.set(innerWidth * pr, innerHeight * pr);
  globalUniforms.uViewH.value = innerHeight * pr;
}
addEventListener('resize', resize);
resize();

// ── player ──
const player = {
  pos: world.spawn.position.clone(),
  yaw: world.spawn.yaw,
  pitch: 0,
  bob: 0,
  loops: 0,
  altitude: 0,
  // gravity frame: which way is "down" for the player. Portals can rotate it.
  frame: new THREE.Quaternion(),
};
const keys = new Set();
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  player.yaw -= e.movementX * 0.0022;
  player.pitch = THREE.MathUtils.clamp(player.pitch - e.movementY * 0.0022, -1.45, 1.45);
});

const RADIUS = 0.25;
function collide(p) {
  for (let iter = 0; iter < 3; iter++) {
    for (const b of world.colliders) {
      const cx = THREE.MathUtils.clamp(p.x, b.x0, b.x1);
      const cz = THREE.MathUtils.clamp(p.z, b.z0, b.z1);
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * RADIUS;
        p.z = cz + (dz / d) * RADIUS;
      } else {
        // centre inside the box: push out along the shallowest axis
        const opts = [[b.x0 - RADIUS - p.x, 0], [b.x1 + RADIUS - p.x, 0], [0, b.z0 - RADIUS - p.z], [0, b.z1 + RADIUS - p.z]];
        opts.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
        p.x += opts[0][0];
        p.z += opts[0][1];
      }
    }
  }
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3();
function crossPortals(prev, next) {
  for (const p of world.portals) {
    if (!p.dest) continue;
    const a = p.localOf(prev, _a), b = p.localOf(next, _b);
    if (a.z >= 0 && b.z < 0 && p.inside(b)) {
      next.applyMatrix4(p.transfer);
      player.frame.premultiply(p.transferQuat);
      game.onCross(p.name);
      if (p.name === 'corridor-end') player.loops++;
      if (p.name === 'penrose-up') player.altitude += 8;
      if (p.name === 'penrose-down') player.altitude -= 8;
      if (p.name === 'tower-door' || p.name === 'hall-north') player.altitude = 0;
      if (p.name === 'frame' || p.name === 'closet') player.loops = 0;
      return true;
    }
  }
  return false;
}

function update(dt) {
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = run ? 4.2 : 2.1;
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  _dir.set(0, 0, 0);
  if (f || s) {
    const len = Math.hypot(f, s);
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    _dir.set(-sin * f + cos * s, 0, -cos * f - sin * s).applyQuaternion(player.frame);
    _dir.y = 0;
    _dir.multiplyScalar((speed * dt) / len);
    player.bob += dt * speed * 3.2;
  }
  moveBy(_dir);
}

// shared by keyboard and VR: walk, bump into walls, fall through portals, follow stairs
function moveBy(delta) {
  if (game.state.ended) return; // the ending holds you in place
  const prev = _prev.copy(player.pos);
  player.pos.add(delta);
  collide(player.pos);
  crossPortals(prev, player.pos);
  const ground = world.groundAt(player.pos.x, player.pos.z);
  if (ground !== null) player.pos.y = ground + 1.6;
}
const _prev = new THREE.Vector3();
const _dir = new THREE.Vector3();

function placeCamera() {
  const bob = Math.sin(player.bob) * 0.025;
  _euler.set(player.pitch, player.yaw, 0, 'YXZ');
  camera.quaternion.copy(player.frame).multiply(_q.setFromEuler(_euler));
  camera.position.copy(player.pos).addScaledVector(_up.set(0, 1, 0).applyQuaternion(player.frame), bob);
  camera.updateMatrixWorld();
}

const _euler = new THREE.Euler(), _q = new THREE.Quaternion(), _up = new THREE.Vector3();

// ── HUD ──
const hud = document.getElementById('zone');
const sub = document.getElementById('sub');
function zoneOf(p) {
  return [...world.zones].reverse().find((z) => p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1);
}
const game = createGame({ scene, world, camera, player, zoneAt: (p) => zoneOf(p)?.name ?? '' });
portals.onBeforeView = (depth) => game.onBeforeView(depth);
window.__game = game;
const vr = setupVR({ renderer, scene, camera, player, portals, game, moveBy, globalUniforms, onEnd: () => resize(), sound: { start: startHum, toggle: toggleHum } });

// stereo preview: two eye cameras side by side, rendered exactly like the headset path
const eyeL = new THREE.PerspectiveCamera(), eyeR = new THREE.PerspectiveCamera();
const eyes = new THREE.ArrayCamera([eyeL, eyeR]);
function renderStereo() {
  const pr = renderer.getPixelRatio();
  const w = Math.floor((innerWidth * pr) / 2), h = Math.floor(innerHeight * pr);
  [eyeL, eyeR].forEach((e, i) => {
    e.fov = 90;
    e.aspect = w / h;
    e.near = camera.near;
    e.far = camera.far;
    e.updateProjectionMatrix();
    e.position.copy(camera.position).add(_v3.set(i ? 0.032 : -0.032, 0, 0).applyQuaternion(camera.quaternion));
    e.quaternion.copy(camera.quaternion);
    e.updateMatrixWorld(true);
    e.viewport = new THREE.Vector4(i * w, 0, w, h);
  });
  eyes.position.copy(camera.position);
  eyes.quaternion.copy(camera.quaternion);
  eyes.projectionMatrix.copy(eyeL.projectionMatrix);
  eyes.updateMatrixWorld(true);
  globalUniforms.uViewH.value = h;
  portals.setSize(w, h);
  portals.renderEyes([eyeL, eyeR]);
  renderer.setRenderTarget(null);
  renderer.render(scene, eyes);
}
const _v3 = new THREE.Vector3();
const draw = () => (stereo ? renderStereo() : composer.render(0));

function updateHud() {
  const p = player.pos;
  const z = zoneOf(p);
  hud.textContent = z ? z.name : '';
  if (z?.name === 'CORRIDOR' && player.loops > 0) {
    const walked = player.loops * 12 + Math.max(0, -18 - p.z);
    sub.textContent = `walked ${walked.toFixed(0)} m · exit ${Math.max(0, -16 - p.z).toFixed(0)} m behind you`;
  } else if (z?.name === 'ASCENDING') {
    sub.textContent = `altitude ${(player.altitude + p.y - 1.6).toFixed(1)} m`;
  } else sub.textContent = '';
}

// ── fluorescent hum ──
let audio;
// Browsers only allow audio after a user gesture: the click that enters the game,
// the Enter VR button, or a controller trigger. M (or B in VR) mutes.
let muted = false;
let humOut = null;
game.hooks.onEnding = () => humOut?.gain.setTargetAtTime(0, audio.currentTime, 2.2);
game.hooks.onRestart = () => humOut?.gain.setTargetAtTime(0.05, audio.currentTime, 0.5);
function toggleHum() {
  if (!audio) return startHum();
  muted = !muted;
  muted ? audio.suspend() : audio.resume();
}
function startHum() {
  if (audio) {
    if (!muted && audio.state !== 'running') audio.resume();
    return;
  }
  audio = new AudioContext();
  const out = audio.createGain();
  out.gain.value = 0.05;
  humOut = out;
  out.connect(audio.destination);
  const lp = audio.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  lp.connect(out);
  for (const [freq, type, g] of [[60, 'sawtooth', 0.5], [120, 'square', 0.18], [180, 'sine', 0.12]]) {
    const o = audio.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const gain = audio.createGain();
    gain.gain.value = g;
    o.connect(gain).connect(lp);
    o.start();
  }
  // high ballast buzz
  const buf = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const n = audio.createBufferSource();
  n.buffer = buf;
  n.loop = true;
  const bp = audio.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 7200;
  bp.Q.value = 6;
  const ng = audio.createGain();
  ng.gain.value = 0.06;
  n.connect(bp).connect(ng).connect(out);
  n.start();
}

const overlay = document.getElementById('overlay');
overlay.addEventListener('click', () => {
  renderer.domElement.requestPointerLock();
  startHum();
});
document.addEventListener('pointerlockchange', () => {
  overlay.style.display = document.pointerLockElement === renderer.domElement ? 'none' : 'flex';
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM') toggleHum();
});

// ── loop ──
if (shot) {
  overlay.style.display = 'none';
  const [x, y, z, yaw, pitch, roll] = shot;
  player.pos.set(x, y, z);
  player.yaw = yaw;
  player.pitch = pitch ?? 0;
  player.frame.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll ?? 0);
  globalUniforms.uTime.value = Number(params.get('t') ?? 3);
  player.altitude = Number(params.get('alt') ?? 0);
  placeCamera();
  game.update(0);
  draw();
  draw();
  window.__pose = (x, y, z, yaw, pitch = 0, roll = 0) => {
    player.pos.set(x, y, z);
    player.yaw = yaw;
    player.pitch = pitch;
    player.frame.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll);
  };
  // scripted walking for automated checks: __walk(seconds, ['KeyW'])
  window.__walk = (secs, codes) => {
    codes.forEach((c) => keys.add(c));
    for (let i = 0; i < secs * 60; i++) { update(1 / 60); placeCamera(); game.update(1 / 60); }
    keys.clear();
    placeCamera();
    game.update(1 / 60);
    updateHud();
    draw();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    return { pos: player.pos.toArray().map((v) => +v.toFixed(2)), facing: fwd.toArray().map((v) => +v.toFixed(2)), up: up.toArray().map((v) => +v.toFixed(2)), zone: hud.textContent, sub: sub.textContent };
  };
  window.__ready = true;
} else {
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    globalUniforms.uTime.value += dt;
    if (vr.isActive()) {
      vr.frame(dt);
      return;
    }
    update(dt);
    placeCamera();
    game.update(dt);
    updateHud();
    draw();
  });
}
