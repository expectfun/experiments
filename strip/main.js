// Walkable Möbius Strip — first-person 3D / WebXR non-orientable architecture.
//
// Sibling piece to Well of Gravities: crisp 2001-white stone curbs, frosted glass
// center deck with architectural ribs, orange & teal accents, two-sided stylized
// footprints (warm amber on the side you walked, cool frosted cyan ghost when seen
// from underneath through the glass), and an unmistakable twilight sky + starry
// zenith above a shimmering geometric sine-wave sea below so you physically watch
// sky and ocean roll 180 degrees around you over one lap.
import * as THREE from "./vendor/three.module.js";
import { VRButton } from "./vendor/VRButton.js";

const R = 32.0;          // wide, VR-comfortable radius (~1 deg roll per metre)
const W = 6.4;           // total strip width
const GLASS_W = 3.6;     // frosted translucent glass center width
const EYE_H = 1.65;
const TWO_PI = Math.PI * 2;
const FOUR_PI = Math.PI * 4;
const SUN_DIR = new THREE.Vector3(0.72, 0.24, -0.65).normalize();

const statusEl = document.getElementById("status");
const badgeEl = document.getElementById("lap-badge");
const hud = document.getElementById("hud");

// ---------- Renderer & Scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local");
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.05, 800);
const rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

// ---------- Open Twilight Sky Dome (stars + stylized clouds + warm amber sun above; deep abyss below) ----------
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  uniforms: {
    sunDir: { value: SUN_DIR.clone() },
    uTime: { value: 0 },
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
    uniform float uTime;
    varying vec3 vDir;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    void main() {
      vec3 d = normalize(vDir);
      float y = d.y;

      // Sky (above horizon): deep twilight blue-indigo zenith -> luminous pale teal-apricot horizon
      vec3 zenith = vec3(0.015, 0.055, 0.125);
      vec3 midSky = vec3(0.06, 0.21, 0.30);
      vec3 horizon = vec3(0.24, 0.44, 0.46);
      vec3 seaDeep = vec3(0.005, 0.025, 0.036);

      vec3 col;
      if (y >= 0.0) {
        col = mix(horizon, midSky, smoothstep(0.0, 0.22, y));
        col = mix(col, zenith, smoothstep(0.18, 0.85, y));

        // Subtle geometric high-altitude cloud bands (only in the sky!)
        float az = atan(d.z, d.x);
        float band1 = sin(az * 3.0 + uTime * 0.03) * 0.03 + 0.13;
        float band2 = cos(az * 5.0 - uTime * 0.02) * 0.025 + 0.24;
        float c1 = exp(-pow((y - band1) / 0.022, 2.0)) * (0.5 + 0.5 * sin(az * 4.0 + 1.2));
        float c2 = exp(-pow((y - band2) / 0.016, 2.0)) * (0.5 + 0.5 * cos(az * 6.0 - 0.5));
        col += vec3(0.55, 0.72, 0.74) * (c1 * 0.16 + c2 * 0.10);

        // Crisp minimalist starfield in the upper twilight sky
        vec2 starUv = vec2(az * 26.0, y * 42.0);
        vec2 cell = floor(starUv);
        vec2 f = fract(starUv) - 0.5;
        float h = hash(cell);
        if (h > 0.965 && y > 0.14) {
          float dist = length(f);
          float star = smoothstep(0.16, 0.02, dist) * smoothstep(0.14, 0.45, y);
          float twinkle = 0.75 + 0.25 * sin(uTime * 1.8 + h * 90.0);
          col += vec3(0.85, 0.96, 1.0) * star * twinkle * 0.9;
        }
      } else {
        col = mix(horizon * 0.55, seaDeep, pow(clamp(-y, 0.0, 1.0), 0.35));
      }

      // Warm amber sun & atmospheric glow above the horizon
      float sunDot = max(0.0, dot(d, sunDir));
      float horizonWarm = exp(-abs(y) * 9.0) * pow(max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z)))), 3.0);
      col += vec3(1.0, 0.48, 0.16) * horizonWarm * 0.38;
      col += vec3(1.0, 0.52, 0.18) * pow(sunDot, 14.0) * 0.6;
      col += vec3(1.0, 0.86, 0.62) * smoothstep(0.9968, 0.9992, sunDot) * 2.5;

      // Clean thin horizon line
      col += vec3(0.45, 0.78, 0.80) * exp(-abs(y) * 65.0) * 0.35;

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(520, 48, 32), skyMat);
scene.add(skyDome);

