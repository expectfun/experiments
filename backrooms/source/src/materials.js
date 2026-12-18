import * as THREE from 'three';

// Every surface is shaded procedurally: wallpaper, carpet, ceiling tiles, pool tiles.
// Lighting comes from an analytic grid of fluorescent panels, so hundreds of lights
// cost nothing beyond a 3x3 neighbourhood loop per fragment.

export const KIND = { WALL: 0, CARPET: 1, CEILING: 2, TILE: 3, WOOD: 4, FLAT: 5, SIGN: 6, CONCRETE: 7 };

export const globalUniforms = {
  uTime: { value: 0 },
  uViewH: { value: 720 },
  // the UV flashlight, in world space
  uUVPos: { value: new THREE.Vector3() },
  uUVDir: { value: new THREE.Vector3(0, 0, -1) },
  uUVOn: { value: 0 },
};

const vertexShader = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
  mat4 m = modelMatrix;
#ifdef USE_INSTANCING
  m = m * instanceMatrix;
#endif
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(m) * normal);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const common = /* glsl */ `
uniform float uTime;
uniform float uCeilY, uFloorY;
uniform vec2 uSpacing, uOffset, uPanel;
uniform vec3 uLightColor;
uniform float uLightI, uAmbient, uFlicker, uDead, uEmissive, uStains;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uPeriodZ, uPeriodZ0;
uniform float uWater;
uniform vec2 uBlackC;   // the ending: panels farther than uBlackR from uBlackC are dead
uniform float uBlackR;
uniform vec3 uSunDir;
uniform float uSunI;
uniform float uSky;
uniform vec3 uUVPos, uUVDir;
uniform float uUVOn;

// how strongly the UV flashlight hits point p (0..1)
float uvCone(vec3 p) {
  vec3 d = p - uUVPos;
  float dist = length(d) + 1e-4;
  return uUVOn * smoothstep(.9, .965, dot(d / dist, uUVDir)) * (1. - smoothstep(5., 13., dist));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x),
             mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; }
  return s;
}

// Wrap z for seamlessly looping spaces (the endless corridor).
vec3 wrapP(vec3 p) {
  if (uPeriodZ > 0.) p.z = mod(p.z - uPeriodZ0, uPeriodZ) + uPeriodZ0;
  return p;
}

float panelPower(vec2 id) {
  if (distance((id + .5) * uSpacing + uOffset, uBlackC) > uBlackR) return 0.;
  float h = hash12(id * 1.37 + 11.);
  if (h < uDead) return 0.;
  if (h < uDead + uFlicker) {
    float t = uTime * (6. + h * 25.);
    return step(.38, noise(vec2(t, h * 50.))) * .8 + .2 * noise(vec2(t * 3., h * 9.));
  }
  return 1.;
}

vec3 panelLight(vec3 p, vec3 n) {
  if (uLightI <= 0.) return vec3(0.);
  vec2 g = (p.xz - uOffset) / uSpacing;
  vec2 base = floor(g);
  float sum = 0.;
  for (int i = -1; i <= 1; i++)
  for (int j = -1; j <= 1; j++) {
    vec2 id = base + vec2(i, j);
    vec3 L = vec3((id.x + .5) * uSpacing.x + uOffset.x, uCeilY - .02, (id.y + .5) * uSpacing.y + uOffset.y);
    vec3 d = L - p;
    float d2 = dot(d, d);
    vec3 l = d * inversesqrt(d2);
    float lam = max(dot(n, l), 0.);
    float em = max(l.y, 0.);
    sum += panelPower(id) * lam * (.25 + .75 * em) / (d2 + .6);
  }
  return sum * uLightColor * uLightI;
}

// Open-air sky: depends only on view direction, so it survives vertical seams.
vec3 skyColor(vec3 d) {
  vec3 c = mix(uFogColor * .18, uFogColor, smoothstep(-.55, .04, d.y));
  c = mix(c, uFogColor * 1.45 + .04, smoothstep(.04, .9, d.y));
  c += uLightColor * (pow(max(dot(d, uSunDir), 0.), 60.) * 3. + pow(max(dot(d, uSunDir), 0.), 6.) * .25);
  return c;
}

vec3 applyFog(vec3 col) {
  vec3 d = vWorld - cameraPosition;
  float dist = length(d);
  float f = 1. - exp(-pow(uFogDensity * dist, 1.6));
  return mix(col, uSky > .5 ? skyColor(d / dist) : uFogColor, f);
}
`;

