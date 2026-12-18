import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

// WebXR mode.
//
// The player's logical position (player.pos, the "eye") keeps driving collisions,
// portals and gravity exactly as on desktop. The headset rig is re-placed around it
// every frame, and real head movement in the room is fed in as ordinary movement,
// so walking through a portal in your living room teleports you like the stick does.

const EYE = 1.6;
const RT_SCALE = 0.6; // portal images per eye, relative to the eye's resolution
const Y = new THREE.Vector3(0, 1, 0);

export function setupVR({ renderer, scene, camera, player, portals, game, moveBy, globalUniforms, onEnd, sound }) {
  const xr = renderer.xr;
  xr.enabled = true;
  xr.setReferenceSpaceType('local-floor');
  xr.setFramebufferScaleFactor(0.9);
  xr.cameraAutoUpdate = false;

  const button = VRButton.createButton(renderer);
  button.id = 'vrbutton';
  document.body.appendChild(button);
  button.addEventListener('click', () => sound.start());
  // only show the button when there is a headset to enter
  if (!navigator.xr) button.remove();
  else navigator.xr.isSessionSupported('immersive-vr').then((ok) => { if (!ok) button.remove(); }, () => button.remove());

  const rig = new THREE.Group();
  scene.add(rig);

  // ── hands ──
  const flashlight = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.16, 16), new THREE.MeshBasicMaterial({ color: 0x1c1b22 }));
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.03;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.017, 16), new THREE.MeshBasicMaterial({ color: 0x5a3a90 }));
  lens.position.z = -0.051;
  lens.rotation.y = Math.PI;
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 2.4, 24, 1, true).translate(0, -1.2, 0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7a3cff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.z = -0.05;
  flashlight.add(body, lens, beam);

  const paperCanvas = document.createElement('canvas');
  paperCanvas.width = 512;
  paperCanvas.height = 680;
  const paperTex = new THREE.CanvasTexture(paperCanvas);
  paperTex.colorSpace = THREE.SRGBColorSpace;
  // the paper draws on top of everything, so it never sinks into a wall and stays readable through the ending fade
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.266), new THREE.MeshBasicMaterial({ map: paperTex, color: 0xb8b2a0, depthTest: false }));
  paper.renderOrder = 1000;
  // the ending: the world fades to black around your head
  const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 12), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false }));
  fade.renderOrder = 999;
  fade.visible = false;
  camera.add(fade);
  paper.position.set(0, 0.07, -0.1);
  paper.rotation.x = -0.9;
  let paperKey = '';

  const hands = {};
  for (const i of [0, 1]) {
    const c = xr.getController(i);
    c.addEventListener('connected', (e) => {
      hands[e.data.handedness] = c;
      c.add(e.data.handedness === 'left' ? paper : flashlight);
      if (e.data.handedness === 'right') game.setFlashlight(c);
    });
    c.addEventListener('disconnected', () => {
      c.clear();
      if (hands.right === c) game.setFlashlight(null);
    });
    c.addEventListener('selectstart', () => sound.start()); // a trigger press also counts as a gesture
    rig.add(c);
  }

  function drawPaper(title, text) {
    const key = title + text;
    if (key === paperKey) return;
    paperKey = key;
    const g = paperCanvas.getContext('2d');
    g.fillStyle = '#e8e1cc';
    g.fillRect(0, 0, 512, 680);
    g.fillStyle = '#2a2833';
    g.font = '20px "Courier New", monospace';
    g.globalAlpha = 0.55;
    g.fillText(title.toUpperCase(), 34, 52);
    g.globalAlpha = 1;
    g.font = '27px "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive';
    let y = 100;
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(' ')) {
        const test = line ? `${line} ${word}` : word;
        if (g.measureText(test).width > 444 && line) {
          g.fillText(line, 34, y);
          y += 34;
          line = word;
        } else line = test;
      }
      g.fillText(line, 34, y);
      y += para ? 34 : 18;
    }
    paperTex.needsUpdate = true;
  }

  // ── session ──
  let active = false;
  const hPrev = new THREE.Vector3();
  let hValid = false;
  xr.addEventListener('sessionstart', () => {
    game.setInteractKey('A');
    active = true;
    hValid = false;
    rig.add(camera);
    portals.maxDepth = 2;
    portals.maxRenders = 4; // per eye
    xr.setFoveation(1);
    document.getElementById('overlay').style.display = 'none';
    sound.start();
  });
  xr.addEventListener('sessionend', () => {
    game.setInteractKey('E');
    fade.visible = false;
    active = false;
    rig.remove(camera);
    portals.maxDepth = 5;
    portals.maxRenders = 18;
    game.setFlashlight(null);
    onEnd();
  });

  // ── input ──
  const pressed = new Map();
  let turnArmed = true;
  function readInput() {
    const out = { move: [0, 0], turn: 0, run: false, edges: [] };
    for (const src of xr.getSession()?.inputSources ?? []) {
      const gp = src.gamepad;
      if (!gp) continue;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
      if (src.handedness === 'left') {
        out.move = ax;
        out.run = !!gp.buttons[3]?.pressed;
      } else out.turn = ax[0];
      gp.buttons.forEach((b, i) => {
        const id = `${src.handedness}${i}`;
        if (b.pressed && !pressed.get(id)) out.edges.push(id);
        pressed.set(id, b.pressed);
      });
    }
    return out;
  }

  // ── per frame ──
  const Q = new THREE.Quaternion(), qy = new THREE.Quaternion();
  const up = new THREE.Vector3(), delta = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), tmp = new THREE.Vector3();

  function placeRig() {
    Q.copy(player.frame).multiply(qy.setFromAxisAngle(Y, player.yaw));
    up.set(0, 1, 0).applyQuaternion(player.frame);
    rig.quaternion.copy(Q);
    // feet under the logical eye, minus where the head is inside the play space
    rig.position.copy(player.pos).addScaledVector(up, -EYE).sub(tmp.set(hPrev.x, 0, hPrev.z).applyQuaternion(Q));
    rig.updateMatrixWorld(true);
    xr.updateCamera(camera);
  }

  function frame(dt) {
    placeRig();
    const h = camera.position; // head, in rig space
    const input = readInput();

    delta.set(0, 0, 0);
    // during the ending the rig stays put: your head moves freely, the world doesn't follow
    if (!game.state.ended) {
      if (hValid) delta.set(h.x - hPrev.x, 0, h.z - hPrev.z).applyQuaternion(Q);
      hPrev.copy(h);
      hValid = true;
    }

    const [mx, my] = input.move;
    if (Math.hypot(mx, my) > 0.15) {
      camera.getWorldDirection(fwd);
      fwd.addScaledVector(up, -fwd.dot(up)).normalize();
      right.crossVectors(fwd, up);
      const speed = (input.run ? 3.8 : 1.9) * dt;
      delta.addScaledVector(fwd, -my * speed).addScaledVector(right, mx * speed);
    }
    moveBy(delta, dt);

    // snap turn, 30° per flick
    if (Math.abs(input.turn) > 0.7 && turnArmed) {
      player.yaw -= Math.sign(input.turn) * (Math.PI / 6);
      turnArmed = false;
    } else if (Math.abs(input.turn) < 0.3) turnArmed = true;

    for (const id of input.edges) {
      if (id === 'right0') game.action('uv');
      if (id === 'right4') game.action('interact');
      if (id === 'right5') sound.toggle();
      if (id === 'left0' || id === 'left4' || id === 'left5') game.action('journal');
    }

    placeRig();
    game.update(dt);

    // the paper in your left hand: the latest note, the journal, or a hint
    const s = game.state;
    beam.visible = s.uv;
    const target = 0; // the ending now plays out in the room itself
    fade.material.opacity += (target - fade.material.opacity) * Math.min(1, dt * (s.ended ? 0.6 : 3));
    fade.visible = fade.material.opacity > 0.01;
    if (s.card) drawPaper(s.card.title, s.card.text);
    else if (s.journalOpen) drawPaper(`notes ${s.collected.size}/6`, game.journalText());
    else drawPaper(`notes ${s.collected.size}/6`, game.hint() || 'trigger (right): violet light\nA: close / interact\ntrigger (left): notes\nB: sound on / off');
    paper.visible = !!(s.card || s.journalOpen || game.hint());

    const eyes = xr.getCamera().cameras;
    const vp = eyes[0].viewport;
    globalUniforms.uViewH.value = vp.w;
    portals.setSize(vp.z * RT_SCALE, vp.w * RT_SCALE);
    portals.renderEyes(eyes);
    renderer.render(scene, camera);
  }

  return { isActive: () => active, frame };
}
