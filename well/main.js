// The Overlook Well, real-time.
//
// One module of the shaft (stairs and walls with Cycles lighting baked into a
// lightmap, plus the light strips) is repeated above and below the viewer.
// Every module is identical, so the viewer's height simply wraps around one
// module and the fall never ends. The balls replay the paths exported from
// Blender: one loop per flight, after which the whole set of balls has turned
// a quarter turn and carries on, exactly as in the film.
//
// Geometry and paths arrive in Blender's coordinates (Z up) and are converted
// here to three.js's (Y up): (x, y, z) -> (x, z, -y).
import * as THREE from "./vendor/three.module.js";
import { VRButton } from "./vendor/VRButton.js";

// The look, matching scripts/look.py in its dark mood.
const WHITE = [0.85, 0.86, 0.86];
const TEAL = [0.02, 0.3, 0.32];
const FOG = [0.0, 0.025, 0.03];
const STRIP = [0.92 * 3.4, 0.96 * 3.4, 1.0 * 3.4];
const BALL_ORANGE = [1.0 * 1.8, 0.25 * 1.8, 0.01 * 1.8];
const BALL_TEAL = [0.04 * 1.8, 0.92 * 1.8, 1.0 * 1.8];
const FADE_NEAR = 4;
const FADE_FAR = 70;
const EXPOSURE = 0.65;         // three.js's AgX is gentler than Blender's "Medium High Contrast"
const FILM_FALL_MODULES = 2;   // per loop, as in the film: 24 m in 6 s
const VR_FALL_SPEED = 1.2;     // metres per second when falling in VR: gentle, no turning
const MODULES_MIN = -6;        // spans +72 m above to -120 m below, covering the 4-module (48 m) helix wrap
const MODULES_MAX = 10;

const statusEl = document.getElementById("status");
const hud = document.getElementById("hud");

// Only bump ASSET_V when Blender geometry or lightmap is re-baked so browsers keep assets cached across JS edits.
const ASSET_V = "1";
const [meta, bin, lightmap] = await Promise.all([
  fetch(`assets/module.json?v=${ASSET_V}`).then((r) => r.json()),
  fetch(`assets/module.bin?v=${ASSET_V}`).then((r) => r.arrayBuffer()),
  new THREE.TextureLoader().loadAsync(`assets/lightmap.jpg?v=${ASSET_V}`),
]);
const H = meta.moduleHeight;
const H4 = 4 * H; // 4-spiral helix repeats seamlessly every 4 modules (48 m)

// ---------- Renderer, scene, viewer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = EXPOSURE;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local");
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color().setRGB(...FOG, THREE.LinearSRGBColorSpace);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 400);
const rig = new THREE.Group(); // the viewer's body: it falls; the head (camera) looks
rig.add(camera);
scene.add(rig);

