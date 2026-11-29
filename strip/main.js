// Walkable Möbius Strip — first-person 3D / WebXR non-orientable architecture.
//
// Sibling piece to Well of Gravities: crisp 2001-white stone, translucent frosted
// glass center walkway (so you see the "underside" directly beneath your shoes),
// orange & teal accents, glowing footprints left as you walk, and an open twilight
// horizon so you physically watch the sky and sun roll 180 degrees over one lap.
import * as THREE from "./vendor/three.module.js";
import { VRButton } from "./vendor/VRButton.js";

const R = 32.0;          // wide, VR-comfortable radius (~1 deg roll per metre)
const W = 6.4;           // total strip width
const GLASS_W = 3.6;     // frosted translucent glass center width
const CURB_W = (W - GLASS_W) / 2;
const EYE_H = 1.65;
const TWO_PI = Math.PI * 2;
const FOUR_PI = Math.PI * 4;

const statusEl = document.getElementById("status");
const badgeEl = document.getElementById("lap-badge");
const hud = document.getElementById("hud");

// ---------- Renderer & Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local");
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.05, 600);
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

// ---------- Open Twilight Sky Dome (unmistakable horizon + warm sun + deep nadir) ----------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    sunDir: { value: new THREE.Vector3(0.75, 0.22, -0.62).normalize() },
  },
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 sunDir;
    varying vec3 vDir;
    void main() {
      vec3 d = normalize(vDir);
      float y = d.y;
      // Distinct upper sky (deep teal-blue) vs lower abyss (dark obsidian-teal)
      // separated by a luminous horizon band so a 180-degree roll is unmistakable!
      vec3 zenith = vec3(0.015, 0.065, 0.11);
      vec3 horizon = vec3(0.11, 0.34, 0.40);
      vec3 nadir = vec3(0.004, 0.016, 0.022);
      vec3 col = y >= 0.0
        ? mix(horizon, zenith, pow(clamp(y, 0.0, 1.0), 0.55))
        : mix(horizon * 0.65, nadir, pow(clamp(-y, 0.0, 1.0), 0.42));

      // Crisp thin horizon line
      float hLine = exp(-abs(y) * 55.0);
      col += vec3(0.32, 0.68, 0.72) * hLine * 0.45;

      // Warm amber-orange sun glow above the horizon (echoing Well of Gravities)
      float sunDot = max(0.0, dot(d, sunDir));
      col += vec3(1.0, 0.46, 0.14) * pow(sunDot, 12.0) * 0.55;
      col += vec3(1.0, 0.82, 0.55) * smoothstep(0.9965, 0.9992, sunDot) * 2.2;

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(380, 48, 32), skyMat);
rig.add(skyDome); // infinite sky follows viewer position (stays world-oriented via inverse rig rotation? Wait: attach to scene!)
rig.remove(skyDome);
scene.add(skyDome);

// Lighting matching the twilight sky + warm sun
scene.add(new THREE.HemisphereLight(0x88d8e0, 0x0b2028, 0.85));
const sunLight = new THREE.DirectionalLight(0xffcf96, 1.8);
sunLight.position.set(75, 22, -62);
scene.add(sunLight);
const fillLight = new THREE.DirectionalLight(0x55d8e8, 0.7);
fillLight.position.set(-50, -35, 40);
scene.add(fillLight);

// ---------- Exact Parametric Möbius Strip Math ----------
// u in [0, 4*PI): 0..2*PI is lap 1, 2*PI..4*PI is lap 2 (the inverted side).
// At (u + 2*PI, v) we arrive at the exact same physical point as (u, -v),
// with exact opposite surface normal -N(u, -v).
function mobiusPoint(u, v, out = new THREE.Vector3()) {
  const h = u * 0.5;
  const r = R + v * Math.cos(h);
  return out.set(r * Math.cos(u), v * Math.sin(h), r * Math.sin(u));
}

