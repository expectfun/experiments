import * as THREE from 'three';

// A portal is a rectangle in space. Its local +Z is the "front": you walk into it
// from the front and come out of the front of its destination.
//
// Rendering: for every portal visible from a camera we place a virtual camera
// behind the destination, render the world from there (clipped by an oblique
// near plane at the destination), and paint that image on the portal in screen space.
// This recurses, which is what makes the endless corridor endless.

const FLIP = new THREE.Matrix4().makeRotationY(Math.PI);

const portalVertex = /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// vp is the viewport the portal is drawn into: the whole target on desktop,
// one eye's half of the framebuffer in VR.
const portalFragment = /* glsl */ `
uniform sampler2D map;
uniform vec4 vp;
uniform float useMap;
uniform vec3 fallback;
void main() {
  vec3 c = useMap > .5 ? texture2D(map, (gl_FragCoord.xy - vp.xy) / vp.zw).rgb : fallback;
  gl_FragColor = vec4(c, 1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>

}`;

export class Portal {
  constructor({ name, position, yaw, roll = 0, width, height, fallback = [0.3, 0.27, 0.16], render = true }) {
    this.name = name;
    this.width = width;
    this.height = height;
    // roll turns the portal upside down: whoever walks through comes out on the ceiling
    this.matrix = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(roll)).setPosition(position);
    this.inverse = this.matrix.clone().invert();
    this.normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    this.position = position.clone();
    this.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.normal, this.position);
    this.dest = null;
    this.transfer = new THREE.Matrix4();
    this.corners = [
      [-1, -1], [1, -1], [1, 1], [-1, 1],
    ].map(([sx, sy]) => new THREE.Vector3((sx * width) / 2, (sy * height) / 2, 0).applyMatrix4(this.matrix));
    this.box = new THREE.Box3().setFromPoints(this.corners);

    this.mesh = null;
    if (render) {
      // An open box behind the plane, seen from inside. Flat when far, deep when the
      // camera is about to cross, so the near plane never slices through the portal.
      const geo = new THREE.BoxGeometry(width, height, 1);
      geo.translate(0, 0, -0.5);
      this.material = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: null },
          vp: { value: new THREE.Vector4(0, 0, 1, 1) },
          useMap: { value: 0 },
          fallback: { value: new THREE.Color(...fallback) },
        },
        vertexShader: portalVertex,
        fragmentShader: portalFragment,
        side: THREE.BackSide,
      });
      const hidden = new THREE.MeshBasicMaterial({ visible: false });
      // BoxGeometry groups: +x, -x, +y, -y, +z (open front), -z
      this.mesh = new THREE.Mesh(geo, [this.material, this.material, this.material, this.material, hidden, this.material]);
      this.mesh.matrixAutoUpdate = false;
      this.mesh.frustumCulled = false;
      this.updateDepth(0.001);
    }
  }

  linkTo(dest) {
    this.dest = dest;
    this.transfer.copy(dest.matrix).multiply(FLIP).multiply(this.inverse);
    this.transferQuat = new THREE.Quaternion().setFromRotationMatrix(this.transfer);
    return this;
  }

  updateDepth(d) {
    const m = new THREE.Matrix4().makeScale(1, 1, d);
    this.mesh.matrix.copy(this.matrix).multiply(m);
    this.mesh.matrixWorld.copy(this.mesh.matrix);
  }

  localOf(v, out = new THREE.Vector3()) {
    return out.copy(v).applyMatrix4(this.inverse);
  }

  inside(local, margin = 0) {
    return Math.abs(local.x) < this.width / 2 - margin && Math.abs(local.y) < this.height / 2 - margin;
  }
}

const _v = new THREE.Vector3();
const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();

export class PortalRenderer {
  constructor(renderer, scene, portals) {
    this.renderer = renderer;
    this.scene = scene;
    this.portals = portals;
    this.targets = new Map();
    this.cams = [];
    this.size = new THREE.Vector2(1, 1);
    // budgets; VR lowers them (two eyes, a phone-class GPU)
    this.maxDepth = 5;
    this.maxRenders = 18;
    this.eyes = null;
    for (const p of portals) {
      if (!p.mesh) continue;
      scene.add(p.mesh);
      // In a stereo render three.js draws the scene once per eye; pick that eye's image.
      p.mesh.onBeforeRender = (_r, _s, cam) => {
        if (!this.eyes) return;
        const e = cam === this.eyes[1] ? 1 : 0;
        const rt = p.eyeMaps?.[e];
        const u = p.material.uniforms;
        u.map.value = rt ? rt.texture : null;
        u.useMap.value = rt ? 1 : 0;
        u.vp.value.copy(cam.viewport);
        p.material.uniformsNeedUpdate = true;
      };
    }
  }

