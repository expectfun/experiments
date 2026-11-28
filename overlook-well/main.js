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
const STRIP = [0.85 * 6, 0.97 * 6, 1.0 * 6];
const BALL_ORANGE = [1.0 * 1.8, 0.25 * 1.8, 0.01 * 1.8];
const BALL_TEAL = [0.04 * 1.8, 0.92 * 1.8, 1.0 * 1.8];
const FADE_NEAR = 4;
const FADE_FAR = 70;
const EXPOSURE = 0.65;         // three.js's AgX is gentler than Blender's "Medium High Contrast"
const FILM_FALL_MODULES = 2;   // per loop, as in the film: 24 m in 6 s
const VR_FALL_SPEED = 1.2;     // metres per second when falling in VR: gentle, no turning
const MODULES_EACH_WAY = 7;    // beyond that the fog has swallowed everything

const statusEl = document.getElementById("status");
const hud = document.getElementById("hud");

const ASSET_V = "4";
const [meta, bin, lightmap] = await Promise.all([
  fetch(`assets/module.json?v=${ASSET_V}`).then((r) => r.json()),
  fetch(`assets/module.bin?v=${ASSET_V}`).then((r) => r.arrayBuffer()),
  new THREE.TextureLoader().loadAsync(`assets/lightmap.png?v=${ASSET_V}`),
]);
const H = meta.moduleHeight;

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
  void main() {
    vUv = uv;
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
const wellMaterial = new THREE.ShaderMaterial({
  uniforms: {
    ...fogUniforms(),
    lightmap: { value: lightmap },
    lightScale: { value: meta.lightScale },
    white: { value: new THREE.Vector3(...WHITE) },
    teal: { value: new THREE.Vector3(...TEAL) },
  },
  vertexShader: vertex,
  fragmentShader: /* glsl */ `
    ${common}
    uniform sampler2D lightmap;
    uniform float lightScale;
    uniform vec3 white, teal;
    varying vec2 vUv;
    void main() {
      float f = fade();
      // White near the viewer, easing to teal by halfway, as the Cycles colour ramp.
      vec3 albedo = mix(white, teal, smoothstep(0.0, 0.5, f));
      vec3 enc = texture2D(lightmap, vUv).rgb;
      vec3 lit = albedo * enc * enc * lightScale;
      gl_FragColor = vec4(mix(lit, fogColor, f), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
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

const stripMaterial = glowMaterial(STRIP);
// Beyond the last module: a sphere of pure fog, drawn through the same tone mapping.
scene.add(new THREE.Mesh(new THREE.SphereGeometry(300, 16, 8), Object.assign(glowMaterial(FOG), { side: THREE.BackSide })));
rig.add(scene.children.at(-1)); // it travels with the viewer
for (let k = -MODULES_EACH_WAY; k <= MODULES_EACH_WAY; k++) {
  const well = new THREE.Mesh(wellGeo, wellMaterial);
  const strips = new THREE.Mesh(stripGeo, stripMaterial);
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
const levels = 2 * MODULES_EACH_WAY + 1;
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

function placeBalls(t) {
  const loop = Math.floor(t / loopSeconds);
  const frame = (t / loopSeconds - loop) * meta.loopFrames;
  const i = Math.floor(frame);
  const u = frame - i;
  for (const group of ballGroups) {
    let n = 0;
    for (const b of group.list) {
      const a = b.path[i], c = b.path[i + 1];
      const raw = [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u];
      const p = b.way === "up" ? ccw(raw, loop) : cw(raw, loop);
      for (let k = -MODULES_EACH_WAY; k <= MODULES_EACH_WAY; k++) {
        m4.makeTranslation(p[0], p[2] - k * H, -p[1]);
        group.mesh.setMatrixAt(n++, m4);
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
  buttons.sound.setAttribute("aria-pressed", soundOn);
  buttons.soundOff.hidden = soundOn;
  buttons.soundOn.hidden = !soundOn;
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
    audio.master.gain.setTargetAtTime(soundOn ? 0.085 : 0, now, 0.18);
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

// ---------- Viewing modes ----------
const FLIGHT_LABELS = { down: "Fall", up: "Rise", tide: "Tide", hover: "Hover" };
const SPIN_MODES = [1, -1, 0];
const SPIN_LABELS = { 1: "Clockwise", "-1": "Counter", 0: "No spin" };

const state = {
  mode: "film",
  flight: "down",
  lastFlight: "down",
  spinDir: 1,
  spinAngle: 0,
  speed: 1,
  t: 0,
  tideT: 0,
  fall: 0,
};
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const qDown = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const qSpin = new THREE.Quaternion();
const qLook = qDown.clone(); // camera orientation (relative to shaft spin)
const qDeltaY = new THREE.Quaternion();
const qDeltaX = new THREE.Quaternion();
const qDeltaZ = new THREE.Quaternion();
const DRAG_SENS = 0.004;

const buttons = {
  mode: document.getElementById("mode"),
  flight: document.getElementById("flight-btn"),
  flightIco: document.getElementById("flight-ico"),
  flightLabel: document.getElementById("flight-label"),
  spin: document.getElementById("spin-btn"),
  spinIco: document.getElementById("spin-ico"),
  spinLabel: document.getElementById("spin-label"),
  speed: document.getElementById("speed-btn"),
  speedLabel: document.getElementById("speed-label"),
  speedVal: document.getElementById("speed-val"),
  sound: document.getElementById("sound"),
  soundOff: document.getElementById("sound-ico-off"),
  soundOn: document.getElementById("sound-ico-on"),
};
const menus = {
  flight: { btn: buttons.flight, el: document.getElementById("flight-menu") },
  spin: { btn: buttons.spin, el: document.getElementById("spin-menu") },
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
  buttons.mode.setAttribute("aria-pressed", state.mode === "film");
  buttons.mode.textContent = state.mode === "film" ? "Film" : "Free";

  buttons.flight.setAttribute("aria-pressed", state.flight !== "hover");
  buttons.flightLabel.textContent = FLIGHT_LABELS[state.flight];
  for (const opt of menus.flight.el.querySelectorAll(".menu-opt")) {
    const active = opt.dataset.flight === state.flight;
    opt.setAttribute("aria-checked", active);
    if (active) buttons.flightIco.innerHTML = opt.querySelector("svg").outerHTML;
  }

  buttons.spin.setAttribute("aria-pressed", state.spinDir !== 0);
  buttons.spinLabel.textContent = SPIN_LABELS[state.spinDir];
  for (const opt of menus.spin.el.querySelectorAll(".menu-opt")) {
    const active = Number(opt.dataset.spin) === state.spinDir;
    opt.setAttribute("aria-checked", active);
    if (active) buttons.spinIco.innerHTML = opt.querySelector("svg").outerHTML;
  }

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
function setMode(mode) {
  state.mode = mode;
  if (mode === "film") {
    // Return to the film's straight-down shot with forward spin and fall.
    qLook.copy(qDown);
    state.spinAngle = (state.t / loopSeconds) * (Math.PI / 2);
    state.spinDir = 1;
    state.flight = "down";
    state.lastFlight = "down";
  } else {
    // Keep the exact current view and stop spin (user can re-enable Spin freely).
    state.spinDir = 0;
  }
  closeMenus();
  syncButtons();
}
buttons.mode.onclick = () => setMode(state.mode === "film" ? "free" : "film");
buttons.flight.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("flight");
};
buttons.spin.onclick = (e) => {
  e.stopPropagation();
  toggleMenu("spin");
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
  if (e.key === "Escape" && openMenu) closeMenus();
  else if (e.key === " ") setFlight(state.flight === "hover" ? state.lastFlight : "hover");
  else if (e.key === "f") setMode("film");
  else if (e.key === "l") setMode("free");
  else if (e.key === "r") setSpin(SPIN_MODES[(SPIN_MODES.indexOf(state.spinDir) + 1) % SPIN_MODES.length]);
  else if (e.key === "m") toggleSound();
  else if (e.key === "q" || e.key === "e") {
    qDeltaZ.setFromAxisAngle(Z, e.key === "q" ? 0.08 : -0.08);
    qLook.multiply(qDeltaZ).normalize();
  } else return;
  e.preventDefault();
});

// Drag to look, always relative to the camera's own current axes (no fixed "up",
// no pitch clamp). Dragging left/right turns your head horizontally on screen;
// dragging up/down pitches endlessly over the top or bottom.
let drag = null;
renderer.domElement.addEventListener("pointerdown", (e) => {
  drag = { x: e.clientX, y: e.clientY };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  qDeltaY.setFromAxisAngle(Y, dx * DRAG_SENS);
  qDeltaX.setFromAxisAngle(X, dy * DRAG_SENS);
  qLook.multiply(qDeltaY).multiply(qDeltaX).normalize();
  drag = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", () => (drag = null));

// The controls fade away after a few still seconds, screensaver-style.
let idleTimer;
const wake = () => {
  document.body.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!openMenu) document.body.classList.add("idle");
  }, 3000);
};
["pointermove", "pointerdown", "keydown"].forEach((ev) => addEventListener(ev, wake));
wake();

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
renderer.xr.addEventListener("sessionstart", () => setFlight("hover"));
for (let i = 0; i < 2; i++) {
  renderer.xr.getController(i).addEventListener("select", () =>
    setFlight(state.flight === "hover" ? state.lastFlight : "hover"),
  );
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
  const dt = Math.min(timer.getDelta(), 0.1) * state.speed;
  state.t += dt;
  const inVR = renderer.xr.isPresenting;

  let dir = 0;
  if (state.flight === "down") dir = 1;
  else if (state.flight === "up") dir = -1;
  else if (state.flight === "tide") {
    state.tideT += dt;
    dir = Math.cos((state.tideT * 2 * Math.PI) / 24);
  }
  const baseSpeed = inVR ? VR_FALL_SPEED : (FILM_FALL_MODULES * H) / loopSeconds;
  state.fall += dt * dir * baseSpeed;
  rig.position.y = -(((state.fall % H) + H) % H);
  placeBalls(state.t);
  updateShepard(dt, dir);

  if (!inVR) {
    state.spinAngle += dt * state.spinDir * (Math.PI / 2 / loopSeconds);
    qSpin.setFromAxisAngle(Y, state.spinAngle);
    camera.quaternion.copy(qSpin).multiply(qLook);
  }
  renderer.render(scene, camera);
});
statusEl.remove();