const _p0 = new THREE.Vector3();
const _pu = new THREE.Vector3();
const _pv = new THREE.Vector3();
function mobiusFrame(u, v) {
  const eps = 1e-4;
  const pos = mobiusPoint(u, v, new THREE.Vector3());
  mobiusPoint(u + eps, v, _pu).sub(pos).normalize();        // forward tangent T
  mobiusPoint(u, v + eps, _pv).sub(pos).normalize();        // right-side vector B
  const normal = new THREE.Vector3().crossVectors(_pv, _pu).normalize(); // surface up N
  // Re-orthogonalize B = T x N so (B, N, -T) is a clean right-handed basis
  const right = new THREE.Vector3().crossVectors(_pu, normal).normalize();
  return { pos, forward: _pu.clone(), right, normal };
}

function basisQuaternion(right, up, forward) {
  const m = new THREE.Matrix4().makeBasis(right, up, forward.clone().negate());
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

// ---------- Build the Architectural Möbius Strip Mesh ----------
function buildRibbonGeo(uSegs, vMin, vMax, vSegs, thick = 0) {
  // Parametric ribbon over u in [0, 2*PI] (covers the full single-sided physical surface!).
  // For solid curbs (thick > 0), extrude +/- thick/2 along the surface normal.
  const pos = [];
  const uvs = [];
  const idx = [];
  if (thick === 0) {
    for (let i = 0; i <= uSegs; i++) {
      const u = (i / uSegs) * TWO_PI;
      for (let j = 0; j <= vSegs; j++) {
        const t = j / vSegs;
        const v = THREE.MathUtils.lerp(vMin, vMax, t);
        const p = mobiusPoint(u, v);
        pos.push(p.x, p.y, p.z);
        uvs.push(i / 4, t);
      }
    }
    const stride = vSegs + 1;
    for (let i = 0; i < uSegs; i++) {
      for (let j = 0; j < vSegs; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + (j + 1);
        const d = i * stride + (j + 1);
        idx.push(a, b, c, a, c, d);
      }
    }
  } else {
    // 4-sided rectangular tube swept along u in [0, 2*PI]
    const ring = [
      [vMin, thick / 2],
      [vMax, thick / 2],
      [vMax, -thick / 2],
      [vMin, -thick / 2],
    ];
    for (let i = 0; i <= uSegs; i++) {
      const u = (i / uSegs) * TWO_PI;
      const fr = mobiusFrame(u, (vMin + vMax) * 0.5);
      for (let r = 0; r < 4; r++) {
        const [rv, rn] = ring[r];
        const p = mobiusPoint(u, rv).addScaledVector(fr.normal, rn);
        pos.push(p.x, p.y, p.z);
        uvs.push(i / 8, r / 4);
      }
    }
    for (let i = 0; i < uSegs; i++) {
      for (let r = 0; r < 4; r++) {
        const rn = (r + 1) % 4;
        const a = i * 4 + r;
        const b = (i + 1) * 4 + r;
        const c = (i + 1) * 4 + rn;
        const d = i * 4 + rn;
        idx.push(a, b, c, a, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

const stoneMat = new THREE.MeshStandardMaterial({
  color: 0xdce4e6,
  roughness: 0.45,
  metalness: 0.08,
});

// Two crisp white architectural edge curbs
const leftCurb = new THREE.Mesh(buildRibbonGeo(220, -W / 2, -GLASS_W / 2, 1, 0.34), stoneMat);
const rightCurb = new THREE.Mesh(buildRibbonGeo(220, GLASS_W / 2, W / 2, 1, 0.34), stoneMat);
scene.add(leftCurb, rightCurb);

// Frosted translucent glass center deck with subtle glowing architectural grid
const glassCanvas = document.createElement("canvas");
glassCanvas.width = 256;
glassCanvas.height = 256;
const gctx = glassCanvas.getContext("2d");
gctx.fillStyle = "rgba(180, 232, 238, 0.22)";
gctx.fillRect(0, 0, 256, 256);
gctx.strokeStyle = "rgba(215, 248, 250, 0.55)";
gctx.lineWidth = 4;
gctx.strokeRect(2, 2, 252, 252);
gctx.strokeStyle = "rgba(215, 248, 250, 0.22)";
gctx.lineWidth = 2;
gctx.beginPath();
gctx.moveTo(128, 0); gctx.lineTo(128, 256);
gctx.moveTo(0, 128); gctx.lineTo(256, 128);
gctx.stroke();
const glassTex = new THREE.CanvasTexture(glassCanvas);
glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping;
glassTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

const glassDeck = new THREE.Mesh(
  buildRibbonGeo(220, -GLASS_W / 2, GLASS_W / 2, 2, 0),
  new THREE.MeshStandardMaterial({
    map: glassTex,
    color: 0xc8f2f5,
    transparent: true,
    opacity: 0.38,
    roughness: 0.18,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
scene.add(glassDeck);

// Continuous glowing edge rail along the single 4*PI boundary!
// Smoothly transitions from warm orange (first half of the boundary) to electric teal
// (second half), so after 1 lap the orange rail you had on your left is now teal on your right!
function buildBoundaryRail() {
  const segs = 320;
  const pts = [];
  const cols = [];
  const cOrange = new THREE.Color(0xff6a10);
  const cTeal = new THREE.Color(0x14e8f5);
  const cTmp = new THREE.Color();
  for (let i = 0; i <= segs; i++) {
    const u = (i / segs) * FOUR_PI;
    const fr = mobiusFrame(u, -W / 2 + 0.08);
    pts.push(fr.pos.clone().addScaledVector(fr.normal, 0.24));
    // Smooth cosine blend between orange and teal around the 4*PI boundary
    const blend = 0.5 - 0.5 * Math.cos(u * 0.5);
    cTmp.copy(cOrange).lerp(cTeal, blend);
    cols.push(cTmp.r, cTmp.g, cTmp.b);
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
}
scene.add(buildBoundaryRail());

// ---------- 4 Asymmetric Architectural Landmarks (clearly upright vs upside-down!) ----------
function placeOnMobius(obj, u, v, lift = 0.17) {
  const fr = mobiusFrame(u, v);
  obj.position.copy(fr.pos).addScaledVector(fr.normal, lift);
  obj.quaternion.copy(basisQuaternion(fr.right, fr.normal, fr.forward));
  scene.add(obj);
  return obj;
}

const orangeGlow = new THREE.MeshBasicMaterial({ color: 0xff6a10 });
const tealGlow = new THREE.MeshBasicMaterial({ color: 0x14e8f5 });
const darkMonolithMat = new THREE.MeshStandardMaterial({ color: 0x0a1c24, roughness: 0.2, metalness: 0.5 });

// 1. Meridian Asymmetric L-Arch + Swinging Orange Pendulum (u = 0, left side)
const archGroup = new THREE.Group();
const archPost = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.45), stoneMat);
archPost.position.set(-2.3, 2.6, 0);
const archBeam = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 0.45), stoneMat);
archBeam.position.set(-0.8, 5.0, 0);
const pendulumPivot = new THREE.Group();
pendulumPivot.position.set(0.6, 4.8, 0);
const pendRod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 8), stoneMat);
pendRod.position.y = -1.2;
const pendBob = new THREE.Mesh(new THREE.SphereGeometry(0.32, 24, 16), orangeGlow);
pendBob.position.y = -2.4;
pendulumPivot.add(pendRod, pendBob);
archGroup.add(archPost, archBeam, pendulumPivot);
placeOnMobius(archGroup, 0.08, 0);

// 2. Dark 2001 Monolith + Orbiting Teal Rings (u = PI/2, right side)
const monoGroup = new THREE.Group();
const monoSlab = new THREE.Mesh(new THREE.BoxGeometry(0.38, 4.2, 1.5), darkMonolithMat);
monoSlab.position.set(2.3, 2.1, 0);
const monoRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.04, 12, 48), tealGlow);
monoRing.position.set(2.3, 2.4, 0);
monoGroup.add(monoSlab, monoRing);
placeOnMobius(monoGroup, Math.PI * 0.5, 0);

// 3. Miniature Escher Stairway to Nowhere (echoing Well of Gravities, u = PI, left side)
const stairGroup = new THREE.Group();
for (let s = 0; s < 8; s++) {
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 0.45), stoneMat);
  step.position.set(-2.2, 0.175 + s * 0.35, -s * 0.42);
  stairGroup.add(step);
}
const stairBall = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), orangeGlow);
stairGroup.add(stairBall);
placeOnMobius(stairGroup, Math.PI, 0);