const fragmentShader = /* glsl */ `
uniform int uKind;
uniform vec3 uColor;
uniform float uEmit;
uniform sampler2D uMap;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
${common}

void main() {
  vec3 n = normalize(vNormal);
  vec3 p = wrapP(vWorld);
  vec3 an = abs(n);
  // world-space planar coordinate along the surface
  vec2 st = an.x > .5 ? vec2(p.z, p.y) : an.y > .5 ? p.xz : vec2(p.x, p.y);
  vec3 col = uColor;
  vec3 emissive = vec3(0.);
  float rough = 1.;
  float alpha = 1.;

  if (uKind == 0) {
    // mono-yellow wallpaper
    vec3 base = vec3(.78, .58, .2);
    float lines = smoothstep(.44, .5, abs(fract(st.x * 3.) - .5));
    vec2 c = fract(st * vec2(6., 6.)) - .5;
    float motif = smoothstep(.14, .09, abs(c.x) + abs(c.y));
    col = base * (1. - .07 * lines - .07 * motif);
    col *= .93 + .07 * noise(st * 40.);
    float stain = smoothstep(.58, .82, fbm(st * vec2(.6, 1.1) + 3.7)) * uStains;
    col *= 1. - .22 * stain;
    float drip = smoothstep(.55, .85, fbm(vec2(st.x * 2.5, st.y * .25))) * smoothstep(uCeilY - 1.6, uCeilY, p.y);
    col *= 1. - .3 * drip * uStains;
    if (p.y - uFloorY < .11 && an.y < .5) col = vec3(.3, .2, .08);
  } else if (uKind == 1) {
    // damp carpet
    vec3 base = vec3(.42, .3, .11);
    col = base * (.82 + .3 * fbm(p.xz * 9.));
    col *= 1. - uStains * (.18 * (fbm(p.xz * .35) - .5) * 2. + .28 * smoothstep(.6, .82, fbm(p.xz * .22 + 9.)));
  } else if (uKind == 2) {
    // drop ceiling tiles
    vec2 gg = abs(fract(p.xz / .6) - .5);
    float line = smoothstep(.465, .485, max(gg.x, gg.y));
    col = vec3(.7, .64, .48) * (1. - .45 * line) * (.92 + .08 * noise(p.xz * 30.));
    col *= 1. - .25 * uStains * smoothstep(.62, .8, fbm(p.xz * .5));
  } else if (uKind == 3) {
    // pool tiles
    vec2 gg = abs(fract(st / .2) - .5);
    float grout = smoothstep(.455, .475, max(gg.x, gg.y));
    col = mix(vec3(.88, .91, .92), vec3(.55, .64, .67), grout);
    col *= .96 + .04 * noise(floor(st / .2) * 7.3);
    rough = mix(.15, 1., grout);
  } else if (uKind == 4) {
    col = vec3(.33, .22, .13) * (.8 + .25 * noise(vec2(st.x * 2., st.y * 40.)));
  } else if (uKind == 6) {
    vec4 t = texture2D(uMap, vUv);
    col = uColor * t.rgb;
    emissive = uColor * t.rgb * uEmit;
    alpha = t.a;
  } else if (uKind == 7) {
    // weathered concrete
    vec2 q = an.y > .5 ? p.xz : st;
    col = vec3(.56, .53, .48) * (.8 + .3 * fbm(q * 1.7)) * (.94 + .06 * noise(q * 45.));
  }

  // fluorescent panels baked into the ceiling plane
  if (n.y < -.5 && abs(p.y - uCeilY) < .06) {
    vec2 g = (p.xz - uOffset) / uSpacing;
    vec2 local = (fract(g) - .5) * uSpacing;
    vec2 q = abs(local) - uPanel * .5;
    if (max(q.x, q.y) < 0.) {
      float diffuser = .9 + .1 * smoothstep(.3, .5, abs(fract(local.x * 12.) - .5));
      emissive = uLightColor * panelPower(floor(g)) * uEmissive * diffuser;
      col = vec3(.05);
    } else if (max(q.x, q.y) < .04) {
      col = vec3(.55, .55, .5);
    }
  }

  vec3 light = panelLight(p, n) + uAmbient * uLightColor * (.75 + .25 * n.y);
  light += uSunI * uLightColor * max(dot(n, uSunDir), 0.);
  light += uvCone(vWorld) * vec3(.32, .1, .85) * .55;

  // cheap ambient occlusion at floor and ceiling junctions
  if (an.y < .5) {
    light *= mix(.45, 1., smoothstep(0., .45, p.y - uFloorY));
    light *= mix(.6, 1., smoothstep(0., .5, uCeilY - p.y));
  }

  // caustics under the water line
  if (p.y < uWater) {
    vec2 cp = p.xz * 1.6;
    float c1 = noise(cp + vec2(uTime * .35, uTime * .2));
    float c2 = noise(cp * 1.3 - vec2(uTime * .25, -uTime * .3));
    float caustic = pow(1. - abs(c1 - c2), 10.);
    col *= vec3(.55, .82, .9);
    light += caustic * 1.6 * uLightColor;
  }

  // a touch of sheen on glossy tiles
  if (rough < .5) {
    vec3 v = normalize(cameraPosition - vWorld);
    vec3 r = reflect(-v, n);
    light += pow(max(r.y, 0.), 24.) * .5 * uLightColor;
  }

  vec3 outc = col * light + emissive;
  gl_FragColor = vec4(applyFog(outc), alpha);
#include <tonemapping_fragment>
#include <colorspace_fragment>

}`;