// ---------- Materials: viewer-relative fog, as in the Cycles material ----------
const common = /* glsl */ `
  uniform vec3 fogColor;
  uniform float fadeNear, fadeFar;
  varying float vDist;
  float fade() { return smoothstep(fadeNear, fadeFar, vDist); }
`;
const vertex = /* glsl */ `
  varying float vDist;
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    vPos = position;
    vec4 local = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
    #endif
    vec4 mv = modelViewMatrix * local;
    vDist = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const fogUniforms = () => ({
  fogColor: { value: new THREE.Vector3(...FOG) },
  fadeNear: { value: FADE_NEAR },
  fadeFar: { value: FADE_FAR },
});

lightmap.colorSpace = THREE.NoColorSpace;
lightmap.anisotropy = renderer.capabilities.getMaxAnisotropy();
const wellMaterialFor = (modK) =>
  new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms(),
      lightmap: { value: lightmap },
      lightScale: { value: meta.lightScale },
      white: { value: new THREE.Vector3(...WHITE) },
      teal: { value: new THREE.Vector3(...TEAL) },
      modK: { value: modK },
    },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      ${common}
      uniform sampler2D lightmap;
      uniform float lightScale;
      uniform vec3 white, teal;
      uniform float modK;
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        float f = fade();
        // 4 mineral tones shared as warp (vertical walls) and weft (4 braided spiral staircases).
        vec3 wallTint;
        float u;
        float arm;
        if (abs(vPos.z) > abs(vPos.x)) {
          if (vPos.z < 0.0) {
            // -Z wall (Gravity 5, arm 0): warm ivory
            arm = 0.0;
            wallTint = vec3(1.09, 1.02, 0.87);
            u = clamp((vPos.x / 8.0) * 0.5 + 0.5, 0.0, 1.0);
          } else {
            // +Z wall (Gravity 6, arm 2): cool ice-slate
            arm = 2.0;
            wallTint = vec3(0.85, 0.98, 1.11);
            u = clamp((-vPos.x / 8.0) * 0.5 + 0.5, 0.0, 1.0);
          }
        } else {
          if (vPos.x >= 0.0) {
            // +X wall (Gravity 4, arm 1): dusty blush
            arm = 1.0;
            wallTint = vec3(1.09, 0.91, 0.96);
            u = clamp((vPos.z / 8.0) * 0.5 + 0.5, 0.0, 1.0);
          } else {
            // -X wall (Gravity 3, arm 3): pale sage
            arm = 3.0;
            wallTint = vec3(0.86, 1.07, 0.94);
            u = clamp((-vPos.z / 8.0) * 0.5 + 0.5, 0.0, 1.0);
          }
        }
        // Exact arm index for stairs & corner landings (no diagonal split across 2x2m landings!):
        // arm 0 (-Z): x < 6, z < -6 | arm 1 (+X): x > 6, z < 6 | arm 2 (+Z): x > -6, z > 6 | arm 3 (-X): rest
        float stairArm;
        if (vPos.x < 5.99 && vPos.z < -5.99) stairArm = 0.0;
        else if (vPos.x > 5.99 && vPos.z < 5.99) stairArm = 1.0;
        else if (vPos.x > -5.99 && vPos.z > 5.99) stairArm = 2.0;
        else stairArm = 3.0;

        float shepardRamp = mix(1.12, 0.76, u);
        // Each of the 4 intertwined staircases gets a softer (65%) hint of its spiral's mineral stone.
        float spiral = mod(stairArm - modK + 4.0, 4.0);
        vec3 spiralTint;
        if (spiral < 0.5) spiralTint = vec3(1.09, 1.02, 0.87);
        else if (spiral < 1.5) spiralTint = vec3(1.09, 0.91, 0.96);
        else if (spiral < 2.5) spiralTint = vec3(0.85, 0.98, 1.11);
        else spiralTint = vec3(0.86, 1.07, 0.94);
        vec3 stairAlbedo = white * mix(vec3(1.0), spiralTint, 0.65);

        float isWall = step(7.98, max(abs(vPos.x), abs(vPos.z)));
        vec3 nearAlbedo = mix(stairAlbedo, white * wallTint * shepardRamp, isWall);
        // Mineral-tinted near the viewer, easing to unified teal abyss in the distance.
        vec3 albedo = mix(nearAlbedo, teal, smoothstep(0.0, 0.5, f));
        vec3 enc = texture2D(lightmap, vUv).rgb;
        vec3 lit = albedo * enc * enc * lightScale;
        gl_FragColor = vec4(mix(lit, fogColor, f), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
const wellMaterials = [0, 1, 2, 3].map(wellMaterialFor);
const glowMaterial = (rgb) =>
  new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), glow: { value: new THREE.Vector3(...rgb) } },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      ${common}
      uniform vec3 glow;
      void main() {
        gl_FragColor = vec4(mix(glow, fogColor, fade()), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

// ---------- Geometry: one module, repeated ----------
const toYUp = (src) => {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i];
    out[i + 1] = src[i + 2];
    out[i + 2] = -src[i + 1];
  }
  return out;
};
const { bakedVerts, stripVerts } = meta.counts;
let offset = 0;
const take = (n) => {
  const a = new Float32Array(bin, offset, n);
  offset += n * 4;
  return a;
};
const wellGeo = new THREE.BufferGeometry();
wellGeo.setAttribute("position", new THREE.BufferAttribute(toYUp(take(bakedVerts * 3)), 3));
wellGeo.setAttribute("uv", new THREE.BufferAttribute(take(bakedVerts * 2), 2));
const stripGeo = new THREE.BufferGeometry();
stripGeo.setAttribute("position", new THREE.BufferAttribute(toYUp(take(stripVerts * 3)), 3));
wellGeo.computeBoundingSphere();
stripGeo.computeBoundingSphere();

const stripMaterialFor = (modK) =>
  new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms(),
      glow: { value: new THREE.Vector3(...STRIP) },
      modK: { value: modK },
    },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      ${common}
      uniform vec3 glow;
      uniform float modK;
      varying vec3 vPos;
      void main() {
        // Identify which wall arm (0=-Z, 1=+X, 2=+Z, 3=-X) this strip sits on,
        // then shift by module index modK so each of the 4 intertwined helices
        // keeps its own subtle mineral light temperature as it spirals down.
        float arm;
        if (abs(vPos.z) > abs(vPos.x)) {
          arm = vPos.z < 0.0 ? 0.0 : 2.0;
        } else {
          arm = vPos.x >= 0.0 ? 1.0 : 3.0;
        }
        float spiral = mod(arm - modK + 4.0, 4.0);
        vec3 tint;
        if (spiral < 0.5) tint = vec3(1.08, 0.96, 0.68);       // subtle warm ivory helix
        else if (spiral < 1.5) tint = vec3(1.08, 0.74, 0.88);  // subtle dusty blush helix
        else if (spiral < 2.5) tint = vec3(0.68, 0.94, 1.10);  // subtle cool ice-slate helix
        else tint = vec3(0.74, 1.08, 0.84);                    // subtle pale sage helix
        gl_FragColor = vec4(mix(glow * tint, fogColor, fade()), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
const stripMaterials = [0, 1, 2, 3].map(stripMaterialFor);
// Beyond the last module: a sphere of pure fog, drawn through the same tone mapping.
scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 16, 8), Object.assign(glowMaterial(FOG), { side: THREE.BackSide })));
rig.add(scene.children.at(-1)); // it travels with the viewer
for (let k = MODULES_MIN; k <= MODULES_MAX; k++) {
  const mIdx = ((k % 4) + 4) % 4;
  const well = new THREE.Mesh(wellGeo, wellMaterials[mIdx]);
  const strips = new THREE.Mesh(stripGeo, stripMaterials[mIdx]);
  well.position.y = strips.position.y = -k * H;
  scene.add(well, strips);
}

// ---------- Balls ----------
// Each path is one loop (one flight) relative to the ball's module. Its true end is
// where the next loop starts, a quarter turn on and one module up ("up" balls) or
// down ("down" balls). Orange balls run on the top faces of the stairs; teal balls
// run on the stepped undersides, mirroring them when you flip 180 degrees.
const ccw = ([x, y, z], n) => {
  for (let i = 0; i < ((n % 4) + 4) % 4; i++) [x, y] = [-y, x];
  return [x, y, z];
};
const cw = (p, n = 1) => ccw(p, -n);
const ballGeo = new THREE.SphereGeometry(meta.ballRadius, 32, 16);
const levels = MODULES_MAX - MODULES_MIN + 1;
const ballGroups = [
  { color: "orange", rgb: BALL_ORANGE },
  { color: "teal", rgb: BALL_TEAL },
].map(({ color, rgb }) => {
  const list = meta.balls
    .filter((b) => (b.color || "orange") === color)
    .map((b) => {
      const [x0, y0, z0] = b.path[0];
      const end =
        b.way === "up"
          ? [...ccw([x0, y0, z0], 1).slice(0, 2), z0 + H]
          : [...cw([x0, y0, z0], 1).slice(0, 2), z0 - H];
      return { way: b.way, path: [...b.path, end] };
    });
  const mesh = new THREE.InstancedMesh(ballGeo, glowMaterial(rgb), Math.max(1, list.length * levels));
  mesh.count = list.length * levels;
  scene.add(mesh);
  return { list, mesh };
});
const loopSeconds = meta.loopFrames / meta.fps;
const m4 = new THREE.Matrix4();
const BALL_R = meta.ballRadius;

// Live ball positions (used for Hijack physics and Ride-a-Ball targeting)
const totalBallCount = ballGroups.reduce((acc, g) => acc + g.list.length * levels, 0);
const ballLivePos = Array.from({ length: totalBallCount }, () => new THREE.Vector3());
const ballMeta = [];
{
  let idx = 0;
  ballGroups.forEach((g, groupIdx) => {
    const color = groupIdx === 0 ? "orange" : "teal";
    for (let ballIdx = 0; ballIdx < g.list.length; ballIdx++) {
      for (let k = MODULES_MIN; k <= MODULES_MAX; k++) {
        ballMeta.push({ idx: idx++, groupIdx, ballIdx, k, color });
      }
    }
  });
}

// Hijack state: temporarily pulls all balls into the player's current gravity,
// bounces them off walls/steps, then smoothly arcs them back onto their loops.
const hijack = {
  phase: "idle", // "idle" | "active" | "return"
  t: 0,
  gravDir: null,
  pos: Array.from({ length: totalBallCount }, () => new THREE.Vector3()),
  vel: Array.from({ length: totalBallCount }, () => new THREE.Vector3()),
  retFrom: Array.from({ length: totalBallCount }, () => new THREE.Vector3()),
};
const _scriptTmp = new THREE.Vector3();

function scriptedBallPos(groupIdx, ballIdx, k, t, out) {
  const loop = Math.floor(t / loopSeconds);
  const frame = (t / loopSeconds - loop) * meta.loopFrames;
  const i = Math.floor(frame);
  const u = frame - i;
  const b = ballGroups[groupIdx].list[ballIdx];
  const a = b.path[i], c = b.path[i + 1];
  const raw = [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u];
  const p = b.way === "up" ? ccw(raw, loop) : cw(raw, loop);
  return out.set(p[0], p[2] - k * H, -p[1]);
}

function bounceBallOffShaft(pos, vel, doStairs) {
  const limit = SHAFT_WALL - BALL_R;
  const e = 0.62;
  if (pos.x < -limit) { pos.x = -limit; if (vel.x < 0) vel.x = -vel.x * e; }
  else if (pos.x > limit) { pos.x = limit; if (vel.x > 0) vel.x = -vel.x * e; }
  if (pos.z < -limit) { pos.z = -limit; if (vel.z < 0) vel.z = -vel.z * e; }
  else if (pos.z > limit) { pos.z = limit; if (vel.z > 0) vel.z = -vel.z * e; }
  if (!doStairs) return;

  const baseK = -Math.round(pos.y / H);
  for (let dk = -1; dk <= 1; dk++) {
    const dy = -(baseK + dk) * H;
    for (let i = 0; i < moduleBoxes.length; i++) {
      const b = moduleBoxes[i];
      const minY = b.minY + dy, maxY = b.maxY + dy;
      if (pos.y + BALL_R <= minY || pos.y - BALL_R >= maxY) continue;
      if (pos.x + BALL_R <= b.minX || pos.x - BALL_R >= b.maxX) continue;
      if (pos.z + BALL_R <= b.minZ || pos.z - BALL_R >= b.maxZ) continue;
      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cy = Math.max(minY, Math.min(pos.y, maxY));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx, ddy = pos.y - cy, dz = pos.z - cz;
      const d2 = dx * dx + ddy * ddy + dz * dz;
      if (d2 >= BALL_R * BALL_R) continue;
      let nx, ny, nz, pen;
      if (d2 > 1e-8) {
        const dist = Math.sqrt(d2);
        nx = dx / dist; ny = ddy / dist; nz = dz / dist;
        pen = BALL_R - dist;
      } else {
        // Ball center penetrated inside box: push out along shallowest face.
        const px0 = pos.x - b.minX, px1 = b.maxX - pos.x;
        const py0 = pos.y - minY, py1 = maxY - pos.y;
        const pz0 = pos.z - b.minZ, pz1 = b.maxZ - pos.z;
        const m = Math.min(px0, px1, py0, py1, pz0, pz1);
        nx = ny = nz = 0;
        if (m === px0) nx = -1;
        else if (m === px1) nx = 1;
        else if (m === py0) ny = -1;
        else if (m === py1) ny = 1;
        else if (m === pz0) nz = -1;
        else nz = 1;
        pen = m + BALL_R;
      }
      pos.x += nx * pen;
      pos.y += ny * pen;
      pos.z += nz * pen;
      const vn = vel.x * nx + vel.y * ny + vel.z * nz;
      if (vn < 0) {
        vel.x -= (1 + e) * vn * nx;
        vel.y -= (1 + e) * vn * ny;
        vel.z -= (1 + e) * vn * nz;
      }
    }
  }
}

function triggerHijack() {
  if (hijack.phase === "active") {
    for (let i = 0; i < totalBallCount; i++) hijack.retFrom[i].copy(hijack.pos[i]);
    hijack.phase = "return";
    hijack.t = 0;
    syncButtons();
    drawVRMenu();
    return;
  }
  hijack.gravDir = GRAVITIES[state.gravity] ? GRAVITIES[state.gravity].clone() : null;
  hijack.phase = "active";
  hijack.t = 0;
  for (let i = 0; i < totalBallCount; i++) {
    const bm = ballMeta[i];
    scriptedBallPos(bm.groupIdx, bm.ballIdx, bm.k, state.t, hijack.pos[i]);
    scriptedBallPos(bm.groupIdx, bm.ballIdx, bm.k, state.t + 0.02, _scriptTmp);
    hijack.vel[i].subVectors(_scriptTmp, hijack.pos[i]).multiplyScalar(50);
  }
  syncButtons();
  drawVRMenu();
}

function placeBalls(t, rawDt = 0.016) {
  const dt = Math.min(rawDt, 0.05);
  if (hijack.phase === "active") {
    hijack.t += dt;
    const viewerY = rig.position.y;
    for (let i = 0; i < totalBallCount; i++) {
      const p = hijack.pos[i], v = hijack.vel[i];
      if (hijack.t < 0.35) {
        // Weightless mid-air hang before the new gravity grabs them
        v.multiplyScalar(Math.exp(-5 * dt));
      } else if (hijack.gravDir) {
        v.addScaledVector(hijack.gravDir, 14.5 * dt);
        v.multiplyScalar(Math.exp(-0.35 * dt));
        // Cap terminal speed so falling balls never tunnel through 0.5 m steps
        const spd2 = v.lengthSq();
        if (spd2 > 18 * 18) v.multiplyScalar(18 / Math.sqrt(spd2));
      } else {
        // Zero-G hijack: drift lazily inward toward the open center of the shaft
        v.x += -p.x * 0.45 * dt;
        v.z += -p.z * 0.45 * dt;
        v.multiplyScalar(Math.exp(-1.6 * dt));
      }
      const doStairs = Math.abs(p.y - viewerY) < 36;
      const steps = doStairs ? Math.min(6, Math.max(1, Math.ceil((v.length() * dt) / (BALL_R * 0.6)))) : 1;
      const subDt = dt / steps;
      for (let s = 0; s < steps; s++) {
        p.addScaledVector(v, subDt);
        bounceBallOffShaft(p, v, doStairs);
      }
    }
    if (hijack.t >= 10.0) {
      for (let i = 0; i < totalBallCount; i++) hijack.retFrom[i].copy(hijack.pos[i]);
      hijack.phase = "return";
      hijack.t = 0;
      syncButtons();
      drawVRMenu();
    }
  } else if (hijack.phase === "return") {
    hijack.t += dt;
    if (hijack.t >= 1.1) {
      hijack.phase = "idle";
      syncButtons();
      drawVRMenu();
    }
  }

  const retS = hijack.phase === "return" ? Math.min(1, hijack.t / 1.1) : 0;
  const retEase = retS * retS * (3 - 2 * retS);

  let flatIdx = 0;
  for (let gIdx = 0; gIdx < ballGroups.length; gIdx++) {
    const group = ballGroups[gIdx];
    let n = 0;
    for (let bIdx = 0; bIdx < group.list.length; bIdx++) {
      for (let k = MODULES_MIN; k <= MODULES_MAX; k++) {
        const out = ballLivePos[flatIdx];
        if (hijack.phase === "idle") {
          scriptedBallPos(gIdx, bIdx, k, t, out);
        } else if (hijack.phase === "active") {
          out.copy(hijack.pos[flatIdx]);
        } else {
          scriptedBallPos(gIdx, bIdx, k, t, _scriptTmp);
          out.lerpVectors(hijack.retFrom[flatIdx], _scriptTmp, retEase);
        }

        // Hide the single ball we are currently riding so we don't clip inside its shell.
        if (player.riding === flatIdx) {
          m4.makeScale(0, 0, 0);
        } else {
          m4.makeTranslation(out.x, out.y, out.z);
        }
        group.mesh.setMatrixAt(n++, m4);
        flatIdx++;
      }
    }
    group.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------- Shepard-tone soundscape (Web Audio, synthesized live) ----------
// Eight sine partials spaced one octave apart under a raised-cosine bell window.
// Shifting their shared phase down or up creates an endless falling or rising pitch
// that tracks the viewer's velocity through the shaft.
const SHEPARD_OCTAVES = 8;
const SHEPARD_BASE_HZ = 55;
let audio = null;
let soundOn = false;
let shepardPhase = 0;

function toggleSound(force) {
  soundOn = typeof force === "boolean" ? force : !soundOn;
  buttons.sound.setAttribute("aria-pressed", String(soundOn));
  buttons.soundOff.toggleAttribute("hidden", soundOn);
  buttons.soundOn.toggleAttribute("hidden", !soundOn);
  if (soundOn && !audio) {
    const ctx = new AudioContext();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1200;
    const master = ctx.createGain();
    master.gain.value = 0;
    filter.connect(master).connect(ctx.destination);
    const voices = [];
    for (let i = 0; i < SHEPARD_OCTAVES; i++) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(filter);
      osc.start();
      voices.push({ osc, gain });
    }
    audio = { ctx, master, voices };
  }
  if (audio) {
    if (soundOn && audio.ctx.state === "suspended") audio.ctx.resume();
    const now = audio.ctx.currentTime;
    audio.master.gain.cancelScheduledValues(now);
    audio.master.gain.setTargetAtTime(soundOn ? 0.13 : 0, now, 0.18);
  }
}

function updateShepard(dt, velocityNorm) {
  if (!audio || !soundOn) return;
  // Falling (velocityNorm > 0) drifts pitch endlessly down; rising drifts endlessly up.
  shepardPhase = ((shepardPhase - velocityNorm * dt * 0.14) % SHEPARD_OCTAVES + SHEPARD_OCTAVES) % SHEPARD_OCTAVES;
  const now = audio.ctx.currentTime;
  for (let i = 0; i < SHEPARD_OCTAVES; i++) {
    const pos = (shepardPhase + i) % SHEPARD_OCTAVES;
    const freq = SHEPARD_BASE_HZ * Math.pow(2, pos);
    const env = 0.5 * (1 - Math.cos((2 * Math.PI * pos) / SHEPARD_OCTAVES));
    audio.voices[i].osc.frequency.setTargetAtTime(freq, now, 0.04);
    audio.voices[i].gain.gain.setTargetAtTime(env / SHEPARD_OCTAVES, now, 0.04);
  }
}

// ---------- Shaft collision boxes (exact match to build_shaft.py) ----------
// Used in Explore mode so the player can fly around stairs and walk on any of the
// 6 cardinal orientations (top, underside, and all four walls).
const SHAFT_HALF = 7.0;
const SHAFT_BAND = 2.0;
const SHAFT_WALL = SHAFT_HALF + SHAFT_BAND / 2; // 8.0 m inner wall face
const SHAFT_STEP = 0.5;
const SHAFT_SLAB = 1.0;
const moduleBoxes = (() => {
  const boxes = [];
  const run = 2 * SHAFT_HALF - SHAFT_BAND;
  const nSteps = Math.round(run / SHAFT_STEP);
  const tread = run / nSteps;
  let sx = -SHAFT_HALF, sy = SHAFT_HALF, ux = 1, uy = 0;
  const pushBlenderBox = (cx, cy, bx, by, z0, z1) => {
    // Blender (x, y, z) -> Three.js (x, z, -y)
    boxes.push({
      minX: cx - bx / 2,
      maxX: cx + bx / 2,
      minY: z0,
      maxY: z1,
      minZ: -(cy + by / 2),
      maxZ: -(cy - by / 2),
    });
  };
  for (let arm = 0; arm < 4; arm++) {
    pushBlenderBox(sx, sy, SHAFT_BAND, SHAFT_BAND, -SHAFT_SLAB, 0);
    for (let j = 0; j < nSteps; j++) {
      const dist = SHAFT_BAND / 2 + tread * (j + 0.5);
      const cx = sx + ux * dist;
      const cy = sy + uy * dist;
      const bx = Math.abs(ux) * tread + Math.abs(uy) * SHAFT_BAND;
      const by = Math.abs(uy) * tread + Math.abs(ux) * SHAFT_BAND;
      const zTop = -(j + 1) * SHAFT_STEP;
      pushBlenderBox(cx, cy, bx, by, zTop - SHAFT_SLAB, zTop);
    }
    [sx, sy] = [sy, -sx];
    [ux, uy] = [uy, -ux];
  }
  return boxes;
})();

// ---------- Viewing & Explore modes ----------
const FLIGHT_LABELS = { down: "Side 1", up: "Side 2", tide: "Tide", hover: "Still" };
const SPIN_MODES = [1, -1, 0];
const GRAVITIES = [
  null,                         // 0: Float (Zero-G)
  new THREE.Vector3(0, -1, 0),  // 1: orange side (-Y)
  new THREE.Vector3(0, 1, 0),   // 2: teal side (+Y)
  new THREE.Vector3(-1, 0, 0),  // 3: wall 3
  new THREE.Vector3(1, 0, 0),   // 4: wall 4
  new THREE.Vector3(0, 0, -1),  // 5: wall 5
  new THREE.Vector3(0, 0, 1),   // 6: wall 6
];

const state = {
  mode: "drift",
  flight: "down",
  lastFlight: "down",
  spinDir: 1,
  spinAngle: 0,
  speed: 1,
  t: 0,
  tideT: 0,
  fall: 0,
  gravity: 0,
  lastGravity: 1,
};

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const qDown = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const qSpin = new THREE.Quaternion();
const qLook = qDown.clone(); // camera orientation (relative to shaft spin in Drift; world-relative in Explore)
const qDeltaY = new THREE.Quaternion();
const qDeltaX = new THREE.Quaternion();
const qDeltaZ = new THREE.Quaternion();
const DRAG_SENS = 0.004;

// Explore player physics state
const PLAYER_R = 0.45;   // ball-like collision radius: keeps eye ~0.45 m clear of every surface
const EYE_HEIGHT = 0.35; // gentle desktop offset above ball center; VR uses ball center directly
const HEAD_R = 0.26;     // minimum eye clearance so neither VR leaning nor ceilings can clip textures
const STEP_UP = 0.58;    // smooth step-up over 0.5 m monumental steps in any gravity
const GRAV_ACCEL = 11.0;
const WALK_SPEED = 5.0;
const FLY_SPEED = 6.5;
const JUMP_SPEED = 5.8;

const player = {
  pos: new THREE.Vector3(0, -H / 2, 0),
  vel: new THREE.Vector3(),
  grounded: false,
  eyeOff: 0,
  up: new THREE.Vector3(0, 1, 0),
  // Smooth gravity-flip slerp (used for both Desktop qLook and VR rig.quaternion)
  flipT: 1,
  flipDur: 0.55,
  flipFrom: new THREE.Quaternion(),
  flipTo: new THREE.Quaternion(),
  // VR glide-to-target when pulling right trigger on a surface
  glideActive: false,
  glideFrom: new THREE.Vector3(),
  glideTo: new THREE.Vector3(),
  // Riding a moving ball (flat index into ballLivePos, or null)
  riding: null,
  vrQuat: new THREE.Quaternion(),
  vrSnapReady: true,
  vrBtn: { leftTrigger: false, leftMode: false, rightB: false },
  vrStartAt: 0,
};

// ---------- 3D Aim Reticle & VR Laser (visible in Explore mode) ----------
const reticleMat = new THREE.MeshBasicMaterial({
  color: 0xe8ffff,
  transparent: true,
  opacity: 0.9,
  side: THREE.DoubleSide,
});
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.21, 32), reticleMat);
reticle.visible = false;
scene.add(reticle);

const vrRayPositions = new Float32Array(6);
const vrRayGeo = new THREE.BufferGeometry();
vrRayGeo.setAttribute("position", new THREE.BufferAttribute(vrRayPositions, 3));
const vrRayMat = new THREE.LineBasicMaterial({ color: 0xe8ffff, transparent: true, opacity: 0.55 });
const vrRayLine = new THREE.Line(vrRayGeo, vrRayMat);
vrRayLine.frustumCulled = false;
vrRayLine.visible = false;
scene.add(vrRayLine);

const vrHands = { left: null, right: null };
let lastAimHit = null;
let desktopAiming = false;
const mouseNdc = new THREE.Vector2(0, 0);
const desktopRaycaster = new THREE.Raycaster();

function setDesktopAiming(on) {
  desktopAiming = on;
  renderer.domElement.classList.toggle("aiming", on);
  buttons.flip.setAttribute("aria-pressed", on);
  if (!on && !renderer.xr.isPresenting) {
    reticle.visible = false;
    lastAimHit = null;
  }
}

// ---------- 3D VR Wrist Menu (attached to left controller, clicked with right laser) ----------
const VR_MENU_W = 512;
const VR_MENU_H = 340;
const vrMenuCanvas = document.createElement("canvas");
vrMenuCanvas.width = VR_MENU_W;
vrMenuCanvas.height = VR_MENU_H;
const vrMenuCtx = vrMenuCanvas.getContext("2d");
const vrMenuTex = new THREE.CanvasTexture(vrMenuCanvas);
vrMenuTex.colorSpace = THREE.SRGBColorSpace;
const vrMenuMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.212),
  new THREE.MeshBasicMaterial({ map: vrMenuTex, transparent: true, side: THREE.DoubleSide }),
);
vrMenuMesh.position.set(0, 0.08, -0.06);
vrMenuMesh.rotation.set(-0.55, 0.12, 0);
vrMenuMesh.visible = false;

let vrMenuOpen = true;
let vrMenuHover = null;
let vrMenuButtons = [];
const vrRaycaster = new THREE.Raycaster();

function buildVRMenuLayout() {
  const btns = [];
  const row = (y, h, items) => {
    const pad = 16, gap = 10;
    const w = (VR_MENU_W - pad * 2 - gap * (items.length - 1)) / items.length;
    items.forEach((it, idx) => {
      btns.push({ x: pad + idx * (w + gap), y, w, h, ...it });
    });
  };
  // Row 1: Mode switcher (Drift / Explore)
  row(52, 54, [
    { id: "mode:drift", label: "Drift", active: state.mode === "drift" },
    { id: "mode:explore", label: "Explore", active: state.mode === "explore" },
  ]);
  // Row 2: Context controls (Flight in Drift, Gravity 0-6 in Explore)
  if (state.mode === "drift") {
    row(120, 56, [
      { id: "flight:down", label: "Side 1", dot: "#ff6a10", active: state.flight === "down" },
      { id: "flight:up", label: "Side 2", dot: "#14e8f5", active: state.flight === "up" },
      { id: "flight:tide", label: "Tide", active: state.flight === "tide" },
      { id: "flight:hover", label: "Still", active: state.flight === "hover" },
    ]);
  } else {
    row(120, 56, [
      { id: "grav:0", label: "0", sub: "Float", active: state.gravity === 0 },
      { id: "grav:1", label: "1", dot: "#ff6a10", active: state.gravity === 1 },
      { id: "grav:2", label: "2", dot: "#14e8f5", active: state.gravity === 2 },
      { id: "grav:3", label: "3", dot: "#9ee0bc", active: state.gravity === 3 },
      { id: "grav:4", label: "4", dot: "#eab2c2", active: state.gravity === 4 },
      { id: "grav:5", label: "5", dot: "#edd8a8", active: state.gravity === 5 },
      { id: "grav:6", label: "6", dot: "#9ecdf0", active: state.gravity === 6 },
    ]);
  }
  // Row 3: Hijack (Explore) / Sound & Speed
  if (state.mode === "explore") {
    row(192, 54, [
      { id: "hijack", label: hijack.phase === "active" ? "Release" : "Hijack", active: hijack.phase === "active" },
      { id: "sound", label: soundOn ? "Sound On" : "Sound Off", active: soundOn },
      { id: "speed:0.5", label: "0.5×", active: Math.abs(state.speed - 0.5) < 0.05 },
      { id: "speed:1", label: "1×", active: Math.abs(state.speed - 1) < 0.05 },
    ]);
  } else {
    row(192, 54, [
      { id: "sound", label: soundOn ? "Sound: On" : "Sound: Off", active: soundOn },
      { id: "speed:0.5", label: "0.5×", active: Math.abs(state.speed - 0.5) < 0.05 },
      { id: "speed:1", label: "1×", active: Math.abs(state.speed - 1) < 0.05 },
      { id: "speed:1.5", label: "1.5×", active: Math.abs(state.speed - 1.5) < 0.05 },
    ]);
  }
  vrMenuButtons = btns;
}

function drawVRMenu() {
  buildVRMenuLayout();
  const c = vrMenuCtx;
  c.clearRect(0, 0, VR_MENU_W, VR_MENU_H);

  // Panel background
  c.fillStyle = "rgba(0, 18, 22, 0.9)";
  c.strokeStyle = "rgba(150, 225, 225, 0.45)";
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(4, 4, VR_MENU_W - 8, VR_MENU_H - 8, 20);
  c.fill();
  c.stroke();

  // Header status
  c.fillStyle = "rgba(225, 248, 248, 0.78)";
  c.font = "600 20px -apple-system, system-ui, sans-serif";
  c.textAlign = "left";
  c.textBaseline = "middle";
  const statusTxt =
    state.mode === "drift"
      ? `DRIFT · ${FLIGHT_LABELS[state.flight].toUpperCase()}`
      : state.gravity === 0
        ? "EXPLORE · ZERO-G FLOAT"
        : `EXPLORE · GRAVITY ${state.gravity}`;
  c.fillText(statusTxt, 20, 28);

  // Buttons
  for (const b of vrMenuButtons) {
    const hovered = vrMenuHover === b.id;
    c.fillStyle = hovered
      ? "rgba(20, 232, 245, 0.34)"
      : b.active
        ? "rgba(150, 225, 225, 0.24)"
        : "rgba(255, 255, 255, 0.06)";
    c.strokeStyle = hovered
      ? "rgba(20, 232, 245, 0.95)"
      : b.active
        ? "rgba(170, 235, 235, 0.65)"
        : "rgba(150, 220, 220, 0.25)";
    c.lineWidth = hovered ? 3 : 2;
    c.beginPath();
    c.roundRect(b.x, b.y, b.w, b.h, 12);
    c.fill();
    c.stroke();

    c.fillStyle = "#e8fafa";
    c.font = "600 22px -apple-system, system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    const ty = b.sub ? b.y + b.h * 0.38 : b.y + b.h * 0.5;
    c.fillText(b.label, b.x + b.w / 2 - (b.dot ? 7 : 0), ty);
    if (b.sub) {
      c.fillStyle = "rgba(225, 245, 245, 0.65)";
      c.font = "500 13px -apple-system, system-ui, sans-serif";
      c.fillText(b.sub, b.x + b.w / 2, b.y + b.h * 0.74);
    }
    if (b.dot) {
      c.fillStyle = b.dot;
      c.beginPath();
      c.arc(b.x + b.w - 14, b.y + b.h / 2, 6, 0, Math.PI * 2);
      c.fill();
    }
  }

  // Footer hint
  c.fillStyle = "rgba(200, 235, 235, 0.62)";
  c.font = "500 16px -apple-system, system-ui, sans-serif";
  c.textAlign = "center";
  c.fillText("Aim + R-Trigger: click menu or stick to surface", VR_MENU_W / 2, 276);
  c.fillText("L-Stick: move · R-Stick: turn · L-Y: hide menu", VR_MENU_W / 2, 304);

  vrMenuTex.needsUpdate = true;
}

function handleVRMenuClick(id) {
  if (id === "mode:drift") {
    setMode("drift");
    setFlight("hover");
    setSpin(0);
  } else if (id === "mode:explore") {
    setMode("explore");
    setGravity(0);
  } else if (id.startsWith("flight:")) {
    setFlight(id.slice(7));
  } else if (id.startsWith("grav:")) {
    setGravity(Number(id.slice(5)));
  } else if (id === "hijack") {
    triggerHijack();
  } else if (id === "sound") {
    toggleSound();
  } else if (id.startsWith("speed:")) {
    state.speed = Number(id.slice(6));
    speedInput.value = String(state.speed);
    syncButtons();
  }
  drawVRMenu();
}

function normalToGravityIndex(nx, ny, nz) {
  // Gravity pulls INTO the surface (opposite its outward normal).
  if (ny > 0.5) return 1;  // top face -> gravity -Y (orange)
  if (ny < -0.5) return 2; // underside -> gravity +Y (teal)
  if (nx > 0.5) return 3;  // face pointing +X -> gravity -X
  if (nx < -0.5) return 4; // face pointing -X -> gravity +X
  if (nz > 0.5) return 5;  // face pointing +Z -> gravity -Z
  return 6;                // face pointing -Z -> gravity +Z
}

function gravityReticleColor(idx) {
  if (idx === 1) return 0xff6a10; // orange
  if (idx === 2) return 0x14e8f5; // teal
  if (idx === 3) return 0x9ee0bc; // pale sage (-X)
  if (idx === 4) return 0xeab2c2; // dusty blush (+X)
  if (idx === 5) return 0xedd8a8; // warm ivory (-Z)
  if (idx === 6) return 0x9ecdf0; // cool ice-slate (+Z)
  return 0xe8ffff;
}

function raycastShaft(ox, oy, oz, dx, dy, dz, maxDist = 40) {
  let bestT = maxDist;
  let bnx = 0, bny = 0, bnz = 0;
  let hit = false;

  // 4 inner shaft walls at +/- SHAFT_WALL
  if (Math.abs(dx) > 1e-6) {
    const t1 = (-SHAFT_WALL - ox) / dx;
    if (t1 > 0.15 && t1 < bestT) { bestT = t1; bnx = 1; bny = 0; bnz = 0; hit = true; }
    const t2 = (SHAFT_WALL - ox) / dx;
    if (t2 > 0.15 && t2 < bestT) { bestT = t2; bnx = -1; bny = 0; bnz = 0; hit = true; }
  }
  if (Math.abs(dz) > 1e-6) {
    const t3 = (-SHAFT_WALL - oz) / dz;
    if (t3 > 0.15 && t3 < bestT) { bestT = t3; bnx = 0; bny = 0; bnz = 1; hit = true; }
    const t4 = (SHAFT_WALL - oz) / dz;
    if (t4 > 0.15 && t4 < bestT) { bestT = t4; bnx = 0; bny = 0; bnz = -1; hit = true; }
  }

  // Stair & landing AABBs across nearby modules
  const invX = Math.abs(dx) > 1e-8 ? 1 / dx : 1e8;
  const invY = Math.abs(dy) > 1e-8 ? 1 / dy : 1e8;
  const invZ = Math.abs(dz) > 1e-8 ? 1 / dz : 1e8;

  const baseK = -Math.round(oy / H);
  for (let dk = -2; dk <= 2; dk++) {
    const offY = -(baseK + dk) * H;
    for (let i = 0; i < moduleBoxes.length; i++) {
      const b = moduleBoxes[i];
      const minY = b.minY + offY, maxY = b.maxY + offY;

      let tx1 = (b.minX - ox) * invX, tx2 = (b.maxX - ox) * invX;
      let tmin = Math.min(tx1, tx2), tmax = Math.max(tx1, tx2);
      let nx = tx1 < tx2 ? -1 : 1, ny = 0, nz = 0;

      let ty1 = (minY - oy) * invY, ty2 = (maxY - oy) * invY;
      const tyMin = Math.min(ty1, ty2), tyMax = Math.max(ty1, ty2);
      if (tyMin > tmin) { tmin = tyMin; nx = 0; ny = ty1 < ty2 ? -1 : 1; nz = 0; }
      tmax = Math.min(tmax, tyMax);
      if (tmax < tmin) continue;

      let tz1 = (b.minZ - oz) * invZ, tz2 = (b.maxZ - oz) * invZ;
      const tzMin = Math.min(tz1, tz2), tzMax = Math.max(tz1, tz2);
      if (tzMin > tmin) { tmin = tzMin; nx = 0; ny = 0; nz = tz1 < tz2 ? -1 : 1; }
      tmax = Math.min(tmax, tzMax);

      if (tmax >= Math.max(0.15, tmin) && tmin > 0.15 && tmin < bestT) {
        bestT = tmin;
        bnx = nx; bny = ny; bnz = nz;
        hit = true;
      }
    }
  }

  if (!hit) return null;
  return {
    dist: bestT,
    px: ox + dx * bestT,
    py: oy + dy * bestT,
    pz: oz + dz * bestT,
    nx: bnx, ny: bny, nz: bnz,
    gravIdx: normalToGravityIndex(bnx, bny, bnz),
  };
}

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _rayQ = new THREE.Quaternion();
const _hitNorm = new THREE.Vector3();

function updateAimReticle(inVR) {
  const ctrl = inVR ? vrHands.right : null;
  let menuHitDist = null;
  let newHover = null;

  // Check if the right VR controller laser is pointing at the 3D left-hand menu.
  if (inVR && ctrl && vrMenuMesh.visible) {
    ctrl.getWorldPosition(_rayOrigin);
    ctrl.getWorldQuaternion(_rayQ);
    _rayDir.set(0, 0, -1).applyQuaternion(_rayQ).normalize();
    vrRaycaster.set(_rayOrigin, _rayDir);
    vrRaycaster.far = 3;
    const hits = vrRaycaster.intersectObject(vrMenuMesh, false);
    if (hits.length > 0 && hits[0].uv) {
      menuHitDist = hits[0].distance;
      const cx = hits[0].uv.x * VR_MENU_W;
      const cy = (1 - hits[0].uv.y) * VR_MENU_H;
      for (const b of vrMenuButtons) {
        if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
          newHover = b.id;
          break;
        }
      }
    }
  }
  if (newHover !== vrMenuHover) {
    vrMenuHover = newHover;
    drawVRMenu();
  }

  // If pointing at the VR menu, draw the laser straight to the menu and hide the shaft ring.
  if (menuHitDist !== null && ctrl) {
    reticle.visible = false;
    lastAimHit = null;
    vrRayMat.color.setHex(0x14e8f5);
    vrRayPositions[0] = _rayOrigin.x;
    vrRayPositions[1] = _rayOrigin.y;
    vrRayPositions[2] = _rayOrigin.z;
    vrRayPositions[3] = _rayOrigin.x + _rayDir.x * menuHitDist;
    vrRayPositions[4] = _rayOrigin.y + _rayDir.y * menuHitDist;
    vrRayPositions[5] = _rayOrigin.z + _rayDir.z * menuHitDist;
    vrRayGeo.attributes.position.needsUpdate = true;
    vrRayLine.visible = true;
    return;
  }

  if (state.mode !== "explore") {
    reticle.visible = false;
    lastAimHit = null;
    // In VR Drift mode, still show a short subtle laser when the wrist menu is open so you can aim at it.
    if (ctrl && vrMenuMesh.visible) {
      ctrl.getWorldPosition(_rayOrigin);
      ctrl.getWorldQuaternion(_rayQ);
      _rayDir.set(0, 0, -1).applyQuaternion(_rayQ).normalize();
      vrRayMat.color.setHex(0xe8ffff);
      vrRayPositions[0] = _rayOrigin.x;
      vrRayPositions[1] = _rayOrigin.y;
      vrRayPositions[2] = _rayOrigin.z;
      vrRayPositions[3] = _rayOrigin.x + _rayDir.x * 1.2;
      vrRayPositions[4] = _rayOrigin.y + _rayDir.y * 1.2;
      vrRayPositions[5] = _rayOrigin.z + _rayDir.z * 1.2;
      vrRayGeo.attributes.position.needsUpdate = true;
      vrRayLine.visible = true;
    } else {
      vrRayLine.visible = false;
    }
    return;
  }

  if (ctrl) {
    ctrl.getWorldPosition(_rayOrigin);
    ctrl.getWorldQuaternion(_rayQ);
    _rayDir.set(0, 0, -1).applyQuaternion(_rayQ).normalize();
  } else if (desktopAiming) {
    desktopRaycaster.setFromCamera(mouseNdc, camera);
    _rayOrigin.copy(desktopRaycaster.ray.origin);
    _rayDir.copy(desktopRaycaster.ray.direction);
  } else {
    reticle.visible = false;
    vrRayLine.visible = false;
    lastAimHit = null;
    return;
  }

  let hit = raycastShaft(_rayOrigin.x, _rayOrigin.y, _rayOrigin.z, _rayDir.x, _rayDir.y, _rayDir.z);

  // Also test moving balls (generous capture radius so catching a ball is fun and reliable)
  const hitBallR = BALL_R * 2.3;
  const hitBallR2 = hitBallR * hitBallR;
  let bestBallT = hit ? hit.dist : 36;
  let ballHit = null;
  for (let i = 0; i < totalBallCount; i++) {
    if (i === player.riding) continue;
    const bp = ballLivePos[i];
    const ex = bp.x - _rayOrigin.x, ey = bp.y - _rayOrigin.y, ez = bp.z - _rayOrigin.z;
    const proj = ex * _rayDir.x + ey * _rayDir.y + ez * _rayDir.z;
    if (proj < 0.25 || proj > bestBallT) continue;
    const d2 = ex * ex + ey * ey + ez * ez - proj * proj;
    if (d2 <= hitBallR2) {
      bestBallT = proj;
      ballHit = {
        kind: "ball",
        ballIdx: i,
        dist: proj,
        px: bp.x, py: bp.y, pz: bp.z,
        color: ballMeta[i].color,
      };
    }
  }
  if (ballHit) hit = ballHit;
  lastAimHit = hit;

  if (hit) {
    if (hit.kind === "ball") {
      const col = hit.color === "orange" ? 0xff6a10 : 0x14e8f5;
      reticleMat.color.setHex(col);
      vrRayMat.color.setHex(col);
      reticle.position.set(hit.px, hit.py, hit.pz);
      reticle.quaternion.copy(camera.getWorldQuaternion(_rayQ));
      reticle.scale.setScalar(1.35 + 0.15 * Math.sin(performance.now() * 0.012));
      reticle.visible = true;
    } else {
      const col = gravityReticleColor(hit.gravIdx);
      reticleMat.color.setHex(col);
      vrRayMat.color.setHex(col);
      _hitNorm.set(hit.nx, hit.ny, hit.nz);
      reticle.position.set(hit.px + hit.nx * 0.025, hit.py + hit.ny * 0.025, hit.pz + hit.nz * 0.025);
      reticle.quaternion.setFromUnitVectors(Z, _hitNorm);
      const scale = THREE.MathUtils.clamp(hit.dist * 0.09, 0.45, 2.2);
      reticle.scale.setScalar(scale);
      reticle.visible = true;
    }
  } else {
    reticle.visible = false;
  }

  if (ctrl) {
    const len = hit ? hit.dist : 14;
    vrRayPositions[0] = _rayOrigin.x;
    vrRayPositions[1] = _rayOrigin.y;
    vrRayPositions[2] = _rayOrigin.z;
    vrRayPositions[3] = _rayOrigin.x + _rayDir.x * len;
    vrRayPositions[4] = _rayOrigin.y + _rayDir.y * len;
    vrRayPositions[5] = _rayOrigin.z + _rayDir.z * len;
    vrRayGeo.attributes.position.needsUpdate = true;
    vrRayLine.visible = true;
  } else {
    vrRayLine.visible = false;
  }
}

const vignetteEl = document.getElementById("vignette");
const keys = new Set();

const buttons = {
  mode: document.getElementById("mode"),
  flight: document.getElementById("flight-btn"),
  flightIco: document.getElementById("flight-ico"),
  spin: document.getElementById("spin-btn"),
  spinIco: document.getElementById("spin-ico"),
  grav: document.getElementById("grav-btn"),
  gravLabel: document.getElementById("grav-label"),
  flip: document.getElementById("flip-btn"),
  hijack: document.getElementById("hijack-btn"),
  speed: document.getElementById("speed-btn"),
  speedLabel: document.getElementById("speed-label"),
  speedVal: document.getElementById("speed-val"),
  sound: document.getElementById("sound"),
  soundOff: document.getElementById("sound-ico-off"),
  soundOn: document.getElementById("sound-ico-on"),
  reset: document.getElementById("reset"),
};
const menus = {
  flight: { btn: buttons.flight, el: document.getElementById("flight-menu") },
  spin: { btn: buttons.spin, el: document.getElementById("spin-menu") },
  grav: { btn: buttons.grav, el: document.getElementById("grav-menu") },
  speed: { btn: buttons.speed, el: document.getElementById("speed-menu") },
};
let openMenu = null;
function closeMenus() {
  for (const m of Object.values(menus)) {
    m.el.hidden = true;
    m.btn.setAttribute("aria-expanded", "false");
  }
  openMenu = null;
}
function toggleMenu(key) {
  const wasOpen = openMenu === key;
  closeMenus();
  if (!wasOpen) {
    menus[key].el.hidden = false;
    menus[key].btn.setAttribute("aria-expanded", "true");
    openMenu = key;
  }
}

function syncButtons() {
  document.body.dataset.mode = state.mode;
  buttons.mode.setAttribute("aria-pressed", state.mode === "explore");
  buttons.mode.textContent = state.mode === "explore" ? "Explore" : "Drift";

  buttons.flight.setAttribute("aria-pressed", state.flight !== "hover");
  for (const opt of menus.flight.el.querySelectorAll(".menu-opt")) {
    const active = opt.dataset.flight === state.flight;
    opt.setAttribute("aria-checked", active);
    if (active) buttons.flightIco.innerHTML = opt.querySelector("svg").outerHTML;
  }

  buttons.spin.setAttribute("aria-pressed", state.spinDir !== 0);
  for (const opt of menus.spin.el.querySelectorAll(".menu-opt")) {
    const active = Number(opt.dataset.spin) === state.spinDir;
    opt.setAttribute("aria-checked", active);
    if (active) buttons.spinIco.innerHTML = opt.querySelector("svg").outerHTML;
  }

  buttons.grav.setAttribute("aria-pressed", state.gravity !== 0);
  buttons.gravLabel.textContent =
    player.riding !== null
      ? "Riding ball"
      : state.gravity === 0
        ? "0 · Float"
        : `Gravity ${state.gravity}`;
  for (const opt of menus.grav.el.querySelectorAll(".menu-opt")) {
    opt.setAttribute("aria-checked", player.riding === null && Number(opt.dataset.grav) === state.gravity);
  }
  buttons.hijack.setAttribute("aria-pressed", hijack.phase === "active");
  buttons.hijack.textContent = hijack.phase === "active" ? "Release" : "Hijack";

  const s = state.speed;
  buttons.speedLabel.textContent = `${Number.isInteger(s) ? s : s.toFixed(1)}×`;
  buttons.speedVal.textContent = `${s.toFixed(2).replace(/0$/, "")}×`;
  buttons.speed.setAttribute("aria-pressed", s !== 1);
}

function setFlight(next) {
  if (next !== "hover") state.lastFlight = next;
  state.flight = next;
  syncButtons();
}
function setSpin(dir) {
  state.spinDir = dir;
  syncButtons();
}
function resetDriftShot() {
  qLook.copy(qDown);
  state.spinAngle = (state.t / loopSeconds) * (Math.PI / 2);
  state.spinDir = 1;
  state.flight = "down";
  state.lastFlight = "down";
  closeMenus();
  syncButtons();
}

const _curUp = new THREE.Vector3();
const _targetUp = new THREE.Vector3();
const _alignQ = new THREE.Quaternion();
const _rightAxis = new THREE.Vector3();

function setGravity(idx, glideTarget = null) {
  player.riding = null;
  const sameGrav = idx === state.gravity;
  if (sameGrav && !glideTarget) return;
  if (idx !== 0) state.lastGravity = idx;
  state.gravity = idx;
  player.grounded = false;
  player.glideActive = false;

  if (idx !== 0) {
    _targetUp.copy(GRAVITIES[idx]).negate();
    const inVR = renderer.xr.isPresenting;
    const baseQ = inVR ? player.vrQuat : qLook;
    _curUp.set(0, 1, 0).applyQuaternion(baseQ);
    const dot = _curUp.dot(_targetUp);
    if (dot < -0.999) {
      // Exact 180-degree flip: somersault cleanly around local right axis.
      _rightAxis.set(1, 0, 0).applyQuaternion(baseQ).normalize();
      _alignQ.setFromAxisAngle(_rightAxis, Math.PI);
    } else {
      _alignQ.setFromUnitVectors(_curUp, _targetUp);
    }
    player.flipFrom.copy(baseQ);
    player.flipTo.copy(_alignQ).multiply(baseQ).normalize();
    player.up.copy(_targetUp);

    if (glideTarget) {
      const dist = player.pos.distanceTo(glideTarget);
      player.flipDur = THREE.MathUtils.clamp(dist / 14, 0.45, 1.1);
      player.glideFrom.copy(player.pos);
      player.glideTo.copy(glideTarget);
      player.glideActive = true;
      player.vel.set(0, 0, 0);
    } else {
      player.flipDur = 0.55;
    }
    player.flipT = 0;
    vignetteEl.classList.add("on");
  }
  syncButtons();
}

const _fwd = new THREE.Vector3();
const _glideTarget = new THREE.Vector3();
function aimFlipGravity() {
  if (state.mode !== "explore") setMode("explore");
  // If aiming at a moving ball, hop into that ball's POV!
  if (lastAimHit && lastAimHit.kind === "ball") {
    player.riding = lastAimHit.ballIdx;
    player.glideActive = false;
    player.flipT = 1;
    player.vel.set(0, 0, 0);
    if (!renderer.xr.isPresenting) setDesktopAiming(false);
    syncButtons();
    drawVRMenu();
    return;
  }
  // Otherwise glide directly to the exact surface the 3D reticle is sitting on.
  if (lastAimHit) {
    _glideTarget.set(
      lastAimHit.px + lastAimHit.nx * (PLAYER_R + 0.04),
      lastAimHit.py + lastAimHit.ny * (PLAYER_R + 0.04),
      lastAimHit.pz + lastAimHit.nz * (PLAYER_R + 0.04),
    );
    setGravity(lastAimHit.gravIdx, _glideTarget);
    if (!renderer.xr.isPresenting) setDesktopAiming(false);
    return;
  }
  const ctrl = renderer.xr.isPresenting ? vrHands.right : null;
  if (ctrl) {
    ctrl.getWorldQuaternion(_rayQ);
    _fwd.set(0, 0, -1).applyQuaternion(_rayQ).normalize();
  } else {
    camera.getWorldDirection(_fwd);
  }
  let best = 1;
  let bestDot = -2;
  for (let i = 1; i <= 6; i++) {
    const d = _fwd.dot(GRAVITIES[i]);
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  setGravity(best);
}

function setMode(mode) {
  if (mode === state.mode) return;
  if (mode === "explore") {
    // Carry the exact current view and vertical position seamlessly into Explore.
    qSpin.setFromAxisAngle(Y, state.spinAngle);
    qLook.premultiply(qSpin).normalize();
    player.pos.set(0, -(((state.fall % H4) + H4) % H4), 0);
    player.vel.set(0, 0, 0);
    player.grounded = false;
    player.eyeOff = 0;
    player.flipT = 1;
    player.vrQuat.identity();
    state.gravity = 0;
  } else {
    // Return to Drift from the current vertical position and view.
    state.fall = -player.pos.y;
    state.spinAngle = 0;
    rig.quaternion.identity();
    vignetteEl.classList.remove("on");
  }
  state.mode = mode;
  player.riding = null;
  setDesktopAiming(false);
  closeMenus();
  syncButtons();
}

buttons.mode.onclick = () => setMode(state.mode === "drift" ? "explore" : "drift");
buttons.reset.onclick = () => resetDriftShot();
buttons.flip.onclick = () => setDesktopAiming(!desktopAiming);
buttons.hijack.onclick = () => triggerHijack();
buttons.flight.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("flight");
};
buttons.spin.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("spin");
};
buttons.grav.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("grav");
};
buttons.speed.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("speed");
};
menus.flight.el.addEventListener("click", (e) => {
  const opt = e.target.closest(".menu-opt");
  if (!opt) return;
  setFlight(opt.dataset.flight);
  closeMenus();
});
menus.spin.el.addEventListener("click", (e) => {
  const opt = e.target.closest(".menu-opt");
  if (!opt) return;
  setSpin(Number(opt.dataset.spin));
  closeMenus();
});
menus.grav.el.addEventListener("click", (e) => {
  const opt = e.target.closest(".menu-opt");
  if (!opt) return;
  setGravity(Number(opt.dataset.grav));
  closeMenus();
});
addEventListener("pointerdown", (e) => {
  if (openMenu && !e.target.closest(".menu-wrap")) closeMenus();
});
buttons.sound.onclick = () => toggleSound();
syncButtons();

const speedInput = document.getElementById("speed");
speedInput.oninput = () => {
  state.speed = Number(speedInput.value);
  syncButtons();
};

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (e.key === "Escape" && (openMenu || desktopAiming)) {
    closeMenus();
    setDesktopAiming(false);
  }
  else if (e.key === "Tab") setMode(state.mode === "drift" ? "explore" : "drift");
  else if (k === "m") toggleSound();
  else if (state.mode === "drift") {
    if (e.key === " ") setFlight(state.flight === "hover" ? state.lastFlight : "hover");
    else if (k === "f") resetDriftShot();
    else if (k === "r") setSpin(SPIN_MODES[(SPIN_MODES.indexOf(state.spinDir) + 1) % SPIN_MODES.length]);
    else if (k === "q" || k === "e") {
      qDeltaZ.setFromAxisAngle(Z, k === "q" ? 0.08 : -0.08);
      qLook.multiply(qDeltaZ).normalize();
    } else return;
  } else {
    // Explore mode shortcuts
    if (k === "g") setDesktopAiming(!desktopAiming);
    else if (k === "h") triggerHijack();
    else if (e.key >= "0" && e.key <= "6") setGravity(Number(e.key));
    else if (e.key === " " && state.gravity !== 0 && player.grounded) {
      player.vel.addScaledVector(player.up, JUMP_SPEED);
      player.grounded = false;
    } else if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "shift", "q", "e"].includes(k)) {
      // handled continuously in the loop
    } else return;
  }
  e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());

// Drag to look, always relative to the camera's own current axes (no fixed "up",
// no pitch clamp). Dragging left/right turns your head horizontally on screen;
// dragging up/down pitches endlessly over the top or bottom.
let drag = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
  if (desktopAiming && state.mode === "explore" && !renderer.xr.isPresenting) {
    mouseNdc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    updateAimReticle(false);
    aimFlipGravity();
    return;
  }
  drag = { x: e.clientX, y: e.clientY };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", (e) => {
  mouseNdc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (player.flipT >= 1) {
    if (state.mode === "explore" && state.gravity !== 0) {
      // In Walk mode: horizontal drag turns around your current "up", vertical pitches head.
      qDeltaY.setFromAxisAngle(player.up, dx * DRAG_SENS);
      qDeltaX.setFromAxisAngle(X, dy * DRAG_SENS);
      qLook.premultiply(qDeltaY).multiply(qDeltaX).normalize();
    } else {
      // Drift or Zero-G: pure gravity-free camera-local rotation.
      qDeltaY.setFromAxisAngle(Y, dx * DRAG_SENS);
      qDeltaX.setFromAxisAngle(X, dy * DRAG_SENS);
      qLook.multiply(qDeltaY).multiply(qDeltaX).normalize();
    }
  }
  drag = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", () => (drag = null));

// The controls start hidden and appear on pointer movement, staying visible while
// hovering the HUD or while a pop-up menu is open, then fading after 2.5s of stillness.
let idleTimer;
let hudHovered = false;
const scheduleHide = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!openMenu && !hudHovered) document.body.classList.add("idle");
  }, 2500);
};
const wake = () => {
  document.body.classList.remove("idle");
  scheduleHide();
};
hud.addEventListener("pointerenter", () => {
  hudHovered = true;
  document.body.classList.remove("idle");
  clearTimeout(idleTimer);
});
hud.addEventListener("pointerleave", () => {
  hudHovered = false;
  scheduleHide();
});
["pointermove", "pointerdown"].forEach((ev) => addEventListener(ev, wake));

// VR: only show the VR button when the browser actually supports immersive-vr.
if (navigator.xr?.isSessionSupported) {
  navigator.xr
    .isSessionSupported("immersive-vr")
    .then((ok) => {
      if (!ok) return;
      const vrButton = VRButton.createButton(renderer);
      vrButton.id = "vr";
      document.getElementById("vrslot").append(vrButton);
    })
    .catch(() => {});
}
const VR_FLIGHT_CYCLE = ["down", "up", "tide", "hover"];

renderer.xr.addEventListener("sessionstart", () => {
  // Start gently drifting along Side 1 (no forced spin) so the well feels alive right away.
  player.vrStartAt = performance.now();
  vrMenuOpen = true;
  setMode("drift");
  setFlight("down");
  setSpin(0);
  drawVRMenu();
  if (vrHands.left) {
    vrHands.left.add(vrMenuMesh);
    vrMenuMesh.visible = true;
  }
  if (audio && soundOn && audio.ctx.state === "suspended") audio.ctx.resume();
});
renderer.xr.addEventListener("sessionend", () => {
  vrHands.left = vrHands.right = null;
  vrRayLine.visible = false;
  vrMenuMesh.visible = false;
});

for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  ctrl.addEventListener("connected", (e) => {
    const hand = e.data?.handedness;
    if (hand === "left" || hand === "right") {
      vrHands[hand] = ctrl;
      if (hand === "left") {
        ctrl.add(vrMenuMesh);
        vrMenuMesh.visible = renderer.xr.isPresenting && vrMenuOpen;
        drawVRMenu();
      }
    }
  });
  ctrl.addEventListener("disconnected", () => {
    if (vrHands.left === ctrl) {
      vrHands.left = null;
      vrMenuMesh.visible = false;
    }
    if (vrHands.right === ctrl) vrHands.right = null;
  });
  ctrl.addEventListener("select", () => {
    // Ignore leftover trigger events from clicking Enter VR, and only act on the right controller.
    if (performance.now() - player.vrStartAt < 400) return;
    if (vrHands.left === ctrl) return;
    // Clicking a button on the 3D VR wrist menu takes priority (and counts as a trusted gesture for audio!).
    if (vrMenuHover) {
      handleVRMenuClick(vrMenuHover);
      return;
    }
    if (state.mode === "explore") {
      aimFlipGravity();
      drawVRMenu();
    } else {
      const next = VR_FLIGHT_CYCLE[(VR_FLIGHT_CYCLE.indexOf(state.flight) + 1) % VR_FLIGHT_CYCLE.length];
      setFlight(next);
      drawVRMenu();
    }
  });
  rig.add(ctrl);
}

function pollVRButtons() {
  const session = renderer.xr.getSession();
  if (!session) return { inFwd: 0, inRight: 0, jump: false };
  let inFwd = 0, inRight = 0, jump = false;
  const ready = performance.now() - player.vrStartAt >= 400;

  for (const src of session.inputSources) {
    const gp = src.gamepad;
    if (!gp) continue;
    const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0;
    const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;

    if (src.handedness === "left") {
      if (Math.abs(ax) > 0.15) inRight += ax;
      if (Math.abs(ay) > 0.15) inFwd -= ay;

      // Left Y button (5): show/hide the 3D wrist menu
      const yPressed = Boolean(gp.buttons[5]?.pressed);
      if (ready && yPressed && !player.vrBtn.leftY) {
        vrMenuOpen = !vrMenuOpen;
        vrMenuMesh.visible = vrMenuOpen;
      }
      player.vrBtn.leftY = yPressed;

      // Left X button (4) or Left Grip (1): toggle Drift <-> Explore
      const modePressed = Boolean(gp.buttons[4]?.pressed || gp.buttons[1]?.pressed);
      if (ready && modePressed && !player.vrBtn.leftMode) {
        if (state.mode === "drift") {
          setMode("explore");
          setGravity(0);
        } else {
          setMode("drift");
          setFlight("hover");
          setSpin(0);
        }
        drawVRMenu();
      }
      player.vrBtn.leftMode = modePressed;

      // Left Trigger (0) in Explore: toggle Float (0) <-> last gravity
      const trigPressed = Boolean(gp.buttons[0]?.pressed);
      if (ready && state.mode === "explore" && trigPressed && !player.vrBtn.leftTrigger) {
        setGravity(state.gravity === 0 ? state.lastGravity : 0);
        drawVRMenu();
      }
      player.vrBtn.leftTrigger = trigPressed;
    } else if (src.handedness === "right") {
      if (state.mode === "explore") {
        if (Math.abs(ax) > 0.65 && player.vrSnapReady) {
          qDeltaY.setFromAxisAngle(player.up, -Math.sign(ax) * (Math.PI / 6));
          player.vrQuat.premultiply(qDeltaY).normalize();
          player.vrSnapReady = false;
        } else if (Math.abs(ax) < 0.25) {
          player.vrSnapReady = true;
        }
        if (gp.buttons[4]?.pressed) jump = true;
      }

      // Right B button (5): toggle Shepard-tone sound inside VR
      const bPressed = Boolean(gp.buttons[5]?.pressed);
      if (ready && bPressed && !player.vrBtn.rightB) {
        toggleSound();
      }
      player.vrBtn.rightB = bPressed;
    }
  }
  return { inFwd, inRight, jump };
}

// ---------- Explore collision & movement solver ----------
const _closest = new THREE.Vector3();
const _diff = new THREE.Vector3();
const _move = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _testPos = new THREE.Vector3();

function hitsAnyBox(pos, r) {
  const limit = SHAFT_WALL - r;
  if (Math.abs(pos.x) > limit || Math.abs(pos.z) > limit) return true;
  const baseK = -Math.round(pos.y / H);
  for (let dk = -1; dk <= 1; dk++) {
    const dy = -(baseK + dk) * H;
    for (let i = 0; i < moduleBoxes.length; i++) {
      const b = moduleBoxes[i];
      const minY = b.minY + dy, maxY = b.maxY + dy;
      if (pos.y + r <= minY || pos.y - r >= maxY) continue;
      if (pos.x + r <= b.minX || pos.x - r >= b.maxX) continue;
      if (pos.z + r <= b.minZ || pos.z - r >= b.maxZ) continue;
      const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
      const cy = Math.max(minY, Math.min(pos.y, maxY));
      const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
      const dx = pos.x - cx, ddy = pos.y - cy, dz = pos.z - cz;
      if (dx * dx + ddy * ddy + dz * dz < r * r) return true;
    }
  }
  return false;
}

function resolveCollisions(gravDir) {
  const r = PLAYER_R;
  const limit = SHAFT_WALL - r;
  player.grounded = false;

  // Outer shaft walls
  if (player.pos.x < -limit) {
    player.pos.x = -limit;
    if (player.vel.x < 0) player.vel.x = 0;
    if (gravDir && gravDir.x < -0.5) player.grounded = true;
  } else if (player.pos.x > limit) {
    player.pos.x = limit;
    if (player.vel.x > 0) player.vel.x = 0;
    if (gravDir && gravDir.x > 0.5) player.grounded = true;
  }
  if (player.pos.z < -limit) {
    player.pos.z = -limit;
    if (player.vel.z < 0) player.vel.z = 0;
    if (gravDir && gravDir.z < -0.5) player.grounded = true;
  } else if (player.pos.z > limit) {
    player.pos.z = limit;
    if (player.vel.z > 0) player.vel.z = 0;
    if (gravDir && gravDir.z > 0.5) player.grounded = true;
  }

  // Stair & landing AABBs across nearby modules
  const baseK = -Math.round(player.pos.y / H);
  for (let pass = 0; pass < 2; pass++) {
    for (let dk = -1; dk <= 1; dk++) {
      const dy = -(baseK + dk) * H;
      for (let i = 0; i < moduleBoxes.length; i++) {
        const b = moduleBoxes[i];
        const minY = b.minY + dy, maxY = b.maxY + dy;
        if (player.pos.y + r <= minY || player.pos.y - r >= maxY) continue;
        if (player.pos.x + r <= b.minX || player.pos.x - r >= b.maxX) continue;
        if (player.pos.z + r <= b.minZ || player.pos.z - r >= b.maxZ) continue;

        _closest.set(
          Math.max(b.minX, Math.min(player.pos.x, b.maxX)),
          Math.max(minY, Math.min(player.pos.y, maxY)),
          Math.max(b.minZ, Math.min(player.pos.z, b.maxZ)),
        );
        _diff.subVectors(player.pos, _closest);
        const distSq = _diff.lengthSq();
        if (distSq >= r * r) continue;

        let nx, ny, nz, pen;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          nx = _diff.x / dist;
          ny = _diff.y / dist;
          nz = _diff.z / dist;
          pen = r - dist;
        } else {
          // Sphere center inside box: push out along shallowest axis
          const px0 = player.pos.x - b.minX, px1 = b.maxX - player.pos.x;
          const py0 = player.pos.y - minY, py1 = maxY - player.pos.y;
          const pz0 = player.pos.z - b.minZ, pz1 = b.maxZ - player.pos.z;
          const m = Math.min(px0, px1, py0, py1, pz0, pz1);
          nx = ny = nz = 0;
          if (m === px0) nx = -1;
          else if (m === px1) nx = 1;
          else if (m === py0) ny = -1;
          else if (m === py1) ny = 1;
          else if (m === pz0) nz = -1;
          else nz = 1;
          pen = m + r;
        }

        // Smooth step-up: if walking into a vertical face of a 0.5 m step, climb it.
        if (gravDir && Math.abs(nx * player.up.x + ny * player.up.y + nz * player.up.z) < 0.35) {
          _testPos.copy(player.pos).addScaledVector(player.up, STEP_UP);
          if (!hitsAnyBox(_testPos, r * 0.92)) {
            player.pos.addScaledVector(player.up, Math.min(STEP_UP, pen + 0.14));
            player.grounded = true;
            continue;
          }
        }

        player.pos.x += nx * pen;
        player.pos.y += ny * pen;
        player.pos.z += nz * pen;
        const vn = player.vel.x * nx + player.vel.y * ny + player.vel.z * nz;
        if (vn < 0) {
          player.vel.x -= vn * nx;
          player.vel.y -= vn * ny;
          player.vel.z -= vn * nz;
        }
        if (gravDir && nx * player.up.x + ny * player.up.y + nz * player.up.z > 0.65) {
          player.grounded = true;
        }
      }
    }
  }
}

const _eyeWorld = new THREE.Vector3();
const _headOff = new THREE.Vector3();

function pushOutPoint(pos, r) {
  const limit = SHAFT_WALL - r;
  if (pos.x < -limit) pos.x = -limit;
  else if (pos.x > limit) pos.x = limit;
  if (pos.z < -limit) pos.z = -limit;
  else if (pos.z > limit) pos.z = limit;

  const baseK = -Math.round(pos.y / H);
  for (let pass = 0; pass < 2; pass++) {
    for (let dk = -1; dk <= 1; dk++) {
      const dy = -(baseK + dk) * H;
      for (let i = 0; i < moduleBoxes.length; i++) {
        const b = moduleBoxes[i];
        const minY = b.minY + dy, maxY = b.maxY + dy;
        if (pos.y + r <= minY || pos.y - r >= maxY) continue;
        if (pos.x + r <= b.minX || pos.x - r >= b.maxX) continue;
        if (pos.z + r <= b.minZ || pos.z - r >= b.maxZ) continue;
        _closest.set(
          Math.max(b.minX, Math.min(pos.x, b.maxX)),
          Math.max(minY, Math.min(pos.y, maxY)),
          Math.max(b.minZ, Math.min(pos.z, b.maxZ)),
        );
        _diff.subVectors(pos, _closest);
        const distSq = _diff.lengthSq();
        if (distSq >= r * r) continue;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const pen = r - dist;
          pos.x += (_diff.x / dist) * pen;
          pos.y += (_diff.y / dist) * pen;
          pos.z += (_diff.z / dist) * pen;
        } else {
          const px0 = pos.x - b.minX, px1 = b.maxX - pos.x;
          const py0 = pos.y - minY, py1 = maxY - pos.y;
          const pz0 = pos.z - b.minZ, pz1 = b.maxZ - pos.z;
          const m = Math.min(px0, px1, py0, py1, pz0, pz1);
          if (m === px0) pos.x = b.minX - r;
          else if (m === px1) pos.x = b.maxX + r;
          else if (m === py0) pos.y = minY - r;
          else if (m === py1) pos.y = maxY + r;
          else if (m === pz0) pos.z = b.minZ - r;
          else pos.z = b.maxZ + r;
        }
      }
    }
  }
}

function stepExplore(rawDt, inVR, vrInput) {
  const dt = Math.min(rawDt, 0.05);

  // Smooth gravity-flip orientation slerp (+ VR glide-to-target when sticking to a pointed spot)
  if (player.flipT < 1) {
    player.flipT = Math.min(1, player.flipT + dt / player.flipDur);
    const s = player.flipT * player.flipT * (3 - 2 * player.flipT);
    if (inVR) player.vrQuat.slerpQuaternions(player.flipFrom, player.flipTo, s);
    else qLook.slerpQuaternions(player.flipFrom, player.flipTo, s);

    if (player.glideActive) {
      player.pos.lerpVectors(player.glideFrom, player.glideTo, s);
      player.vel.set(0, 0, 0);
      if (player.flipT >= 1) {
        player.glideActive = false;
        player.grounded = true;
      }
      // Wrap Y cleanly modulo 4 modules (48 m) so the 4-helix strips never jump
      player.pos.y = (((player.pos.y % H4) + H4) % H4) - H4;
      if (inVR) {
        rig.position.copy(player.pos);
        rig.quaternion.copy(player.vrQuat);
      } else {
        const targetEye = EYE_HEIGHT;
        player.eyeOff += (targetEye - player.eyeOff) * (1 - Math.exp(-8 * dt));
        rig.position.copy(player.pos).addScaledVector(player.up, player.eyeOff);
        pushOutPoint(rig.position, HEAD_R);
        rig.quaternion.identity();
        camera.quaternion.copy(qLook);
      }
      if (player.flipT >= 1) vignetteEl.classList.remove("on");
      return 0;
    }

    if (player.flipT >= 1) vignetteEl.classList.remove("on");
  }

  // Gather movement input (Desktop keyboard + VR thumbsticks)
  let inFwd = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0) + vrInput.inFwd;
  let inRight = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0) + vrInput.inRight;
  let inUp = (keys.has(" ") ? 1 : 0) - (keys.has("shift") ? 1 : 0);

  // Riding a moving ball: track its live position; any movement input hops right off.
  if (player.riding !== null) {
    if (Math.abs(inFwd) > 0.2 || Math.abs(inRight) > 0.2 || Math.abs(inUp) > 0.2 || vrInput.jump) {
      player.riding = null;
      syncButtons();
      drawVRMenu();
    } else {
      const bp = ballLivePos[player.riding];
      const prevY = player.pos.y;
      player.pos.copy(bp);
      player.pos.y = (((player.pos.y % H4) + H4) % H4) - H4;
      player.vel.set(0, 0, 0);
      if (inVR) {
        rig.position.copy(player.pos);
        rig.quaternion.copy(player.vrQuat);
      } else {
        rig.position.copy(player.pos);
        rig.quaternion.identity();
        camera.quaternion.copy(qLook);
      }
      const dy = prevY - player.pos.y;
      return Math.abs(dy) < H * 0.5 ? dy / Math.max(dt, 0.016) / 4.0 : 0;
    }
  }

  if (!inVR && state.gravity === 0 && player.flipT >= 1) {
    const roll = (keys.has("q") ? 1 : 0) - (keys.has("e") ? 1 : 0);
    if (roll !== 0) {
      qDeltaZ.setFromAxisAngle(Z, roll * 1.8 * dt);
      qLook.multiply(qDeltaZ).normalize();
    }
  }

  if (vrInput.jump) {
    if (state.gravity !== 0 && player.grounded) {
      player.vel.addScaledVector(player.up, JUMP_SPEED);
      player.grounded = false;
    } else if (state.gravity === 0) {
      inUp += 1;
    }
  }

  // Compute movement basis from the live camera
  camera.getWorldDirection(_camFwd);
  _camUp.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(qDeltaX));
  _camRight.crossVectors(_camFwd, _camUp).normalize();

  const gravDir = GRAVITIES[state.gravity];
  if (!gravDir) {
    // Zero-G float: 3D flight along look direction
    _move.set(0, 0, 0)
      .addScaledVector(_camFwd, inFwd)
      .addScaledVector(_camRight, inRight)
      .addScaledVector(_camUp, inUp);
    if (_move.lengthSq() > 1) _move.normalize();
    player.vel.lerp(_move.multiplyScalar(FLY_SPEED), 1 - Math.exp(-6 * dt));
  } else {
    // Walk mode: project look vectors onto current floor plane + apply gravity
    _camFwd.addScaledVector(player.up, -_camFwd.dot(player.up));
    if (_camFwd.lengthSq() > 1e-4) _camFwd.normalize();
    else _camFwd.crossVectors(player.up, _camRight).normalize();
    _camRight.crossVectors(_camFwd, player.up).normalize();

    _move.set(0, 0, 0).addScaledVector(_camFwd, inFwd).addScaledVector(_camRight, inRight);
    if (_move.lengthSq() > 1) _move.normalize();
    _move.multiplyScalar(WALK_SPEED);

    const vUp = player.vel.dot(player.up);
    player.vel.addScaledVector(player.up, -vUp); // horizontal component
    player.vel.lerp(_move, 1 - Math.exp(-(player.grounded ? 12 : 4) * dt));
    player.vel.addScaledVector(player.up, vUp - GRAV_ACCEL * dt);
  }

  player.pos.addScaledVector(player.vel, dt);
  resolveCollisions(gravDir);

  // Seamless endless vertical wrap modulo 4 modules (48 m) for the 4-helix strip cycle
  player.pos.y = (((player.pos.y % H4) + H4) % H4) - H4;

  // Smooth eye height offset above collision sphere (desktop only; VR stays at ball center)
  const targetEye = !inVR && gravDir ? EYE_HEIGHT : 0;
  player.eyeOff += (targetEye - player.eyeOff) * (1 - Math.exp(-8 * dt));

  if (inVR) {
    // Keep rig at ball-center height (never subtract PLAYER_R into the floor), and
    // push rig out if leaning the headset would poke the eye through any surface.
    rig.position.copy(player.pos);
    rig.quaternion.copy(player.vrQuat);
    _headOff.copy(camera.position).applyQuaternion(rig.quaternion);
    _eyeWorld.copy(rig.position).add(_headOff);
    pushOutPoint(_eyeWorld, HEAD_R);
    rig.position.copy(_eyeWorld).sub(_headOff);
  } else {
    rig.position.copy(player.pos).addScaledVector(player.up, player.eyeOff);
    pushOutPoint(rig.position, HEAD_R);
    rig.quaternion.identity();
    camera.quaternion.copy(qLook);
  }

  // Feed vertical velocity into Shepard tone (-vel.y positive when falling)
  return -player.vel.y / 4.0;
}

// The film's 18 mm lens: 90 degrees across, whatever the window's shape.
function fit() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(1 / camera.aspect));
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener("resize", fit);
fit();

// ---------- Loop ----------
const timer = new THREE.Timer();
window.__well = state; // for testing

renderer.setAnimationLoop(() => {
  timer.update();
  const rawDt = Math.min(timer.getDelta(), 0.1);
  const dt = rawDt * state.speed;
  state.t += dt;
  const inVR = renderer.xr.isPresenting;

  placeBalls(state.t, rawDt);

  const vrInput = inVR ? pollVRButtons() : { inFwd: 0, inRight: 0, jump: false };

  if (state.mode === "explore") {
    const velNorm = stepExplore(rawDt, inVR, vrInput);
    updateShepard(rawDt, velNorm);
  } else {
    let dir = 0;
    if (state.flight === "down") dir = 1;
    else if (state.flight === "up") dir = -1;
    else if (state.flight === "tide") {
      state.tideT += dt;
      dir = Math.cos((state.tideT * 2 * Math.PI) / 24);
    }
    const baseSpeed = inVR ? VR_FALL_SPEED : (FILM_FALL_MODULES * H) / loopSeconds;
    state.fall += dt * dir * baseSpeed;
    rig.position.set(0, -(((state.fall % H4) + H4) % H4), 0);
    rig.quaternion.identity();
    updateShepard(dt, dir);

    if (!inVR) {
      state.spinAngle += dt * state.spinDir * (Math.PI / 2 / loopSeconds);
      qSpin.setFromAxisAngle(Y, state.spinAngle);
      camera.quaternion.copy(qSpin).multiply(qLook);
    }
  }
  updateAimReticle(inVR);
  renderer.render(scene, camera);
});
statusEl.remove();