// 4. Asymmetric Twin Beacon Spire (u = 3*PI/2, right side)
const beaconGroup = new THREE.Group();
const spire = new THREE.Mesh(new THREE.BoxGeometry(0.32, 4.8, 0.32), stoneMat);
spire.position.set(2.35, 2.4, 0);
const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 0.18), stoneMat);
arm.position.set(1.7, 4.5, 0);
const lamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), tealGlow);
lamp.position.set(1.0, 4.15, 0);
beaconGroup.add(spire, arm, lamp);
placeOnMobius(beaconGroup, Math.PI * 1.5, 0);

// ---------- Companion Rolling Sphere (visibly rolls upside-down under the glass!) ----------
const companionBall = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 16), orangeGlow);
scene.add(companionBall);

// ---------- Glowing Footprints Trail (the signature Möbius realization!) ----------
const MAX_PRINTS = 140;
const printGeo = new THREE.PlaneGeometry(0.24, 0.44);
const printMat = new THREE.MeshBasicMaterial({
  color: 0xff9a44,
  transparent: true,
  opacity: 0.72,
  side: THREE.DoubleSide,
});
const printMesh = new THREE.InstancedMesh(printGeo, printMat, MAX_PRINTS);
printMesh.count = 0;
printMesh.frustumCulled = false;
scene.add(printMesh);