const waterFragment = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
uniform vec3 uRipples[RIPPLES]; // xz = where a jet lands, y = strength
${common}
void main() {
  vec2 q = vWorld.xz;
  float h1 = noise(q * 1.2 + uTime * vec2(.3, .2));
  float h2 = noise(q * 2.3 - uTime * vec2(.2, .35));
  vec3 n = vec3((h1 - .5) * .25 + (h2 - .5) * .15, 1., (h2 - .5) * .25);
  float foam = 0.;
  for (int i = 0; i < RIPPLES; i++) {
    vec2 d = q - uRipples[i].xz;
    float r = length(d) + 1e-4;
    float k = uRipples[i].y * exp(-r * 1.4);
    n.xz += d / r * cos(r * 16. - uTime * 9.) * k * .35;
    foam += k * smoothstep(.45, 0., r);
  }
  n = normalize(n);
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.);
  vec3 r = reflect(-v, n);
  vec3 sky = uLightColor * (.6 + 2.2 * pow(max(r.y, 0.), 6.) * step(.5, noise(r.xz / max(r.y, .1) * 1.3 + 3.)));
  vec3 deep = vec3(.05, .32, .38) * (uAmbient + .6);
  vec3 col = mix(deep, sky, fres);
  float a = mix(.55, .95, fres);
  col = mix(col, uLightColor * (uAmbient + .9), clamp(foam, 0., .8));
  a = max(a, clamp(foam, 0., .9));
  gl_FragColor = vec4(applyFog(col), a);
#include <tonemapping_fragment>
#include <colorspace_fragment>

}`;

// Fountain droplets: every particle replays a ballistic arc computed on the GPU,
// so the whole fountain is one draw call and costs nothing on the CPU.
const dropVertex = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVel;
attribute vec3 aLife; // x = lifetime, y = phase, z = size
uniform float uTime;
uniform float uViewH;
uniform float uWater;
varying vec3 vWorld;
varying float vFade;
void main() {
  float t = mod(uTime + aLife.y * aLife.x, aLife.x);
  vec3 p = aOrigin + aVel * t + vec3(0., -4.9, 0.) * t * t;
  vWorld = p;
  vFade = smoothstep(0., .06, t) * smoothstep(aLife.x, aLife.x * .8, t);
  vec4 mv = viewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  // droplets vanish as they enter the pool
  float alive = step(uWater - .02, p.y);
  gl_PointSize = alive * aLife.z * uViewH * projectionMatrix[1][1] * .5 / max(-mv.z, .05);
}`;

const dropFragment = /* glsl */ `
varying vec3 vWorld;
varying float vFade;
varying vec3 vNormal;
varying vec2 vUv;
${common}
void main() {
  vec2 c = gl_PointCoord * 2. - 1.;
  float r2 = dot(c, c);
  if (r2 > 1.) discard;
  // bright core, darker refractive rim: reads on white tiles and against fog
  vec3 core = vec3(.85, .97, 1.) * (uAmbient + 1.1);
  vec3 rim = vec3(.18, .42, .5) * (uAmbient + .7);
  vec3 col = mix(core, rim, smoothstep(.15, .95, r2)) * uLightColor;
  gl_FragColor = vec4(applyFog(col), .75 * vFade * (1. - .4 * r2));
#include <tonemapping_fragment>
#include <colorspace_fragment>

}`;

export function droplets(cell) {
  return new THREE.ShaderMaterial({
    uniforms: { ...cell, uViewH: globalUniforms.uViewH },
    vertexShader: dropVertex,
    fragmentShader: dropFragment,
    transparent: true,
    depthWrite: false,
  });
}