  setSize(w, h) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    for (const t of this.targets.values()) t.setSize(w, h);
  }

  target(key) {
    if (!this.targets.has(key)) {
      this.targets.set(key, new THREE.WebGLRenderTarget(this.size.x, this.size.y, { type: THREE.HalfFloatType, depthBuffer: true }));
    }
    return this.targets.get(key);
  }

  virtualCamera(depth, src, portal) {
    const cam = (this.cams[depth] ??= new THREE.PerspectiveCamera());
    cam.near = src.near;
    cam.far = src.far;
    _m.multiplyMatrices(portal.transfer, src.matrixWorld);
    _m.decompose(cam.position, cam.quaternion, cam.scale);
    cam.updateMatrixWorld(true);
    cam.baseProjection = (cam.baseProjection ?? new THREE.Matrix4()).copy(src.baseProjection ?? src.projectionMatrix);
    cam.projectionMatrix.copy(cam.baseProjection);

    // Oblique near plane: clip everything behind the destination portal.
    const plane = portal.dest.plane.clone().applyMatrix4(cam.matrixWorldInverse);
    const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = cam.projectionMatrix.elements;
    const q = new THREE.Vector4(
      (Math.sign(c.x) + e[8]) / e[0],
      (Math.sign(c.y) + e[9]) / e[5],
      -1,
      (1 + e[10]) / e[14],
    );
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x;
    e[6] = c.y;
    e[10] = c.z + 1;
    e[14] = c.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.clipPortal = portal.dest;
    return cam;
  }

  visibleFrom(cam) {
    const pos = _p.setFromMatrixPosition(cam.matrixWorld);
    const proj = cam.baseProjection ?? cam.projectionMatrix;
    _frustum.setFromProjectionMatrix(_m.multiplyMatrices(proj, cam.matrixWorldInverse));
    const out = [];
    for (const p of this.portals) {
      if (!p.mesh || !p.dest) continue;
      if (p.plane.distanceToPoint(pos) <= 0) continue;
      if (!_frustum.intersectsBox(p.box)) continue;
      // must lie beyond the clip plane; coplanar portals (the Penrose seam) are skipped
      if (cam.clipPortal && !p.corners.some((c) => cam.clipPortal.plane.distanceToPoint(c) > 0.01)) continue;
      out.push(p);
    }
    out.sort((a, b) => a.position.distanceToSquared(pos) - b.position.distanceToSquared(pos));
    return out;
  }

  // flatten the portal box when far, deepen it when the camera is about to step through
  updateDepths(cam) {
    const pos = _p.setFromMatrixPosition(cam.matrixWorld);
    for (const p of this.portals) {
      if (!p.mesh) continue;
      const local = p.localOf(pos, _v);
      p.updateDepth(local.z < 0.8 && p.inside(local) ? 1 : 0.001);
    }
  }

  // Desktop: one camera, rendered into the composer's buffer.
  render(camera, target) {
    this.count = 0;
    this.eyes = null;
    camera.baseProjection = null;
    for (const p of this.portals) if (p.material) p.material.uniforms.vp.value.set(0, 0, this.size.x, this.size.y);
    this.renderView(camera, 0, target);
  }

  // Stereo (VR, or the ?stereo=1 preview): render what every visible portal shows,
  // separately for each eye, and leave the final two-eye draw to three.js.
  renderEyes(eyes) {
    this.count = 0;
    this.eyes = eyes;
    const restore = this.renderer.getRenderTarget();
    const xrEnabled = this.renderer.xr.enabled;
    this.renderer.xr.enabled = false; // otherwise render() swaps in the headset camera
    const perEye = eyes.map((eye, e) => {
      this.count = 0; // each eye gets the full budget
      eye.baseProjection = null;
      const maps = new Map();
      const visible = this.visibleFrom(eye);
      for (let i = 0; i < visible.length && this.count < this.maxRenders; i++) {
        this.count++;
        const vc = this.virtualCamera(1, eye, visible[i]);
        const rt = this.target(`eye${e}-${i}`);
        this.renderView(vc, 1, rt);
        maps.set(visible[i], rt);
      }
      return maps;
    });
    this.renderer.xr.enabled = xrEnabled;
    this.renderer.setRenderTarget(restore);
    this.updateDepths(eyes[0]);
    for (const p of this.portals) {
      if (!p.mesh) continue;
      p.eyeMaps = perEye.map((m) => m.get(p));
      p.mesh.visible = p.eyeMaps.some(Boolean);
    }
    this.onBeforeView?.(0);
  }

  renderView(cam, depth, target) {
    const visible = this.visibleFrom(cam);
    const rendered = [];
    for (let i = 0; i < visible.length; i++) {
      const p = visible[i];
      if (depth >= this.maxDepth || this.count >= this.maxRenders) break;
      this.count++;
      const vc = this.virtualCamera(depth + 1, cam, p);
      const rt = this.target(`${depth}-${i}`);
      this.renderView(vc, depth + 1, rt);
      rendered.push([p, rt]);
    }

    const eyes = this.eyes;
    this.eyes = null; // nested renders are mono
    this.updateDepths(cam);
    for (const p of this.portals) {
      if (!p.mesh) continue;
      p.mesh.visible = visible.includes(p);
      p.material.uniforms.useMap.value = 0;
      p.material.uniforms.vp.value.set(0, 0, this.size.x, this.size.y);
    }
    for (const [p, rt] of rendered) {
      p.material.uniforms.map.value = rt.texture;
      p.material.uniforms.useMap.value = 1;
    }
    this.onBeforeView?.(depth);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, cam);
    this.eyes = eyes;
  }
}

const _p = new THREE.Vector3();