let printHead = 0;
let printTotal = 0;
let lastPrintU = 0;
let leftFoot = true;
const _printM4 = new THREE.Matrix4();
const _printQ = new THREE.Quaternion();
const _printS = new THREE.Vector3(1, 1, 1);
const _flatRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

function dropFootprint(u, v) {
  const fr = mobiusFrame(u, v + (leftFoot ? -0.22 : 0.22));
  leftFoot = !leftFoot;
  const pos = fr.pos.clone().addScaledVector(fr.normal, 0.035);
  _printQ.copy(basisQuaternion(fr.right, fr.normal, fr.forward)).multiply(_flatRot);
  _printM4.compose(pos, _printQ, _printS);
  printMesh.setMatrixAt(printHead, _printM4);
  printHead = (printHead + 1) % MAX_PRINTS;
  printTotal = Math.min(MAX_PRINTS, printTotal + 1);
  printMesh.count = printTotal;
  printMesh.instanceMatrix.needsUpdate = true;
}

// ---------- Player State: Walk (on Möbius strip) vs Float (Zero-G off strip) ----------
const state = {
  mode: "walk", // "walk" | "float"
  autoWalk: true,
  u: 0.25,
  v: 0.0,
  yaw: 0,
  pitch: -0.06,
  floatPos: new THREE.Vector3(),
  floatVel: new THREE.Vector3(),
  floatQuat: new THREE.Quaternion(),
};

const buttons = {
  mode: document.getElementById("mode"),
  auto: document.getElementById("auto"),
  reset: document.getElementById("reset"),
};
function syncUI() {
  buttons.mode.textContent = state.mode === "walk" ? "Walk" : "Float";
  buttons.mode.setAttribute("aria-pressed", String(state.mode === "float"));
  buttons.auto.setAttribute("aria-pressed", String(state.autoWalk));
  buttons.auto.style.display = state.mode === "walk" ? "" : "none";
}

function setMode(next) {
  if (next === state.mode) return;
  if (next === "float") {
    const fr = mobiusFrame(state.u, state.v);
    state.floatPos.copy(fr.pos).addScaledVector(fr.normal, EYE_H + 0.2);
    state.floatVel.copy(fr.normal).multiplyScalar(3.5); // gentle lift off the ribbon
    state.floatQuat.copy(camera.getWorldQuaternion(new THREE.Quaternion()));
  } else {
    state.yaw = 0;
    state.pitch = -0.06;
  }
  state.mode = next;
  syncUI();
}
buttons.mode.onclick = () => setMode(state.mode === "walk" ? "float" : "walk");
buttons.auto.onclick = () => {
  state.autoWalk = !state.autoWalk;
  syncUI();
};
buttons.reset.onclick = () => {
  state.mode = "walk";
  state.u = 0.25;
  state.v = 0;
  state.yaw = 0;
  state.pitch = -0.06;
  state.autoWalk = true;
  printHead = printTotal = 0;
  printMesh.count = 0;
  lastPrintU = state.u;
  syncUI();
};
syncUI();