export function makeCell(opts) {
  return {
    uTime: globalUniforms.uTime,
    uCeilY: { value: opts.ceil ?? 2.7 },
    uFloorY: { value: opts.floor ?? 0 },
    uSpacing: { value: new THREE.Vector2(...(opts.spacing ?? [2.4, 2.4])) },
    uOffset: { value: new THREE.Vector2(...(opts.offset ?? [0, 0])) },
    uPanel: { value: new THREE.Vector2(...(opts.panel ?? [0.6, 1.2])) },
    uLightColor: { value: new THREE.Color(...(opts.lightColor ?? [1, 0.9, 0.66])) },
    uLightI: { value: opts.lightI ?? 2.2 },
    uAmbient: { value: opts.ambient ?? 0.12 },
    uFlicker: { value: opts.flicker ?? 0.06 },
    uDead: { value: opts.dead ?? 0.04 },
    uEmissive: { value: opts.emissive ?? 3 },
    uStains: { value: opts.stains ?? 1 },
    uFogColor: { value: new THREE.Color(...(opts.fogColor ?? [0.2, 0.15, 0.05])) },
    uFogDensity: { value: opts.fogDensity ?? 0.032 },
    uPeriodZ: { value: opts.periodZ ?? 0 },
    uPeriodZ0: { value: opts.periodZ0 ?? 0 },
    uWater: { value: opts.water ?? -100 },
    uSunDir: { value: new THREE.Vector3(...(opts.sunDir ?? [0, 1, 0])).normalize() },
    uSunI: { value: opts.sunI ?? 0 },
    uSky: { value: opts.sky ? 1 : 0 },
    uBlackC: { value: new THREE.Vector2() },
    uBlackR: { value: 1e5 },
    uUVPos: globalUniforms.uUVPos,
    uUVDir: globalUniforms.uUVDir,
    uUVOn: globalUniforms.uUVOn,
  };
}

// Fluorescent ink: invisible until the UV flashlight touches it.
// uShape 1 draws a footprint procedurally; 0 uses the alpha of uMap (writing).
const inkFragment = /* glsl */ `
uniform sampler2D uMap;
uniform float uShape;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
${common}
void main() {
  float m;
  if (uShape > .5) {
    vec2 u = vUv * 2. - 1.;
    float sole = smoothstep(1., .75, length((u - vec2(.05, .3)) / vec2(.8, .6)));
    float heel = smoothstep(1., .75, length((u - vec2(0., -.6)) / vec2(.6, .36)));
    m = max(sole, heel) * (.45 + .55 * noise(vWorld.xz * 37. + vWorld.y * 11.));
  } else {
    m = texture2D(uMap, vUv).a;
  }
  float c = uvCone(vWorld);
  if (m * c < .01) discard;
  vec3 col = vec3(.45, 1., .82) * 2.2;
  gl_FragColor = vec4(applyFog(col), m * c * .92);
#include <tonemapping_fragment>
#include <colorspace_fragment>

}`;

export function ink(cell, map = null) {
  return new THREE.ShaderMaterial({
    uniforms: { ...cell, uMap: { value: map }, uShape: { value: map ? 0 : 1 } },
    vertexShader,
    fragmentShader: inkFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
}

export function sky(cell) {
  return new THREE.ShaderMaterial({
    uniforms: { ...cell },
    vertexShader,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld; varying vec3 vNormal; varying vec2 vUv;
      ${common}
      void main() { gl_FragColor = vec4(skyColor(normalize(vWorld - cameraPosition)), 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
 }`,
    side: THREE.BackSide,
    depthWrite: true,
  });
}

export function surface(cell, kind, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...cell,
      uKind: { value: kind },
      uColor: { value: new THREE.Color(...(extra.color ?? [1, 1, 1])) },
      uMap: { value: extra.map ?? null },
      uEmit: { value: extra.emit ?? 2.5 },
    },
    vertexShader,
    fragmentShader,
    transparent: !!extra.decal,
    depthWrite: !extra.decal,
  });
}

export function water(cell, ripples = [new THREE.Vector3(0, 0, 0)]) {
  return new THREE.ShaderMaterial({
    uniforms: { ...cell, uRipples: { value: ripples } },
    defines: { RIPPLES: ripples.length },
    vertexShader,
    fragmentShader: waterFragment,
    transparent: true,
    depthWrite: false,
  });
}

export function signTexture(text, fg = '#7dff9a', bg = '#06120a', w = 512, h = 160, font = 'bold 110px Helvetica, Arial, sans-serif') {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 6);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
