// The civilians: unarmed people caught in the fight, the don't-shoot actors of the action levels. The
// same build and joints as the grunt (about 1.8 m tall, facing +z, feet at the origin) and the same
// sheet layout, but no weapon: they stand and walk with their hands up, and drop and cover their
// heads when frightened or hit. Two looks, both far from the enemies' drab camouflage:
//   worker: a white hard hat and a yellow safety vest with pale reflective bands over navy work clothes;
//   tech:   no hat, short dark hair, a pale blue-gray shirt, khaki trousers and an ID card on a lanyard.
// No red and no strong green: the laser detector reads red as shots.
import * as THREE from 'three';
import { box, cloth, deg, grain, limb, mat, paint } from './kit.js';

const THIGH = 0.43, SHIN = 0.43, ANKLE = 0.09;
const UPPER = 0.29, FORE = 0.27;
const SHOULDER = [0.2, 0.24, 0];

const LOOKS = {
  worker: { shirt: '#34425c', legs: '#283041', vest: '#c8b23a', band: '#d9dcd6', boots: '#3a3027', hat: '#e4e2da', hair: null },
  tech: { shirt: '#93a6bc', legs: '#6e6655', vest: null, band: null, boots: '#2c2925', hat: null, hair: '#2b221b' },
};

function faceTexture(seed) {
  // The sphere's front (+z) is at u = 0.25. A plain, worried face: raised brows, open mouth.
  return paint(256, 128, (x, w, h) => {
    const skin = x.createLinearGradient(0, 0, 0, h);
    skin.addColorStop(0, '#c4977a');
    skin.addColorStop(0.6, '#b38469');
    skin.addColorStop(1, '#8a6250');
    x.fillStyle = skin;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 8, seed);
    const cx = w * 0.25;
    x.fillStyle = 'rgba(50,32,22,0.7)';
    for (const s of [-1, 1]) {
      x.save();
      x.translate(cx + s * 13, h * 0.4);
      x.rotate(s * 0.25);
      x.fillRect(-8, -2, 16, 4);
      x.restore();
    }
    x.fillStyle = '#e2dad0';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.ellipse(cx + s * 13, h * 0.5, 6, 3.4, 0, 0, 7);
      x.fill();
    }
    x.fillStyle = '#2a1d14';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.arc(cx + s * 13, h * 0.5, 2.4, 0, 7);
      x.fill();
    }
    x.fillStyle = 'rgba(80,50,35,0.45)';
    x.fillRect(cx - 3, h * 0.53, 6, 12);
    x.fillStyle = 'rgba(55,30,24,0.85)';
    x.beginPath();
    x.ellipse(cx, h * 0.76, 6, 3.5, 0, 0, 7);
    x.fill();
  });
}

/** The jaw: the face's lower skin and the open mouth at its front (u = 0.25); the eyes belong to the skull alone. */
function jawTexture(seed) {
  return paint(128, 64, (x, w, h) => {
    const skin = x.createLinearGradient(0, 0, 0, h);
    skin.addColorStop(0, '#b38469');
    skin.addColorStop(1, '#8a6250');
    x.fillStyle = skin;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 8, seed);
    x.fillStyle = 'rgba(55,30,24,0.85)';
    x.beginPath();
    x.ellipse(w * 0.25, h * 0.54, 3.5, 2.2, 0, 0, 7);
    x.fill();
  });
}

/** The safety vest: yellow with two pale reflective bands round the body. */
function vestTexture(base, band) {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 14, 31);
    x.fillStyle = band;
    for (const y of [0.3, 0.62]) x.fillRect(0, h * y, w, h * 0.1);
  });
}