// Controls: drag to look, WASD to move
let drag = null;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const qYaw = new THREE.Quaternion();
const qPitch = new THREE.Quaternion();
const qDeltaX = new THREE.Quaternion();
const qDeltaY = new THREE.Quaternion();

renderer.domElement.addEventListener("pointerdown", (e) => {
  drag = { x: e.clientX, y: e.clientY };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (state.mode === "walk") {
    state.yaw += dx * 0.004;
    state.pitch = THREE.MathUtils.clamp(state.pitch + dy * 0.004, -Math.PI * 0.47, Math.PI * 0.47);
  } else {
    qDeltaY.setFromAxisAngle(Y, dx * 0.004);
    qDeltaX.setFromAxisAngle(X, dy * 0.004);
    state.floatQuat.multiply(qDeltaY).multiply(qDeltaX).normalize();
  }
  drag = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", () => (drag = null));

const keys = new Set();
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (e.key === "Tab") { setMode(state.mode === "walk" ? "float" : "walk"); e.preventDefault(); }
  else if (e.key === " " && state.mode === "walk") { state.autoWalk = !state.autoWalk; syncUI(); e.preventDefault(); }
  else if (k === "r") { buttons.reset.click(); e.preventDefault(); }
  else if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "shift"].includes(k)) {
    e.preventDefault();
  }
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());

// Auto-hide HUD
let idleTimer;
let hudHovered = false;
const scheduleHide = () => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!hudHovered) document.body.classList.add("idle");
  }, 2500);
};
const wake = () => { document.body.classList.remove("idle"); scheduleHide(); };
hud.addEventListener("pointerenter", () => { hudHovered = true; document.body.classList.remove("idle"); clearTimeout(idleTimer); });
hud.addEventListener("pointerleave", () => { hudHovered = false; scheduleHide(); });
["pointermove", "pointerdown"].forEach((ev) => addEventListener(ev, wake));

// VR setup
if (navigator.xr?.isSessionSupported) {
  navigator.xr.isSessionSupported("immersive-vr").then((ok) => {
    if (!ok) return;
    const btn = VRButton.createButton(renderer);
    btn.id = "vr";
    document.getElementById("vrslot").append(btn);
  }).catch(() => {});
}
let vrSnapReady = true;
let vrLeftGrip = false;
let vrStartAt = 0;
renderer.xr.addEventListener("sessionstart", () => {
  vrStartAt = performance.now();
  state.mode = "walk";
  state.autoWalk = true;
  syncUI();
});
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  ctrl.addEventListener("select", () => {
    if (performance.now() - vrStartAt < 400) return;
    if (state.mode === "walk") { state.autoWalk = !state.autoWalk; syncUI(); }
  });
  rig.add(ctrl);
}

function fit() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener("resize", fit);
fit();