// ---------- Geometric Sine-Wave Sea (far below the strip, unmistakable vs sky!) ----------
const seaGeo = new THREE.PlaneGeometry(760, 760, 140, 140);
seaGeo.rotateX(-Math.PI / 2);
const seaMat = new THREE.ShaderMaterial({
  transparent: true,
  uniforms: {
    uTime: { value: 0 },
    sunDir: { value: SUN_DIR.clone() },
  },
  vertexShader: /* glsl */ `
    uniform float uTime;
    varying vec3 vWorldPos;
    varying float vWave;
    void main() {
      vec3 p = position;
      // Layered geometric sine waves (stylized architectural ocean)
      float w1 = sin(p.x * 0.085 + p.z * 0.04 + uTime * 0.85) * 1.45;
      float w2 = sin(p.z * 0.11 - p.x * 0.055 + uTime * 0.62) * 1.05;
      float w3 = cos((p.x + p.z) * 0.045 - uTime * 0.45) * 0.9;
      p.y += w1 + w2 + w3;
      vWave = (w1 + w2 + w3) / 3.4;
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 sunDir;
    uniform float uTime;
    varying vec3 vWorldPos;
    varying float vWave;
    void main() {
      // Compute crisp geometric facet normal via screen-space derivatives
      vec3 N = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
      vec3 V = normalize(cameraPosition - vWorldPos);
      float dist = length(vWorldPos.xz);
      float horizonFade = smoothstep(340.0, 120.0, dist);

      // Deep Prussian-teal troughs -> luminous cyan-teal crests
      vec3 trough = vec3(0.008, 0.042, 0.062);
      vec3 crest = vec3(0.04, 0.24, 0.30);
      vec3 col = mix(trough, crest, smoothstep(-0.7, 0.85, vWave));

      // Subtle crisp geometric wave-grid contour lines on crests
      float gridX = abs(fract(vWorldPos.x * 0.065) - 0.5);
      float gridZ = abs(fract(vWorldPos.z * 0.065) - 0.5);
      float line = smoothstep(0.47, 0.5, max(gridX, gridZ));
      col += vec3(0.10, 0.46, 0.52) * line * 0.22 * smoothstep(-0.2, 0.8, vWave);

      // Shimmering amber sun-path reflection across the geometric waves
      vec3 H = normalize(sunDir + V);
      float spec = pow(max(0.0, dot(N, H)), 32.0);
      col += vec3(1.0, 0.58, 0.22) * spec * 1.35;

      // Sky Fresnel glint
      float fres = pow(1.0 - max(0.0, dot(N, V)), 3.0);
      col += vec3(0.14, 0.42, 0.48) * fres * 0.45;

      gl_FragColor = vec4(col, horizonFade * 0.96);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
const seaMesh = new THREE.Mesh(seaGeo, seaMat);
seaMesh.position.y = -48;
scene.add(seaMesh);

// Lighting matching the twilight sky + warm sun + cyan sea bounce
scene.add(new THREE.HemisphereLight(0x9ae2e8, 0x0a2834, 0.9));
const sunLight = new THREE.DirectionalLight(0xffcf96, 1.9);
sunLight.position.copy(SUN_DIR).multiplyScalar(120);
scene.add(sunLight);
const seaBounce = new THREE.DirectionalLight(0x38cde0, 0.75);
seaBounce.position.set(-40, -60, 35);
scene.add(seaBounce);

// ---------- Exact Parametric Möbius Strip Math ----------
function mobiusPoint(u, v, out = new THREE.Vector3()) {
  const h = u * 0.5;
  const r = R + v * Math.cos(h);
  return out.set(r * Math.cos(u), v * Math.sin(h), r * Math.sin(u));
}

const _pu = new THREE.Vector3();
const _pv = new THREE.Vector3();
function mobiusFrame(u, v) {
  const eps = 1e-4;
  const pos = mobiusPoint(u, v, new THREE.Vector3());
  mobiusPoint(u + eps, v, _pu).sub(pos).normalize();
  mobiusPoint(u, v + eps, _pv).sub(pos).normalize();
  const normal = new THREE.Vector3().crossVectors(_pu, _pv).normalize(); // +Y (sky up) at u = 0
  const right = new THREE.Vector3().crossVectors(_pu, normal).normalize();
  return { pos, forward: _pu.clone(), right, normal };
}

function basisQuaternion(right, up, forward) {
  const m = new THREE.Matrix4().makeBasis(right, up, forward.clone().negate());
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

// ---------- Build the Architectural Möbius Strip Mesh ----------
function buildRibbonGeo(uSegs, vMin, vMax, vSegs, thick = 0) {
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
  roughness: 0.44,
  metalness: 0.08,
});

// Two crisp white architectural edge curbs
const leftCurb = new THREE.Mesh(buildRibbonGeo(220, -W / 2, -GLASS_W / 2, 1, 0.34), stoneMat);
const rightCurb = new THREE.Mesh(buildRibbonGeo(220, GLASS_W / 2, W / 2, 1, 0.34), stoneMat);
scene.add(leftCurb, rightCurb);

// Subtle transverse structural bridge ribs across the glass deck (gives great walking scale)
const ribGeo = new THREE.BoxGeometry(GLASS_W + 0.1, 0.06, 0.09);
const RIB_COUNT = 64;
const ribMesh = new THREE.InstancedMesh(ribGeo, stoneMat, RIB_COUNT);
{
  const m4 = new THREE.Matrix4();
  const s = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < RIB_COUNT; i++) {
    const u = (i / RIB_COUNT) * TWO_PI;
    const fr = mobiusFrame(u, 0);
    m4.compose(fr.pos, basisQuaternion(fr.right, fr.normal, fr.forward), s);
    ribMesh.setMatrixAt(i, m4);
  }
  ribMesh.instanceMatrix.needsUpdate = true;
}
scene.add(ribMesh);

// Frosted translucent glass center deck
const glassCanvas = document.createElement("canvas");
glassCanvas.width = 256;
glassCanvas.height = 256;
const gctx = glassCanvas.getContext("2d");
gctx.fillStyle = "rgba(180, 232, 238, 0.18)";
gctx.fillRect(0, 0, 256, 256);
gctx.strokeStyle = "rgba(215, 248, 250, 0.45)";
gctx.lineWidth = 3;
gctx.strokeRect(2, 2, 252, 252);
const glassTex = new THREE.CanvasTexture(glassCanvas);
glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping;
glassTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

const glassDeck = new THREE.Mesh(
  buildRibbonGeo(220, -GLASS_W / 2, GLASS_W / 2, 2, 0),
  new THREE.MeshStandardMaterial({
    map: glassTex,
    color: 0xc8f2f5,
    transparent: true,
    opacity: 0.32,
    roughness: 0.18,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
scene.add(glassDeck);

// Continuous glowing edge rail along the single 4*PI boundary (smooth orange <-> teal)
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
    const blend = 0.5 - 0.5 * Math.cos(u * 0.5);
    cTmp.copy(cOrange).lerp(cTeal, blend);
    cols.push(cTmp.r, cTmp.g, cTmp.b);
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  return new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
}
scene.add(buildBoundaryRail());

// ---------- Dedicated Start / Finish Threshold Gate at u = 0 ----------
// Full-width architectural portal + two-sided glowing threshold strip inlaid across
// the deck: crisp warm amber on Lap 1's face, diffused cyan ghost when seen through
// the glass from underneath at 360 degrees (Lap 2)!
function placeOnMobius(obj, u, v, lift = 0.17) {
  const fr = mobiusFrame(u, v);
  obj.position.copy(fr.pos).addScaledVector(fr.normal, lift);
  obj.quaternion.copy(basisQuaternion(fr.right, fr.normal, fr.forward));
  scene.add(obj);
  return obj;
}

const orangeGlow = new THREE.MeshBasicMaterial({ color: 0xff6a10 });
const tealGlow = new THREE.MeshBasicMaterial({ color: 0x14e8f5 });
const amberBarGlow = new THREE.MeshBasicMaterial({ color: 0xffa038, side: THREE.FrontSide });
const cyanBarGhost = new THREE.MeshBasicMaterial({
  color: 0x28dce8,
  transparent: true,
  opacity: 0.48,
  side: THREE.BackSide,
  depthWrite: false,
});
const darkMonolithMat = new THREE.MeshStandardMaterial({ color: 0x0a1c24, roughness: 0.2, metalness: 0.5 });

const startGate = new THREE.Group();
// Sleek full-width white architectural gantry spanning curb-to-curb
const gatePostL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.6, 0.28), stoneMat);
gatePostL.position.set(-W / 2 + 0.25, 2.3, 0);
const gatePostR = new THREE.Mesh(new THREE.BoxGeometry(0.28, 4.6, 0.28), stoneMat);
gatePostR.position.set(W / 2 - 0.25, 2.3, 0);
const gateTop = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.26, 0.28), stoneMat);
gateTop.position.set(0, 4.6, 0);
const gateTopStrip = new THREE.Mesh(new THREE.BoxGeometry(W - 0.6, 0.06, 0.32), orangeGlow);
gateTopStrip.position.set(0, 4.46, 0);
startGate.add(gatePostL, gatePostR, gateTop, gateTopStrip);

// Double-bar architectural threshold line inlaid across the full width of the deck
for (const zOff of [-0.22, 0.22]) {
  const barFront = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, 0.16), amberBarGlow);
  barFront.rotation.x = -Math.PI / 2;
  barFront.position.set(0, -0.125, zOff);
  const barGhost = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.3, 0.22), cyanBarGhost);
  barGhost.rotation.x = -Math.PI / 2;
  barGhost.position.set(0, -0.145, zOff);
  startGate.add(barFront, barGhost);
}
const START_GATE_U = 0.18;
placeOnMobius(startGate, START_GATE_U, 0);

// ---------- 4 Distinct Dual-Sided Landmarks (Sealed on Lap 1, Open Through Glass on Lap 2!) ----------
// Each sits on the frosted glass deck with solid same-side collisions on Lap 1 and
// plenty of open walking space around it; on Lap 2 you walk right over their open
// undersides to discover each secret interior.

function makeHollowShell(w, h, d, wallT, outerMat, innerMat = outerMat) {
  const g = new THREE.Group();
  const halfW = w / 2, halfD = d / 2;
  const sideGeo = new THREE.BoxGeometry(wallT, h, d);
  const wL = new THREE.Mesh(sideGeo, outerMat); wL.position.set(-halfW + wallT / 2, h / 2, 0);
  const wR = new THREE.Mesh(sideGeo, outerMat); wR.position.set(halfW - wallT / 2, h / 2, 0);
  const fbGeo = new THREE.BoxGeometry(w - wallT * 2, h, wallT);
  const wF = new THREE.Mesh(fbGeo, outerMat); wF.position.set(0, h / 2, halfD - wallT / 2);
  const wB = new THREE.Mesh(fbGeo, outerMat); wB.position.set(0, h / 2, -halfD + wallT / 2);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w, wallT, d), outerMat);
  roof.position.set(0, h - wallT / 2, 0);
  g.add(wL, wR, wF, wB, roof);
  if (innerMat !== outerMat) {
    const inRoof = new THREE.Mesh(new THREE.PlaneGeometry(w - wallT * 2, d - wallT * 2), innerMat);
    inRoof.rotation.x = Math.PI / 2;
    inRoof.position.set(0, h - wallT - 0.01, 0);
    g.add(inRoof);
  }
  return g;
}

const innerDarkMat = new THREE.MeshBasicMaterial({ color: 0x040d14, side: THREE.DoubleSide });

// Solid Lap-1 obstacle boxes in (u, v) strip coordinates so you walk around objects on Lap 1
// and walk freely OVER their open undersides on Lap 2!
const SOLID_OBSTACLES = [];
function registerObstacle(uCenter, localX, localZ, sx, sz) {
  // localX = +right = -v, localZ = -forward = -u * R
  SOLID_OBSTACLES.push({
    u: uCenter - localZ / R,
    v: -localX,
    halfU: (sz * 0.5) / R,
    halfV: sx * 0.5,
  });
}

// 1. 45° Pendulum Arch -> Hidden Live Analog Clock (showing real local time!) inside Pedestal
const U_PEND = Math.PI * 0.25;
const archGroup = new THREE.Group();
const pedShell = makeHollowShell(1.65, 1.15, 1.65, 0.12, stoneMat, innerDarkMat);
pedShell.position.set(-0.85, 0, 0);
registerObstacle(U_PEND, -0.85, 0, 1.65, 1.65);

const archPost = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.1, 0.4), stoneMat);
archPost.position.set(-1.35, 3.15, 0);
const archBeam = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.34, 0.4), stoneMat);
archBeam.position.set(-0.2, 5.08, 0);
const pendulumPivot = new THREE.Group();
pendulumPivot.position.set(0.85, 4.92, 0);
const pendRod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2.35, 8), stoneMat);
pendRod.position.y = -1.175;
const pendBob = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), orangeGlow);
pendBob.position.y = -2.35;
pendulumPivot.add(pendRod, pendBob);

// Hidden live analog clock face mounted face-down inside the sealed pedestal (visible ONLY on Lap 2!)
const clockCanvas = document.createElement("canvas");
clockCanvas.width = 512;
clockCanvas.height = 512;
const clockCtx = clockCanvas.getContext("2d");
const clockTex = new THREE.CanvasTexture(clockCanvas);
clockTex.colorSpace = THREE.SRGBColorSpace;
const clockDial = new THREE.Mesh(
  new THREE.PlaneGeometry(1.36, 1.36),
  new THREE.MeshBasicMaterial({ map: clockTex, side: THREE.FrontSide }),
);
// Face strictly downward (-Y) toward the glass floor so it's invisible from Lap 1
clockDial.rotation.x = Math.PI / 2;
clockDial.position.set(-0.85, 0.22, 0);
archGroup.add(pedShell, archPost, archBeam, pendulumPivot, clockDial);
placeOnMobius(archGroup, U_PEND, 0, 0.01);

function drawLiveClock(now) {
  const c = clockCtx;
  c.save();
  c.clearRect(0, 0, 512, 512);
  // Pre-mirror X so looking down through the glass on Lap 2 reads clockwise with 12 at top!
  c.translate(256, 256);
  c.scale(-1, 1);

  // Obsidian dial & glowing cyan rim
  c.fillStyle = "#040e15";
  c.beginPath();
  c.arc(0, 0, 240, 0, TWO_PI);
  c.fill();
  c.strokeStyle = "rgba(20, 232, 245, 0.72)";
  c.lineWidth = 6;
  c.stroke();

  // 12 crisp hour markers (cardinal 12/3/6/9 in warm amber)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TWO_PI - Math.PI / 2;
    const isCard = i % 3 === 0;
    c.strokeStyle = isCard ? "#ff8828" : "rgba(200, 244, 248, 0.75)";
    c.lineWidth = isCard ? 8 : 4;
    c.beginPath();
    c.moveTo(Math.cos(a) * (isCard ? 184 : 200), Math.sin(a) * (isCard ? 184 : 200));
    c.lineTo(Math.cos(a) * 224, Math.sin(a) * 224);
    c.stroke();
  }

  const ms = now.getMilliseconds();
  const sec = now.getSeconds() + ms / 1000;
  const min = now.getMinutes() + sec / 60;
  const hr = (now.getHours() % 12) + min / 60;

  const drawHand = (angle, len, width, color) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(angle) * len, Math.sin(angle) * len);
    c.stroke();
  };
  drawHand((hr / 12) * TWO_PI - Math.PI / 2, 118, 12, "#e8f8fa");
  drawHand((min / 60) * TWO_PI - Math.PI / 2, 168, 8, "#14e8f5");
  drawHand((sec / 60) * TWO_PI - Math.PI / 2, 194, 4, "#ff6a10");

  // Center jewel
  c.fillStyle = "#ff8828";
  c.beginPath();
  c.arc(0, 0, 12, 0, TWO_PI);
  c.fill();
  c.restore();
  clockTex.needsUpdate = true;
}

// 2. 135° True 1 : 4 : 9 Black 2001 Monolith (0.55 x 2.20 x 4.95 m, thin 4 cm walls!)
//    Lap 1: iconic sealed matte-black 1:4:9 slab resting cleanly on the glass.
//    Lap 2 (through the narrow open bottom slit): deep vertical HAL-9000 memory bay of blinking data slats!
const U_MONO = Math.PI * 0.75;
const MONO_X = 0.92;
const MONO_T = 0.55;  // 1
const MONO_W = 2.20;  // 4
const MONO_H = 4.95;  // 9
const monoGroup = new THREE.Group();
const monoShell = makeHollowShell(MONO_T, MONO_H, MONO_W, 0.04, darkMonolithMat, innerDarkMat);
monoShell.position.set(MONO_X, 0, 0);
monoGroup.add(monoShell);
registerObstacle(U_MONO, MONO_X, 0, MONO_T, MONO_W);

// Narrow vertical memory-bay slats arranged cleanly inside the 0.47 x 2.12 m slit
const monoBlinkLights = [];
const slatGeo = new THREE.BoxGeometry(0.18, 0.08, 0.26);
for (let row = 0; row < 9; row++) {
  for (let col = 0; col < 5; col++) {
    const isCyan = (row + col) % 2 === 0;
    const mat = new THREE.MeshBasicMaterial({ color: isCyan ? 0x14e8f5 : 0xff7a1a });
    const slat = new THREE.Mesh(slatGeo, mat);
    const lz = -0.82 + col * 0.41;
    const ly = 0.38 + row * 0.49;
    const lx = MONO_X + (row % 2 === 0 ? -0.09 : 0.09);
    slat.position.set(lx, ly, lz);
    monoGroup.add(slat);
    monoBlinkLights.push({
      mesh: slat,
      phase: row * 1.1 + col * 1.9,
      speed: 1.4 + ((row * 5 + col) % 6) * 0.55,
    });
  }
}
// Thin vertical glowing spine inside the narrow monolith
const monoSpine = new THREE.Mesh(new THREE.BoxGeometry(0.03, MONO_H - 0.5, 0.03), tealGlow);
monoSpine.position.set(MONO_X, MONO_H * 0.5, 0);
monoGroup.add(monoSpine);
placeOnMobius(monoGroup, U_MONO, 0, 0.01);

// 3. 225° Enclosed Two-Sided Escher Stairway (now alone with generous walking room on the right!)
const U_STAIR = Math.PI * 1.25;
const stairGroup = new THREE.Group();
const STAIR_X = -0.88;
const STAIR_W = 1.32;
const STEP_N = 7;
const STEP_H = 0.36;
const STEP_D = 0.46;
const STAIR_LEN = STEP_N * STEP_D;
const STAIR_MAX_H = STEP_N * STEP_H;

for (let s = 0; s < STEP_N; s++) {
  const step = new THREE.Mesh(new THREE.BoxGeometry(STAIR_W - 0.16, 0.52, STEP_D + 0.02), stoneMat);
  step.position.set(STAIR_X, 0.26 + s * STEP_H + 0.18, STAIR_LEN * 0.5 - (s + 0.5) * STEP_D);
  stairGroup.add(step);
}
for (const side of [-1, 1]) {
  for (let s = 0; s < STEP_N; s++) {
    const wallH = (s + 1) * STEP_H + 0.36;
    const sw = new THREE.Mesh(new THREE.BoxGeometry(0.12, wallH, STEP_D + 0.02), stoneMat);
    sw.position.set(STAIR_X + side * (STAIR_W / 2 - 0.06), wallH / 2, STAIR_LEN * 0.5 - (s + 0.5) * STEP_D);
    stairGroup.add(sw);
  }
}
const backWall = new THREE.Mesh(new THREE.BoxGeometry(STAIR_W, STAIR_MAX_H + 0.36, 0.14), stoneMat);
backWall.position.set(STAIR_X, (STAIR_MAX_H + 0.36) / 2, -STAIR_LEN * 0.5 - 0.06);
stairGroup.add(backWall);
registerObstacle(U_STAIR, STAIR_X, 0, STAIR_W, STAIR_LEN + 0.14);

const stairBallTop = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 14), orangeGlow);
const stairBallUnder = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 14), tealGlow);
stairGroup.add(stairBallTop, stairBallUnder);
placeOnMobius(stairGroup, U_STAIR, 0, 0.01);

// 4. 315° Dedicated ON <-> NO Vertical Glass Plaque (replaces White Pavilion, plenty of room!)
const U_ONNO = Math.PI * 1.75;
const onNoGroup = new THREE.Group();
function makeOnNoTexture() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 512, 256);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 22;
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  ctx.beginPath();
  ctx.roundRect(96, 52, 112, 152, 56);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(304, 204);
  ctx.lineTo(304, 52);
  ctx.lineTo(416, 204);
  ctx.lineTo(416, 52);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const onNoTex = makeOnNoTexture();
const onNoMat = new THREE.ShaderMaterial({
  transparent: true,
  side: THREE.DoubleSide,
  depthWrite: false,
  uniforms: {
    uMap: { value: onNoTex },
    uSide: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform float uSide;
    varying vec2 vUv;
    void main() {
      vec4 t = texture2D(uMap, vUv);
      vec3 cAmber = vec3(1.0, 0.56, 0.16);
      vec3 cCyan = vec3(0.10, 0.92, 1.0);
      vec3 col = mix(cAmber, cCyan, uSide);
      float glassAlpha = 0.16;
      vec3 outCol = mix(col * 0.25, col * 1.4, t.a);
      gl_FragColor = vec4(outCol, max(glassAlpha, t.a * 0.95));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
const onNoFrame = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.05), onNoMat);
onNoFrame.position.set(1.05, 1.35, 0);
const onNoPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), darkMonolithMat);
onNoPost.position.set(2.22, 1.05, 0);
onNoGroup.add(onNoFrame, onNoPost);
registerObstacle(U_ONNO, 1.15, 0, 2.25, 0.35);
placeOnMobius(onNoGroup, U_ONNO, 0, 0.01);

// ---------- Companion Rolling Sphere ----------
const companionBall = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 16), orangeGlow);
scene.add(companionBall);

// ---------- Two-Sided Stylized Geometric Footprints ----------
// Front face (the side you walked on): crisp warm amber geometric sole (forefoot + heel).
// Back face (seen THROUGH the frosted glass from the inverted side): soft diffused cyan-teal
// ghost sole, so you immediately tell your current-side steps apart from your other-side steps!
function makeFootprintTexture(isGhost) {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, 128, 256);

  if (isGhost) {
    ctx.filter = "blur(5px)";
    ctx.fillStyle = "rgba(38, 218, 232, 0.52)";
    ctx.strokeStyle = "rgba(120, 242, 250, 0.45)";
    ctx.lineWidth = 4;
  } else {
    ctx.fillStyle = "rgba(255, 162, 76, 0.92)";
    ctx.strokeStyle = "rgba(255, 230, 190, 0.95)";
    ctx.lineWidth = 3;
  }

  // Stylized geometric forefoot sole (clean architectural shape)
  ctx.beginPath();
  ctx.moveTo(40, 26);
  ctx.quadraticCurveTo(64, 12, 88, 26);
  ctx.quadraticCurveTo(98, 62, 90, 118);
  ctx.quadraticCurveTo(84, 144, 64, 146);
  ctx.quadraticCurveTo(44, 144, 38, 118);
  ctx.quadraticCurveTo(30, 62, 40, 26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Separated geometric heel pad
  ctx.beginPath();
  ctx.roundRect(40, 164, 48, 66, 22);
  ctx.fill();
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAX_PRINTS = 160;
const printGeo = new THREE.PlaneGeometry(0.28, 0.56);
// FrontSide = crisp warm amber on your side; BackSide = frosted cyan ghost seen through the glass!
const printFrontMat = new THREE.MeshBasicMaterial({
  map: makeFootprintTexture(false),
  transparent: true,
  side: THREE.FrontSide,
  depthWrite: false,
});
const printGhostMat = new THREE.MeshBasicMaterial({
  map: makeFootprintTexture(true),
  transparent: true,
  side: THREE.BackSide,
  depthWrite: false,
});
const printFrontMesh = new THREE.InstancedMesh(printGeo, printFrontMat, MAX_PRINTS);
const printGhostMesh = new THREE.InstancedMesh(printGeo, printGhostMat, MAX_PRINTS);
printFrontMesh.count = printGhostMesh.count = 0;
printFrontMesh.frustumCulled = printGhostMesh.frustumCulled = false;
scene.add(printFrontMesh, printGhostMesh);

let printHead = 0;
let printTotal = 0;
let lastPrintU = 0.02;
let leftFoot = true;
const printTrailU = []; // stores u values (0..4*PI) for the minimap trail
const _printM4 = new THREE.Matrix4();
const _printQ = new THREE.Quaternion();
const _printS = new THREE.Vector3();
const _flatRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

function dropFootprint(u, v) {
  const isLeft = leftFoot;
  leftFoot = !leftFoot;
  const fr = mobiusFrame(u, v + (isLeft ? -0.24 : 0.24));
  const posFront = fr.pos.clone().addScaledVector(fr.normal, 0.04);
  const posGhost = fr.pos.clone().addScaledVector(fr.normal, 0.015);
  _printQ.copy(basisQuaternion(fr.right, fr.normal, fr.forward)).multiply(_flatRot);
  // Keep scale strictly positive so FrontSide/BackSide triangle winding never inverts!
  _printS.set(1, 1, 1);

  _printM4.compose(posFront, _printQ, _printS);
  printFrontMesh.setMatrixAt(printHead, _printM4);

  _printM4.compose(posGhost, _printQ, _printS);
  printGhostMesh.setMatrixAt(printHead, _printM4);

  printHead = (printHead + 1) % MAX_PRINTS;
  printTotal = Math.min(MAX_PRINTS, printTotal + 1);
  printFrontMesh.count = printGhostMesh.count = printTotal;
  printFrontMesh.instanceMatrix.needsUpdate = true;
  printGhostMesh.instanceMatrix.needsUpdate = true;
  printTrailU.push(u);
  if (printTrailU.length > MAX_PRINTS) printTrailU.shift();
}

// ---------- 3D Isometric Möbius Mini-Map ----------
const mapCanvas = document.getElementById("minimap");
const mapCtx = mapCanvas.getContext("2d");
const MAP_LANDMARKS = [
  { u: START_GATE_U, color: "#ffa038", isStart: true }, // Start / Finish Gate
  { u: Math.PI * 0.25, color: "#ff6a10" },              // Pendulum Arch
  { u: Math.PI * 0.75, color: "#14e8f5" },              // Teal Monolith
  { u: Math.PI * 1.25, color: "#e8f4f6" },              // Escher Stairs
  { u: Math.PI * 1.75, color: "#14e8f5" },              // Beacon Spire
];

// ---------- Tiny 3D Holographic Möbius Strip on Left VR Hand ----------
// A real ~18 cm 3D miniature Möbius ribbon hovering above your left palm in VR,
// showing the Start Gate, all 4 landmarks, your footprint trail, and a glowing dot
// on whichever side of the ribbon you're currently standing on!
const MINI_SCALE = 0.0028;
const vrMiniRoot = new THREE.Group();
vrMiniRoot.position.set(0, 0.09, -0.05);
vrMiniRoot.rotation.set(0.35, 0, 0);
vrMiniRoot.visible = false;

const vrMiniModel = new THREE.Group();
vrMiniModel.scale.setScalar(MINI_SCALE);
vrMiniRoot.add(vrMiniModel);

// Translucent 3D miniature ribbon + wireframe edge
const miniRibbon = new THREE.Mesh(
  buildRibbonGeo(96, -W / 2, W / 2, 1, 0),
  new THREE.MeshBasicMaterial({
    color: 0x9cecf2,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
vrMiniModel.add(miniRibbon);

// Miniature boundary rail
vrMiniModel.add(buildBoundaryRail());

// Miniature Start/Finish Gate + 4 landmark pins on the 3D hologram
for (const lm of MAP_LANDMARKS) {
  const fr = mobiusFrame(lm.u, 0);
  if (lm.isStart) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(W * 1.15, 0.9, 1.1),
      new THREE.MeshBasicMaterial({ color: 0xffa038 }),
    );
    bar.position.copy(fr.pos).addScaledVector(fr.normal, 0.6);
    bar.quaternion.copy(basisQuaternion(fr.right, fr.normal, fr.forward));
    vrMiniModel.add(bar);
  } else {
    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 10, 8),
      new THREE.MeshBasicMaterial({ color: lm.color }),
    );
    pin.position.copy(fr.pos).addScaledVector(fr.normal, 2.2);
    vrMiniModel.add(pin);
  }
}

// Miniature live footprint trail dots
const vrMiniTrailMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });
const vrMiniTrail = new THREE.InstancedMesh(new THREE.SphereGeometry(0.6, 8, 6), vrMiniTrailMat, MAX_PRINTS);
vrMiniTrail.count = 0;
vrMiniTrail.frustumCulled = false;
vrMiniModel.add(vrMiniTrail);

// Miniature live YOU marker (amber on Lap 1, cyan on Lap 2, white in Float)
const vrMiniYouMat = new THREE.MeshBasicMaterial({ color: 0xff8828 });
const vrMiniYou = new THREE.Mesh(new THREE.SphereGeometry(1.85, 14, 10), vrMiniYouMat);
vrMiniModel.add(vrMiniYou);

const vrHands = { left: null, right: null };
let vrMiniOpen = true;
let vrLeftY = false;

function updateVRMiniRibbon() {
  if (!vrMiniRoot.visible) return;
  const isLap1 = state.u < TWO_PI;
  vrMiniYouMat.color.setHex(state.mode === "float" ? 0xffffff : isLap1 ? 0xff8828 : 0x14e8f5);
  if (state.mode === "walk") {
    const fr = mobiusFrame(state.u, state.v);
    vrMiniYou.position.copy(fr.pos).addScaledVector(fr.normal, 2.4);
  } else {
    vrMiniYou.position.copy(state.floatPos);
  }
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < printTrailU.length; i++) {
    const fr = mobiusFrame(printTrailU[i], 0);
    m4.makeTranslation(fr.pos.x + fr.normal.x * 0.9, fr.pos.y + fr.normal.y * 0.9, fr.pos.z + fr.normal.z * 0.9);
    vrMiniTrail.setMatrixAt(i, m4);
  }
  vrMiniTrail.count = printTrailU.length;
  vrMiniTrail.instanceMatrix.needsUpdate = true;
}

// Project a 3D world point on/near the Möbius strip to a clean tilted isometric 2D view
function projectMap(p) {
  // Tilt 38 deg forward and rotate slightly so the 180-deg Möbius twist is clearly visible
  const rotY = 0.55;
  const rx = p.x * Math.cos(rotY) - p.z * Math.sin(rotY);
  const rz = p.x * Math.sin(rotY) + p.z * Math.cos(rotY);
  const tilt = 0.68;
  const py = p.y * Math.cos(tilt) - rz * Math.sin(tilt);
  const depth = p.y * Math.sin(tilt) + rz * Math.cos(tilt);
  const scale = 3.2;
  return { x: 148 + rx * scale, y: 142 - py * scale, depth };
}

function drawMinimap() {
  if (mapCanvas.hidden) return;
  const c = mapCtx;
  c.clearRect(0, 0, 296, 296);

  // Draw the Möbius ribbon as depth-sorted translucent quads so the twist reads clearly
  const segs = 72;
  const quads = [];
  for (let i = 0; i < segs; i++) {
    const u0 = (i / segs) * TWO_PI;
    const u1 = ((i + 1) / segs) * TWO_PI;
    const p00 = projectMap(mobiusPoint(u0, -W * 0.65));
    const p01 = projectMap(mobiusPoint(u0, W * 0.65));
    const p11 = projectMap(mobiusPoint(u1, W * 0.65));
    const p10 = projectMap(mobiusPoint(u1, -W * 0.65));
    const avgDepth = (p00.depth + p01.depth + p11.depth + p10.depth) * 0.25;
    const fr = mobiusFrame((u0 + u1) * 0.5, 0);
    // Brighten quads facing up/viewer
    const face = fr.normal.y * 0.5 + 0.5;
    quads.push({ p00, p01, p11, p10, avgDepth, face });
  }
  quads.sort((a, b) => a.avgDepth - b.avgDepth);

  for (const q of quads) {
    c.beginPath();
    c.moveTo(q.p00.x, q.p00.y);
    c.lineTo(q.p01.x, q.p01.y);
    c.lineTo(q.p11.x, q.p11.y);
    c.lineTo(q.p10.x, q.p10.y);
    c.closePath();
    const alpha = 0.14 + q.face * 0.24;
    c.fillStyle = `rgba(180, 232, 238, ${alpha.toFixed(2)})`;
    c.fill();
    c.strokeStyle = "rgba(180, 235, 240, 0.22)";
    c.lineWidth = 1;
    c.stroke();
  }

  // Draw footprint trail (amber on Lap 1, cyan on Lap 2)
  for (let i = 0; i < printTrailU.length; i++) {
    const u = printTrailU[i];
    const fr = mobiusFrame(u, 0);
    const pt = projectMap(fr.pos.clone().addScaledVector(fr.normal, 0.6));
    c.fillStyle = u < TWO_PI ? "rgba(255, 162, 76, 0.75)" : "rgba(38, 224, 238, 0.75)";
    c.beginPath();
    c.arc(pt.x, pt.y, 2.4, 0, TWO_PI);
    c.fill();
  }

  // Draw Start/Finish threshold + 4 landmarks (with stems along their upright normal)
  for (const lm of MAP_LANDMARKS) {
    const fr = mobiusFrame(lm.u, 0);
    if (lm.isStart) {
      const pL = projectMap(mobiusPoint(lm.u, -W * 0.72));
      const pR = projectMap(mobiusPoint(lm.u, W * 0.72));
      c.strokeStyle = "#ffa038";
      c.lineWidth = 4.5;
      c.beginPath();
      c.moveTo(pL.x, pL.y);
      c.lineTo(pR.x, pR.y);
      c.stroke();
    } else {
      const base = projectMap(fr.pos);
      const tip = projectMap(fr.pos.clone().addScaledVector(fr.normal, 4.2));
      c.strokeStyle = lm.color;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(base.x, base.y);
      c.lineTo(tip.x, tip.y);
      c.stroke();
      c.fillStyle = lm.color;
      c.beginPath();
      c.arc(tip.x, tip.y, 4.2, 0, TWO_PI);
      c.fill();
    }
  }

  // Draw current viewer position & side indicator
  const isLap1 = state.u < TWO_PI;
  const userCol = state.mode === "float" ? "#ffffff" : isLap1 ? "#ff8828" : "#14e8f5";
  let userPt, headPt;
  if (state.mode === "walk") {
    const fr = mobiusFrame(state.u, state.v);
    userPt = projectMap(fr.pos.clone().addScaledVector(fr.normal, 1.5));
    camera.getWorldDirection(_fwd);
    headPt = projectMap(fr.pos.clone().addScaledVector(fr.normal, 1.5).addScaledVector(_fwd, 6.0));
  } else {
    userPt = projectMap(state.floatPos);
    camera.getWorldDirection(_fwd);
    headPt = projectMap(state.floatPos.clone().addScaledVector(_fwd, 6.0));
  }
  // Facing vector tick
  c.strokeStyle = userCol;
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(userPt.x, userPt.y);
  c.lineTo(headPt.x, headPt.y);
  c.stroke();
  // Player dot with crisp white halo
  c.fillStyle = userCol;
  c.strokeStyle = "#ffffff";
  c.lineWidth = 2.5;
  c.beginPath();
  c.arc(userPt.x, userPt.y, 6.5, 0, TWO_PI);
  c.fill();
  c.stroke();

  // Bottom status inside minimap: clearly shows Side 1 (amber) vs Side 2 (cyan)
  c.fillStyle = "rgba(225, 245, 245, 0.85)";
  c.font = "600 20px -apple-system, system-ui, sans-serif";
  c.textAlign = "center";
  c.textBaseline = "bottom";
  const label = state.mode === "float" ? "FLOAT · ZERO-G" : isLap1 ? "LAP 1 · UPRIGHT" : "LAP 2 · INVERTED";
  c.fillText(label, 148, 282);
}

// ---------- Player State: Walk (manual by default, starting just behind Start Gate!) ----------
const START_U = 0.02; // ~5 m behind the Start Gate at u = 0.18 so you walk straight through it!
const state = {
  mode: "walk",
  autoWalk: false, // manual by default; click Auto or press Space to cruise
  hasMoved: false,
  u: START_U,
  v: 0.0,
  yaw: 0,
  pitch: -0.05,
  floatPos: new THREE.Vector3(),
  floatVel: new THREE.Vector3(),
  floatQuat: new THREE.Quaternion(),
};

const buttons = {
  mode: document.getElementById("mode"),
  auto: document.getElementById("auto"),
  map: document.getElementById("map-btn"),
  reset: document.getElementById("reset"),
};
function syncUI() {
  buttons.mode.textContent = state.mode === "walk" ? "Walk" : "Float";
  buttons.mode.setAttribute("aria-pressed", String(state.mode === "float"));
  buttons.auto.setAttribute("aria-pressed", String(state.autoWalk));
  buttons.auto.style.display = state.mode === "walk" ? "" : "none";
  buttons.map.setAttribute("aria-pressed", String(!mapCanvas.hidden));
}

function setMode(next) {
  if (next === state.mode) return;
  if (next === "float") {
    const fr = mobiusFrame(state.u, state.v);
    state.floatPos.copy(fr.pos).addScaledVector(fr.normal, EYE_H + 0.2);
    state.floatVel.copy(fr.normal).multiplyScalar(3.5);
    state.floatQuat.copy(camera.getWorldQuaternion(new THREE.Quaternion()));
  } else {
    state.yaw = 0;
    state.pitch = -0.08;
  }
  state.mode = next;
  syncUI();
}
buttons.mode.onclick = () => setMode(state.mode === "walk" ? "float" : "walk");
buttons.auto.onclick = () => {
  state.autoWalk = !state.autoWalk;
  state.hasMoved = true;
  syncUI();
};
buttons.map.onclick = () => {
  mapCanvas.hidden = !mapCanvas.hidden;
  syncUI();
};
buttons.reset.onclick = () => {
  state.mode = "walk";
  state.u = START_U;
  state.v = 0;
  state.yaw = 0;
  state.pitch = -0.05;
  state.autoWalk = false;
  state.hasMoved = false;
  printHead = printTotal = 0;
  printFrontMesh.count = printGhostMesh.count = 0;
  printTrailU.length = 0;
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
  else if (e.key === " " && state.mode === "walk") { state.autoWalk = !state.autoWalk; state.hasMoved = true; syncUI(); e.preventDefault(); }
  else if (k === "m") { buttons.map.click(); e.preventDefault(); }
  else if (k === "r") { buttons.reset.click(); e.preventDefault(); }
  else if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "shift"].includes(k)) {
    state.hasMoved = true;
    e.preventDefault();
  }
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());

// Auto-hide HUD (stays visible briefly at start so user sees controls, then hides cleanly)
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
  vrMiniOpen = true;
  state.mode = "walk";
  state.autoWalk = false; // manual by default in VR too; right trigger toggles Auto
  if (vrHands.left) {
    vrHands.left.add(vrMiniRoot);
    vrMiniRoot.visible = true;
  }
  syncUI();
});
renderer.xr.addEventListener("sessionend", () => {
  vrHands.left = vrHands.right = null;
  vrMiniRoot.visible = false;
});
for (let i = 0; i < 2; i++) {
  const ctrl = renderer.xr.getController(i);
  ctrl.addEventListener("connected", (e) => {
    const hand = e.data?.handedness;
    if (hand === "left" || hand === "right") {
      vrHands[hand] = ctrl;
      if (hand === "left") {
        ctrl.add(vrMiniRoot);
        vrMiniRoot.visible = renderer.xr.isPresenting && vrMiniOpen;
      }
    }
  });
  ctrl.addEventListener("disconnected", () => {
    if (vrHands.left === ctrl) {
      vrHands.left = null;
      vrMiniRoot.visible = false;
    }
    if (vrHands.right === ctrl) vrHands.right = null;
  });
  ctrl.addEventListener("select", () => {
    if (performance.now() - vrStartAt < 400) return;
    if (vrHands.left === ctrl) return;
    if (state.mode === "walk") { state.autoWalk = !state.autoWalk; state.hasMoved = true; syncUI(); }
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

  // Update animated twilight sky & geometric sine-wave sea
  skyMat.uniforms.uTime.value = elapsed;
  seaMat.uniforms.uTime.value = elapsed;

  // Animate landmarks & their hidden Lap 2 interiors
  const now = new Date();
  const secSmooth = now.getSeconds() + now.getMilliseconds() / 1000;
  // Swing pendulum in real 1-second sync with the hidden live clock inside its pedestal!
  pendulumPivot.rotation.z = Math.sin(secSmooth * Math.PI) * 0.48;
  drawLiveClock(now);

  // Blinking HAL-style data slats hidden inside the narrow 1:4:9 Black Monolith
  for (const b of monoBlinkLights) {
    b.mesh.visible = Math.sin(elapsed * b.speed + b.phase) > -0.15;
  }

  // Two-sided enclosed Escher staircase balls (orange on top, hidden teal bouncing inside underbelly!)
  const sPhase = (elapsed * 0.65) % 1;
  const sIdx = sPhase * (STEP_N - 1);
  const sHop = Math.abs(Math.sin(sIdx * Math.PI));
  stairBallTop.position.set(STAIR_X, 0.88 + sIdx * STEP_H + sHop * 0.24, STAIR_LEN * 0.5 - (sIdx + 0.5) * STEP_D);
  const sIdx2 = (1 - sPhase) * (STEP_N - 1);
  const sHop2 = Math.abs(Math.sin(sIdx2 * Math.PI));
  stairBallUnder.position.set(STAIR_X, 0.14 + sIdx2 * STEP_H - sHop2 * 0.12, STAIR_LEN * 0.5 - (sIdx2 + 0.5) * STEP_D);

  // Smoothly shift the ON <-> NO plaque color between Lap 1 amber and Lap 2 cyan
  const targetSide = state.u < TWO_PI ? 0 : 1;
  onNoMat.uniforms.uSide.value += (targetSide - onNoMat.uniforms.uSide.value) * (1 - Math.exp(-4 * dt));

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
          if (Math.abs(ax) > 0.15) { inRight += ax; state.hasMoved = true; }
          if (Math.abs(ay) > 0.15) { inFwd -= ay; state.hasMoved = true; }
          const grip = Boolean(gp.buttons[1]?.pressed || gp.buttons[4]?.pressed);
          if (performance.now() - vrStartAt > 400 && grip && !vrLeftGrip) {
            setMode(state.mode === "walk" ? "float" : "walk");
          }
          vrLeftGrip = grip;
          const yBtn = Boolean(gp.buttons[5]?.pressed);
          if (performance.now() - vrStartAt > 400 && yBtn && !vrLeftY) {
            vrMiniOpen = !vrMiniOpen;
            vrMiniRoot.visible = vrMiniOpen;
          }
          vrLeftY = yBtn;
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
    // Project live camera look direction onto the strip's tangent plane so movement
    // always follows your current POV (both mouse-look on Desktop and head-turn in VR!).
    const fr0 = mobiusFrame(state.u, state.v);
    camera.getWorldDirection(_fwd);
    _fwd.addScaledVector(fr0.normal, -_fwd.dot(fr0.normal));
    if (_fwd.lengthSq() > 1e-4) _fwd.normalize();
    else _fwd.copy(fr0.forward);
    _right.crossVectors(_fwd, fr0.normal).normalize();

    _move.set(0, 0, 0).addScaledVector(_fwd, inFwd).addScaledVector(_right, inRight);
    if (_move.lengthSq() > 1) _move.normalize();

    const hasInput = inFwd !== 0 || inRight !== 0;
    const moveU = hasInput ? _move.dot(fr0.forward) * 5.2 : state.autoWalk ? 3.2 : 0;
    // fr0.right points along -v, so +right decreases v
    const moveV = hasInput ? -_move.dot(fr0.right) * 4.2 : 0;
    state.u = ((state.u + (moveU / R) * dt) % FOUR_PI + FOUR_PI) % FOUR_PI;
    state.v = THREE.MathUtils.clamp(state.v + moveV * dt, -W / 2 + 0.65, W / 2 - 0.65);

    // Same-side-only solid collisions: on Lap 1 you slide around landmarks;
    // on Lap 2 they're on the other side of the glass so you walk freely over their open undersides!
    if (state.u < TWO_PI) {
      const padV = 0.42;
      const padU = padV / R;
      for (const ob of SOLID_OBSTACLES) {
        let du = state.u - ob.u;
        if (du > Math.PI) du -= TWO_PI;
        if (du < -Math.PI) du += TWO_PI;
        const dv = state.v - ob.v;
        const limU = ob.halfU + padU;
        const limV = ob.halfV + padV;
        if (Math.abs(du) < limU && Math.abs(dv) < limV) {
          const penU = (limU - Math.abs(du)) * R;
          const penV = limV - Math.abs(dv);
          if (penU < penV) {
            state.u = ((ob.u + Math.sign(du || 1) * limU) % FOUR_PI + FOUR_PI) % FOUR_PI;
          } else {
            state.v = THREE.MathUtils.clamp(ob.v + Math.sign(dv || 1) * limV, -W / 2 + 0.65, W / 2 - 0.65);
          }
        }
      }
    }

    // Drop two-sided stylized footprints every ~1.4 metres along the strip
    const du = Math.abs(state.u - lastPrintU);
    if (du > 1.4 / R && du < 1.0) {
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

    if (!state.hasMoved) {
      badgeEl.textContent = "WASD to walk · Drag to look · Space auto-walk";
    } else {
      const lap = state.u < TWO_PI ? 1 : 2;
      const deg = Math.round((state.u / FOUR_PI) * 360);
      badgeEl.textContent = lap === 1
        ? `Lap 1 / 2 · ${deg}° · Amber steps on your side`
        : `Lap 2 / 2 · ${deg}° · Cyan ghost steps underneath the glass`;
    }
  } else {
    // Zero-G Float off the strip so you can admire the full Möbius ribbon, sky, sea & footprint trail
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
  if (inVR) updateVRMiniRibbon();
  else drawMinimap();
  renderer.render(scene, camera);
});

statusEl.remove();