export function buildCivilian(kind = 'worker') {
  const L = LOOKS[kind];
  const shirt = mat({ map: cloth(L.shirt, 41, 14) });
  const trousers = mat({ map: cloth(L.legs, 42, 14) });
  const boots = mat({ map: cloth(L.boots, 43, 10), shininess: 30, specular: 0x262626 });
  const skin = mat({ map: faceTexture(44), shininess: 8 });
  const jawSkin = mat({ map: jawTexture(47), shininess: 8 });
  const bare = mat({ color: 0xa87b61, shininess: 8 });
  const hands = mat({ map: cloth('#b3876b', 45, 8), shininess: 8 });
  const belt = mat({ map: cloth('#241f1a', 46, 8) });
  const all = [shirt, trousers, boots, skin, jawSkin, bare, hands, belt];

  const holder = new THREE.Group();
  const rig = new THREE.Group();
  holder.add(rig);
  const hips = new THREE.Group();
  rig.add(hips);
  const pelvis = box(0.32, 0.2, 0.21, trousers);
  pelvis.position.y = -0.02;
  hips.add(pelvis);
  const beltMesh = box(0.33, 0.05, 0.22, belt);
  beltMesh.position.y = 0.06;
  hips.add(beltMesh);

  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);
  const abdomen = box(0.29, 0.2, 0.19, shirt);
  abdomen.position.y = 0.08;
  spine.add(abdomen);
  const chest = new THREE.Group();
  chest.position.y = 0.2;
  spine.add(chest);
  const torso = box(0.38, 0.34, 0.22, shirt);
  torso.position.y = 0.12;
  chest.add(torso);
  if (L.vest) {
    const vest = mat({ map: vestTexture(L.vest, L.band), shininess: 14 });
    all.push(vest);
    const v = box(0.4, 0.36, 0.25, vest);
    v.position.set(0, 0.09, 0.003);
    chest.add(v);
    const low = box(0.31, 0.16, 0.215, vest);
    low.position.set(0, 0.0, 0.0);
    spine.add(low);
  } else {
    // An ID card on a lanyard, and a breast pocket.
    const card = mat({ map: cloth('#e8e6df', 47, 6) });
    const cord = mat({ color: 0x3d4a66 });
    all.push(card, cord);
    const c = box(0.06, 0.08, 0.008, card);
    c.position.set(0, 0.1, 0.118);
    chest.add(c);
    for (const s of [-1, 1]) {
      const strap = box(0.012, 0.18, 0.006, cord);
      strap.position.set(s * 0.04, 0.2, 0.115);
      strap.rotation.z = s * 0.35;
      chest.add(strap);
    }
    const pocket = box(0.08, 0.07, 0.01, shirt);
    pocket.position.set(0.1, 0.17, 0.115);
    chest.add(pocket);
  }
  for (const s of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), shirt);
    pad.scale.set(1, 0.6, 1.05);
    pad.position.set(s * SHOULDER[0], SHOULDER[1] - 0.01, 0);
    chest.add(pad);
  }

  const neck = new THREE.Group();
  neck.position.y = 0.27;
  chest.add(neck);
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), bare);
  neckMesh.position.y = 0.02;
  neck.add(neckMesh);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.05, 10), shirt);
  collar.position.y = -0.015;
  neck.add(collar);
  const head = new THREE.Group();
  head.position.y = 0.06;
  neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), skin);
  skull.scale.set(0.92, 1.08, 1);
  skull.position.y = 0.12;
  head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), jawSkin);
  jaw.scale.set(1, 0.8, 1);
  jaw.position.set(0, 0.06, 0.03);
  head.add(jaw);
  if (L.hat) {
    // A hard hat: a domed shell with a ridge and a short brim all round, longer at the front.
    const hat = mat({ color: new THREE.Color(L.hat), shininess: 60, specular: 0x444444 });
    all.push(hat);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hat);
    shell.scale.set(1, 0.95, 1.1);
    shell.position.y = 0.17;
    head.add(shell);
    const ridge = box(0.035, 0.03, 0.26, hat);
    ridge.position.set(0, 0.29, 0);
    head.add(ridge);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 18), hat);
    brim.scale.set(1, 1, 1.15);
    brim.position.set(0, 0.17, 0.02);
    head.add(brim);
  }
  if (L.hair) {
    const hair = mat({ map: cloth(L.hair, 48, 12), shininess: 20 });
    all.push(hair);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair);
    cap.scale.set(0.96, 1.05, 1.06);
    cap.position.set(0, 0.14, -0.006);
    head.add(cap);
    const back = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), hair);
    back.scale.set(0.95, 0.8, 0.7);
    back.position.set(0, 0.12, -0.04);
    head.add(back);
  }

  const legs = {};
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const thigh = new THREE.Group();
    thigh.position.set(s * 0.095, -0.04, 0);
    hips.add(thigh);
    thigh.add(limb(0.08, 0.066, THIGH, trousers));
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    thigh.add(knee);
    knee.add(limb(0.064, 0.052, SHIN - 0.06, trousers));
    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);
    const foot = box(0.11, 0.085, 0.25, boots);
    foot.position.set(0, -ANKLE / 2, 0.055);
    ankle.add(foot);
    legs[side] = { thigh, knee, ankle };
  }

  const arms = {};
  for (const side of ['L', 'R']) {
    const upper = new THREE.Group();
    upper.add(limb(0.056, 0.048, UPPER, shirt));
    const fore = new THREE.Group();
    fore.add(limb(0.047, 0.04, FORE - 0.04, kind === 'tech' ? bare : shirt));
    const hand = new THREE.Group();
    const palm = box(0.065, 0.1, 0.035, hands);
    palm.position.y = -0.04;
    hand.add(palm);
    const thumb = box(0.02, 0.05, 0.025, hands);
    thumb.position.set(side === 'L' ? -0.035 : 0.035, -0.02, 0.01);
    hand.add(thumb);
    rig.add(upper, fore, hand);
    arms[side] = { upper, fore, hand };
  }

  holder.updateMatrixWorld(true);
  const inRig = (obj, v) => rig.worldToLocal(obj.localToWorld(v.clone()));

  function placeArm(arm, S, E, H, palmUp) {
    const down = new THREE.Vector3(0, -1, 0);
    arm.upper.position.copy(S);
    arm.upper.quaternion.setFromUnitVectors(down, E.clone().sub(S).normalize());
    arm.fore.position.copy(E);
    arm.fore.quaternion.setFromUnitVectors(down, H.clone().sub(E).normalize());
    // The hand carries on from the forearm: past the wrist, open, fingers on along it.
    arm.hand.position.copy(H);
    arm.hand.quaternion.copy(arm.fore.quaternion);
    if (palmUp) arm.hand.rotateY(Math.PI / 2);
  }

  function solve(S, H, pole) {
    const d = H.clone().sub(S);
    const len = Math.min(d.length(), UPPER + FORE - 1e-4);
    const dir = d.normalize();
    const H2 = S.clone().addScaledVector(dir, len);
    const cosA = (UPPER * UPPER + len * len - FORE * FORE) / (2 * UPPER * len);
    const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
    const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const E = S.clone().addScaledVector(dir, Math.cos(a) * UPPER).addScaledVector(perp, Math.sin(a) * UPPER);
    return [E, H2];
  }

  /**
   * Apply a pose: angles in degrees, positions in meters. Arms: { reach: [x, y, z] } puts the hand there
   * in the chest's frame (shoulders at y 0.24), the elbow bending toward pole (chest frame, default out
   * and down); or { rx, rz, elbow } swings the arm from the shoulder as the grunt's do.
   */
  function pose(p) {
    const r = p.root ?? {};
    rig.position.set(r.x ?? 0, r.y ?? 0, r.z ?? 0);
    rig.rotation.set(deg(r.rx ?? 0), deg(r.ry ?? 0), deg(r.rz ?? 0), 'YXZ');
    const e = (o, a = {}) => o.rotation.set(deg(a.rx ?? 0), deg(a.ry ?? 0), deg(a.rz ?? 0), 'YXZ');
    e(hips, p.hips);
    e(spine, p.spine);
    e(chest, p.chest);
    e(neck, p.neck);
    e(head, p.head);
    const footZ = [];
    const hipNeed = [];
    for (const side of ['L', 'R']) {
      const l = p.legs?.[side] ?? {};
      const G = legs[side];
      G.thigh.rotation.set(deg(l.rx ?? 0), 0, deg(l.rz ?? 0), 'YXZ');
      G.knee.rotation.set(deg(l.knee ?? 0), 0, 0);
      G.ankle.rotation.set(deg(l.foot ?? -(l.rx ?? 0) - (l.knee ?? 0) - (p.hips?.rx ?? 0)), 0, 0);
      const a = deg((l.rx ?? 0) + (p.hips?.rx ?? 0)), k = a + deg(l.knee ?? 0);
      hipNeed.push(ANKLE + 0.04 + THIGH * Math.cos(a) + SHIN * Math.cos(k));
      footZ.push(-THIGH * Math.sin(a) - SHIN * Math.sin(k));
    }
    const h = p.hipsAt ?? [0, Math.max(...hipNeed) - 0.04, -(footZ[0] + footZ[1]) / 2];
    hips.position.set(h[0], h[1], h[2]);
    holder.updateMatrixWorld(true);

    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const S = inRig(chest, new THREE.Vector3(s * SHOULDER[0], SHOULDER[1], SHOULDER[2]));
      const a = p.arms?.[side] ?? { rx: -4, rz: 8, elbow: 12 };
      let E, H;
      if (a.reach) {
        const target = inRig(chest, new THREE.Vector3(s * a.reach[0], a.reach[1], a.reach[2]));
        const pl = a.pole ?? [1, -0.6, -0.1];
        const pole = inRig(chest, new THREE.Vector3(s * pl[0], pl[1], pl[2])).sub(inRig(chest, new THREE.Vector3()));
        [E, H] = solve(S, target, pole);
      } else {
        const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(a.rx ?? 0), deg(a.ry ?? 0), deg(s * (a.rz ?? 0)), 'YXZ'));
        const q2 = q1.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(-(a.elbow ?? 0)), 0, 0)));
        const chestQ = chest.getWorldQuaternion(new THREE.Quaternion()).premultiply(rig.getWorldQuaternion(new THREE.Quaternion()).invert());
        const d1 = new THREE.Vector3(0, -1, 0).applyQuaternion(q1).applyQuaternion(chestQ);
        const d2 = new THREE.Vector3(0, -1, 0).applyQuaternion(q2).applyQuaternion(chestQ);
        E = S.clone().addScaledVector(d1, UPPER);
        H = E.clone().addScaledVector(d2, FORE);
      }
      placeArm(arms[side], S, E, H, !!a.reach && !a.cover);
    }
    const tint = p.tint ?? 0;
    for (const m of all) m.emissive.setScalar(tint * 0.06);
  }

  return { object: holder, pose };
}