// ---------- Animation Loop ----------
const timer = new THREE.Timer();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _move = new THREE.Vector3();
let elapsed = 0;

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);
  elapsed += dt;
  const inVR = renderer.xr.isPresenting;

  // Animate landmarks & companion ball
  pendulumPivot.rotation.z = Math.sin(elapsed * 1.6) * 0.55;
  monoRing.rotation.x = elapsed * 0.55;
  monoRing.rotation.y = elapsed * 0.35;
  lamp.rotation.y = elapsed * 0.9;
  const sPhase = (elapsed * 0.7) % 1;
  const sIdx = sPhase * 7;
  const sHop = Math.abs(Math.sin(sIdx * Math.PI));
  stairBall.position.set(-2.2, 0.55 + sIdx * 0.35 + sHop * 0.25, -sIdx * 0.42);

  const compU = (elapsed * 0.22 + 0.6) % FOUR_PI;
  const compFr = mobiusFrame(compU, 0.9);
  companionBall.position.copy(compFr.pos).addScaledVector(compFr.normal, 0.28 + Math.abs(Math.sin(elapsed * 4.5)) * 0.18);

  // Input (Keyboard + VR sticks)
  let inFwd = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
  let inRight = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
  let inUp = (keys.has(" ") ? 1 : 0) - (keys.has("shift") ? 1 : 0);

  if (inVR) {
    const session = renderer.xr.getSession();
    if (session) {
      for (const src of session.inputSources) {
        const gp = src.gamepad;
        if (!gp) continue;
        const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] || 0;
        const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
        if (src.handedness === "left") {
          if (Math.abs(ax) > 0.15) inRight += ax;
          if (Math.abs(ay) > 0.15) inFwd -= ay;
          const grip = Boolean(gp.buttons[1]?.pressed || gp.buttons[4]?.pressed);
          if (performance.now() - vrStartAt > 400 && grip && !vrLeftGrip) {
            setMode(state.mode === "walk" ? "float" : "walk");
          }
          vrLeftGrip = grip;
        } else if (src.handedness === "right") {
          if (Math.abs(ax) > 0.65 && vrSnapReady) {
            state.yaw -= Math.sign(ax) * (Math.PI / 6);
            vrSnapReady = false;
          } else if (Math.abs(ax) < 0.25) vrSnapReady = true;
        }
      }
    }
  }

  if (state.mode === "walk") {
    const forwardSpeed = inFwd !== 0 ? inFwd * 5.2 : state.autoWalk ? 3.2 : 0;
    const strafeSpeed = inRight * 3.2;
    state.u = ((state.u + (forwardSpeed / R) * dt) % FOUR_PI + FOUR_PI) % FOUR_PI;
    state.v = THREE.MathUtils.clamp(state.v + strafeSpeed * dt, -W / 2 + 0.65, W / 2 - 0.65);

    // Drop glowing footprints every ~1.5 metres along the strip
    const du = Math.abs(state.u - lastPrintU);
    if (du > 1.5 / R && du < 1.0) {
      dropFootprint(state.u, state.v);
      lastPrintU = state.u;
    } else if (du >= 1.0) {
      lastPrintU = state.u;
    }

    const fr = mobiusFrame(state.u, state.v);
    const surfQ = basisQuaternion(fr.right, fr.normal, fr.forward);
    rig.position.copy(fr.pos).addScaledVector(fr.normal, inVR ? 1.1 : EYE_H);

    if (inVR) {
      qYaw.setFromAxisAngle(Y, state.yaw);
      rig.quaternion.copy(surfQ).multiply(qYaw);
    } else {
      rig.quaternion.copy(surfQ);
      qYaw.setFromAxisAngle(Y, state.yaw);
      qPitch.setFromAxisAngle(X, state.pitch);
      camera.quaternion.copy(qYaw).multiply(qPitch);
    }

    const lap = state.u < TWO_PI ? 1 : 2;
    const deg = Math.round((state.u / FOUR_PI) * 360);
    badgeEl.textContent = lap === 1
      ? `Lap 1 / 2 · ${deg}° · Look down through the glass`
      : `Lap 2 / 2 · ${deg}° · Inverted side (look under the glass!)`;
  } else {
    // Zero-G Float off the strip so you can admire the full Möbius ribbon & footprint trail
    camera.getWorldDirection(_fwd);
    _up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(qDeltaX));
    _right.crossVectors(_fwd, _up).normalize();
    _move.set(0, 0, 0)
      .addScaledVector(_fwd, inFwd)
      .addScaledVector(_right, inRight)
      .addScaledVector(_up, inUp);
    if (_move.lengthSq() > 1) _move.normalize();
    state.floatVel.lerp(_move.multiplyScalar(14), 1 - Math.exp(-5 * dt));
    state.floatPos.addScaledVector(state.floatVel, dt);

    rig.position.copy(state.floatPos);
    if (inVR) {
      rig.rotation.set(0, state.yaw, 0);
    } else {
      rig.quaternion.identity();
      camera.quaternion.copy(state.floatQuat);
    }
    badgeEl.textContent = "Zero-G Float · WASD fly · Tab to return to strip";
  }

  skyDome.position.copy(rig.position);
  renderer.render(scene, camera);
});

statusEl.remove();
