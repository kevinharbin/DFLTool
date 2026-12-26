// The grunt: an original infantry enemy in a low-poly, 2000s-console style. About 1.8 m tall, facing
// +z (toward the camera), feet at the origin. Its joints are posed per frame; the arms reach the
// rifle's grips with a two-bone solver, and standing poses keep the feet on the ground.
import * as THREE from 'three';
import { box, camo, cloth, deg, limb, mat, paint, grain, rng } from './kit.js';

const THIGH = 0.43, SHIN = 0.43, ANKLE = 0.09;
const UPPER = 0.29, FORE = 0.27;
const SHOULDER = [0.2, 0.24, 0];

function faceTexture() {
  // The sphere's front (+z) is at u = 0.25.
  return paint(256, 128, (x, w, h) => {
    const skin = x.createLinearGradient(0, 0, 0, h);
    skin.addColorStop(0, '#b98a68');
    skin.addColorStop(0.6, '#a8775a');
    skin.addColorStop(1, '#7d5640');
    x.fillStyle = skin;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 10, 5);
    const cx = w * 0.25;
    // Brow shadow, eyes, nose, mouth, stubble.
    x.fillStyle = 'rgba(40,22,14,0.55)';
    x.fillRect(cx - 26, h * 0.4, 52, 7);
    x.fillStyle = '#d9cfc4';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.ellipse(cx + s * 13, h * 0.5, 6, 2.8, 0, 0, 7);
      x.fill();
    }
    x.fillStyle = '#2a1b12';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.arc(cx + s * 13, h * 0.5, 2.6, 0, 7);
      x.fill();
    }
    x.fillStyle = 'rgba(70,40,25,0.5)';
    x.fillRect(cx - 3, h * 0.52, 6, 14);
    x.fillStyle = 'rgba(60,28,20,0.8)';
    x.fillRect(cx - 10, h * 0.74, 20, 3);
    // Stubble: a soft shadow on the jaw.
    const st = x.createRadialGradient(cx, h * 0.8, 4, cx, h * 0.8, 30);
    st.addColorStop(0, 'rgba(40,30,25,0.22)');
    st.addColorStop(1, 'rgba(40,30,25,0)');
    x.fillStyle = st;
    x.fillRect(cx - 32, h * 0.62, 64, 48);
    // Face paint stripes.
    x.fillStyle = 'rgba(45,55,35,0.55)';
    x.fillRect(cx - 30, h * 0.58, 16, 4);
    x.fillRect(cx + 14, h * 0.58, 16, 4);
  });
}

/**
 * The jaw: the face texture's lower skin, the mouth and stubble at its front (u = 0.25, where it meets the
 * skull's face), and nothing more. The face's eyes belong to the skull alone.
 */
function jawTexture() {
  return paint(128, 64, (x, w, h) => {
    const skin = x.createLinearGradient(0, 0, 0, h);
    skin.addColorStop(0, '#a8775a');
    skin.addColorStop(1, '#7d5640');
    x.fillStyle = skin;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 10, 6);
    const cx = w * 0.25;
    const st = x.createRadialGradient(cx, h * 0.55, 2, cx, h * 0.55, 22);
    st.addColorStop(0, 'rgba(40,30,25,0.25)');
    st.addColorStop(1, 'rgba(40,30,25,0)');
    x.fillStyle = st;
    x.fillRect(0, 0, w, h);
    x.fillStyle = 'rgba(60,28,20,0.8)';
    x.fillRect(cx - 6, h * 0.5, 12, 2);
  });
}

function vestTexture(base = '#3c4232') {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 16, 9);
    // Webbing rows.
    x.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = 10; y < h; y += 14) x.fillRect(0, y, w, 4);
    x.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = 8; y < h; y += 14) x.fillRect(0, y, w, 2);
  });
}

/**
 * The two looks. grunt: woodland green, helmet with goggles, a short carbine. rifleman: desert tan, a
 * soft boonie hat and a scarf, a long marksman rifle with a big scope.
 */
/** The trooper's bare torso: pale skin with shading for the muscles and old scars. Front at u 0.5. */
function scarredSkin() {
  return paint(256, 128, (x, w, h) => {
    x.fillStyle = '#a8866a';
    x.fillRect(0, 0, w, h);
    const r = rng(41);
    // Shading at the sides, so the front reads lighter and rounder.
    const g = x.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(60,40,28,0.45)');
    g.addColorStop(0.3, 'rgba(60,40,28,0)');
    g.addColorStop(0.7, 'rgba(60,40,28,0)');
    g.addColorStop(1, 'rgba(60,40,28,0.45)');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    // The line down the middle, the bottom of the chest and the stomach muscles.
    x.strokeStyle = 'rgba(70,46,32,0.55)';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(w / 2, h * 0.12);
    x.lineTo(w / 2, h);
    x.stroke();
    x.beginPath();
    x.moveTo(w * 0.36, h * 0.42);
    x.quadraticCurveTo(w * 0.43, h * 0.5, w / 2, h * 0.44);
    x.quadraticCurveTo(w * 0.57, h * 0.5, w * 0.64, h * 0.42);
    x.stroke();
    for (const y of [0.6, 0.74, 0.88]) {
      x.beginPath();
      x.moveTo(w * 0.43, h * y);
      x.lineTo(w * 0.57, h * y);
      x.stroke();
    }
    // Scars and grime.
    for (let i = 0; i < 26; i++) {
      x.strokeStyle = `rgba(${90 + r() * 30},${50 + r() * 20},${36 + r() * 16},${0.35 + r() * 0.4})`;
      x.lineWidth = 1 + r() * 2;
      const cx = r() * w, cy = r() * h, a = r() * Math.PI, l = 6 + r() * 18;
      x.beginPath();
      x.moveTo(cx - Math.cos(a) * l, cy - Math.sin(a) * l);
      x.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l);
      x.stroke();
    }
    grain(x, w, h, 14, 42);
  });
}

const STYLES = {
  grunt: { camo: ['#58613f', '#474f36', '#6a6a4e', '#363b2b'], vest: '#3c4232', pouch: '#4a4f3a', strap: '#26291f', hat: ['#59603f', '#434a31', '#6e6c4c'] },
  rifleman: { camo: ['#a08e68', '#7f6d4c', '#c2b38e', '#5d5340'], vest: '#6b5e44', pouch: '#7d6f50', strap: '#3a3427', hat: ['#9c8a62', '#7b6a4a', '#b9a982'] },
  // Relay Station's husks, after their sprites: the trooper bare-chested in dark camo trousers and big grey
  // boots with a short gun, the gunner in black armour with a rifle; both with a dark mask and a blue visor.
  husk: { camo: ['#3b4126', '#2a2e1b', '#7a6e4c', '#1d2115'], vest: '#3c4232', pouch: '#2c2a24', strap: '#2a2620', hat: ['#5a5c3e', '#3a3e28', '#7a6c4a', '#2a2c1e'], bare: true, boots: '#8c9094', bulk: 1.32 },
  gunner: { camo: ['#2a3324', '#1c2218', '#36402c', '#141a12'], vest: '#1d1f22', pouch: '#232528', strap: '#151618', hat: ['#3a4c5c', '#2c3a48', '#46586a'], armour: '#24262a', boots: '#1a1b1d', bulk: 1.36 },
};

export function buildGrunt(kind = 'grunt') {
  const st = STYLES[kind];
  const rifleman = kind === 'rifleman';
  const husk = kind === 'husk' || kind === 'gunner';
  // Bulk: the husks are heavier built, as their sprites are: a broad chest and shoulders, thick arms and
  // legs (B on widths and depths, a little more on the arms); the grunt is 1.
  const B = st.bulk ?? 1, BA = 1 + (B - 1) * 1.25;
  const SH = [SHOULDER[0] * (1 + (B - 1) * 0.75), SHOULDER[1], SHOULDER[2]];
  const fatiguesColors = st.camo;
  const fatigues = mat({ map: camo(fatiguesColors, 11, 0.45) });
  const fatiguesLegs = mat({ map: camo(fatiguesColors, 12, 0.45) });
  const vest = mat({ map: vestTexture(st.vest), shininess: 20 });
  const pouch = mat({ map: cloth(st.pouch, 3), shininess: 16 });
  const strap = mat({ map: cloth(st.strap, 4) });
  const boots = mat({ map: cloth(st.boots ?? '#1f1c18', 6, 10), shininess: 40, specular: 0x303030 });
  const gloves = mat({ map: cloth('#25231f', 7, 12), shininess: 25 });
  const bodySkin = mat({ map: cloth('#a47c62', 31, 10), shininess: 10 });
  const armour = mat({ map: cloth(st.armour ?? '#24262a', 32, 8), shininess: husk ? 80 : 45, specular: husk ? 0x7a7a7a : 0x3a3a3a });
  const glow = new THREE.MeshBasicMaterial({ color: 0x3e6cf0 });
  const hood = mat({ map: cloth('#34465a', 43, 10), shininess: 6 });
  const torsoSkin = st.bare ? mat({ map: scarredSkin(), shininess: 14 }) : null;
  // What covers the torso and arms: the uniform, bare skin or black armour.
  const upperWear = st.bare ? bodySkin : st.armour ? armour : fatigues;
  const handWear = st.bare ? bodySkin : gloves;
  const skin = mat({ map: faceTexture(), shininess: 8 });
  const jawSkin = mat({ map: jawTexture(), shininess: 8 });
  const neckSkin = mat({ color: 0x96684d, shininess: 8 });
  const helmet = mat({ map: camo(st.hat, 21, 0.7), shininess: rifleman ? 6 : 30, specular: rifleman ? 0x0 : 0x2a2a2a });
  const metal = mat({ color: 0x2b2d30, shininess: 70, specular: 0x666666 });
  // The trooper's: a smooth grey steel helmet, a dark grey belt, a black respirator.
  const steel = mat({ map: cloth('#6c6f6c', 44, 6), shininess: 60, specular: 0x5a5a5a });
  const beltGrey = mat({ map: cloth('#3a3c3d', 45, 8), shininess: 30 });
  const rubber = mat({ map: cloth('#1a1b1e', 46, 6), shininess: 35, specular: 0x333333 });
  const metalDark = mat({ color: 0x18191b, shininess: 50, specular: 0x444444 });
  const polymer = mat({ color: 0x3b3a34, shininess: 25 });
  const lens = mat({ color: 0x1e2a2c, shininess: 90, specular: 0x8a9a9a });
  const all = [fatigues, fatiguesLegs, vest, pouch, strap, boots, gloves, skin, jawSkin, neckSkin, helmet, metal, metalDark, polymer, lens, bodySkin, armour, hood, steel, beltGrey, rubber, ...(torsoSkin ? [torsoSkin] : [])];

  // holder stays still; rig is the body, which falls. A dropped rifle belongs to holder.
  const holder = new THREE.Group();
  const rig = new THREE.Group();
  holder.add(rig);
  const hips = new THREE.Group();
  rig.add(hips);
  const pelvis = box(0.34 * B, 0.2, 0.22 * B, fatiguesLegs);
  pelvis.position.y = -0.02;
  hips.add(pelvis);
  const belt = box(0.36 * B, st.bare ? 0.075 : 0.06, 0.24 * B, st.bare ? beltGrey : strap);
  belt.position.y = 0.06;
  hips.add(belt);
  if (st.bare)
    // Its belt is wide and dark grey, in plates round the front.
    for (let k = 0; k < 5; k++) {
      const a = ((k - 2) / 2) * 0.9;
      const plate = box(0.075, 0.06, 0.02, metal);
      plate.position.set(Math.sin(a) * 0.19 * B, 0.06, Math.cos(a) * 0.125 * B);
      plate.rotation.y = a;
      hips.add(plate);
    }
  for (const s of [-1, 1]) {
    const p = box(0.08, 0.1, 0.06, pouch);
    p.position.set(s * 0.15, 0.01, 0.1);
    hips.add(p);
  }
  const holster = box(0.07, 0.18, 0.1, strap);
  holster.position.set(-0.2, -0.1, 0.02);
  hips.add(holster);

  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);
  const abdomen = husk ? new THREE.Mesh(new THREE.CylinderGeometry(0.17 * B, 0.16 * B, 0.22, 14, 1, false, Math.PI), torsoSkin ?? upperWear) : box(0.3, 0.2, 0.2, upperWear);
  if (husk) abdomen.scale.z = 0.66;
  abdomen.position.y = 0.08;
  spine.add(abdomen);
  const chest = new THREE.Group();
  chest.position.y = 0.2;
  spine.add(chest);
  // The husks' chest is a rounded V, broad at the shoulders; the grunt's a block under its vest.
  const torso = husk ? new THREE.Mesh(new THREE.CylinderGeometry(0.25 * B, 0.17 * B, 0.36, 16, 1, false, Math.PI), torsoSkin ?? upperWear) : box(0.4, 0.34, 0.24, upperWear);
  if (husk) torso.scale.z = 0.62;
  torso.position.y = 0.12;
  chest.add(torso);
  if (husk) {
    // Heavy trapezius muscles (or the armour's collar) sloping from the neck to the shoulders.
    // Rounded over the top, sloping from the neck to the shoulders, with round shoulders.
    const yoke = new THREE.Mesh(new THREE.SphereGeometry(0.25 * B, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), torsoSkin ?? upperWear);
    yoke.scale.set(0.98, 0.42, 0.6);
    yoke.position.y = 0.29;
    chest.add(yoke);
    for (const sx of [-1, 1]) {
      const trap = new THREE.Mesh(new THREE.SphereGeometry(0.1 * B, 12, 8), torsoSkin ?? upperWear);
      trap.scale.set(1.2, 0.6, 0.9);
      trap.position.set(sx * 0.1 * B, 0.31, -0.02);
      trap.rotation.z = -sx * 0.45;
      chest.add(trap);
      if (st.bare) {
        const delt = new THREE.Mesh(new THREE.SphereGeometry(0.085 * BA, 12, 8), bodySkin);
        delt.position.set(sx * SH[0], SH[1] - 0.02, 0);
        chest.add(delt);
      }
    }
  }
  if (!st.bare) {
    const vestBody = husk ? new THREE.Mesh(new THREE.CylinderGeometry(0.27 * B, 0.19 * B, 0.37, 16), vest) : box(0.44, 0.36, 0.29, vest);
    if (husk) vestBody.scale.z = 0.66;
    vestBody.position.set(0, 0.1, 0.005);
    chest.add(vestBody);
  }
  if (husk) {
    // Bare chest: pecs and a rib line; armour: a raised chest plate with a blue light.
    if (st.bare)
      for (const sx of [-1, 1]) {
        const pec = new THREE.Mesh(new THREE.SphereGeometry(0.1 * B, 12, 8), torsoSkin);
        pec.scale.set(0.95, 0.62, 0.38);
        pec.position.set(sx * 0.085 * B, 0.21, 0.115 * B);
        chest.add(pec);
      }
    else {
      // Rounded plates over the chest, two rows, and bands round the stomach, as the sprite's shiny black
      // armour; a blue collar light under the chin.
      for (const [px, py, sz] of [[-1, 0.2, 1], [1, 0.2, 1], [-1, 0.05, 0.85], [1, 0.05, 0.85]]) {
        const plate = new THREE.Mesh(new THREE.SphereGeometry(0.13 * B, 14, 10), armour);
        plate.scale.set(0.82 * sz, 0.6 * sz, 0.4);
        plate.position.set(px * 0.095 * B, py, 0.105 * B);
        chest.add(plate);
      }
      for (let i = 0; i < 3; i++) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.165 * B - i * 0.004, 0.022, 6, 18), armour);
        band.rotation.x = Math.PI / 2;
        band.scale.y = 0.68;
        band.position.y = 0.02 + i * 0.065;
        spine.add(band);
      }
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1 * B, 0.009, 5, 20, Math.PI * 0.8), glow);
      collar.rotation.set(Math.PI / 2 + 0.35, 0, Math.PI * 0.1);
      collar.position.set(0, 0.3, 0.02);
      chest.add(collar);
      // From behind: a high rounded hump of armour up the back of the neck, four blue lights on the back,
      // and one on each side of the chest, as the sprite's back and side views show.
      const hump = new THREE.Mesh(new THREE.SphereGeometry(0.17 * B, 16, 10), armour);
      hump.scale.set(1.15, 0.95, 0.75);
      hump.position.set(0, 0.3, -0.09);
      chest.add(hump);
      for (const [px, py] of [[-0.06, 0.2], [0.06, 0.2], [-0.06, 0.1], [0.06, 0.1]]) {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), glow);
        l.position.set(px * B, py, -0.165 * B);
        chest.add(l);
      }
      for (const sx of [-1, 1]) {
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), glow);
        l.position.set(sx * 0.27 * B, 0.18, 0.03);
        chest.add(l);
      }
    }
  }
  if (!husk) {
  // Magazine pouches across the front, a radio, shoulder straps and a small pack.
  for (let i = 0; i < 3; i++) {
    const p = box(0.09, 0.13, 0.06, pouch);
    p.position.set(-0.12 + i * 0.12, 0.0, 0.17);
    chest.add(p);
    const flap = box(0.095, 0.035, 0.065, strap);
    flap.position.set(-0.12 + i * 0.12, 0.07, 0.175);
    chest.add(flap);
  }
  const radio = box(0.07, 0.12, 0.05, polymer);
  radio.position.set(0.16, 0.2, 0.16);
  chest.add(radio);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.22, 5), metalDark);
  antenna.position.set(0.18, 0.36, 0.15);
  chest.add(antenna);
  for (const s of [-1, 1]) {
    const st = box(0.07, 0.03, 0.3, strap);
    st.position.set(s * 0.14, 0.29, 0);
    chest.add(st);
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), fatigues);
    pad.scale.set(1, 0.7, 1.1);
    pad.position.set(s * SH[0], SH[1] - 0.01, 0);
    chest.add(pad);
  }
  const pack = box(0.3, 0.3, 0.12, pouch);
  pack.position.set(0, 0.12, -0.2);
  chest.add(pack);
  } else if (!st.bare)
    for (const s of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.11 * BA, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), armour);
      pad.scale.set(1, 0.75, 1.1);
      pad.position.set(s * SH[0], SH[1] - 0.01, 0);
      chest.add(pad);
    }

  const neck = new THREE.Group();
  // The trooper's head stands clear of its heavy shoulders, so its mask shows from the front.
  neck.position.y = st.bare ? 0.33 : 0.27;
  chest.add(neck);
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * B, 0.06 * B, 0.1, 8), st.bare ? bodySkin : neckSkin);
  neckMesh.position.y = 0.02;
  neck.add(neckMesh);
  const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.07, 10), strap);
  gaiter.position.y = -0.01;
  neck.add(gaiter);
  if (st.bare) {
    // The trooper's air hoses, seen from the back and side in its sprite: ribbed blue-grey tubes from the
    // sides of the mask, over the shoulders and down the back to a pack on the belt with four blue lights.
    const ribbed = paint(64, 16, (x, w, h) => {
      x.fillStyle = '#4a6680';
      x.fillRect(0, 0, w, h);
      x.fillStyle = 'rgba(10,16,24,0.6)';
      for (let i = 0; i < w; i += 4) x.fillRect(i, 0, 2, h);
    }, [12, 1]);
    const hose = mat({ map: ribbed, shininess: 30, specular: 0x333a40 });
    all.push(hose);
    // From the front they lie round the neck like a thick collar; from the back and side they loop out
    // behind the shoulders and down to the pack.
    const tube = (pts, r) => chest.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((v) => new THREE.Vector3(...v))), 40, r, 8), hose));
    for (const sx of [-1, 1]) {
      tube([[sx * 0.07, 0.4, 0.1], [sx * 0.13, 0.35, 0.05], [sx * 0.22 * B, 0.32, -0.06], [sx * 0.29 * B, 0.25, -0.15], [sx * 0.24 * B, 0.1, -0.2], [sx * 0.12, -0.03, -0.2], [sx * 0.06, -0.1, -0.17]], 0.04);
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1 * B, 0.042, 8, 24), hose);
    collar.rotation.x = Math.PI / 2 + 0.25;
    collar.scale.set(1, 0.8, 1);
    collar.position.set(0, 0.4, 0.02);
    chest.add(collar);
    // A dark strap from the right shoulder across the chest to the left hip.
    const across = new THREE.CatmullRomCurve3([[-0.17 * B, 0.34, 0.1], [-0.08 * B, 0.25, 0.205], [0.04 * B, 0.12, 0.19], [0.14 * B, 0.0, 0.155], [0.19 * B, -0.12, 0.12]].map((v) => new THREE.Vector3(...v)));
    const sash = new THREE.Mesh(new THREE.TubeGeometry(across, 32, 0.018, 6), strap);
    sash.scale.z = 1.04;
    chest.add(sash);
    const pack = box(0.22, 0.13, 0.08, metalDark);
    pack.position.set(0, -0.13, -0.15);
    chest.add(pack);
    for (const [px, py] of [[-0.04, -0.1], [0.04, -0.1], [-0.04, -0.15], [0.04, -0.15]]) {
      const l = box(0.022, 0.022, 0.01, glow);
      l.position.set(px, py, -0.19);
      chest.add(l);
    }
  }
  const head = new THREE.Group();
  head.position.y = 0.06;
  neck.add(head);
  // A husk's head is big on its shoulders, as in its sprite.
  if (husk) head.scale.setScalar(1.2);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), skin);
  skull.scale.set(0.92, 1.08, 1);
  skull.position.y = 0.12;
  head.add(skull);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), jawSkin);
  jaw.scale.set(1, 0.8, 1);
  jaw.position.set(0, 0.06, 0.03);
  head.add(jaw);
  if (husk && st.bare) {
    // The trooper: a grey steel helmet with a ridge, a wide blue visor over the eyes and a black ribbed
    // respirator over the lower face.
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), steel);
    shell.scale.set(1, 0.98, 1.08);
    shell.position.y = 0.145;
    head.add(shell);
    const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.122, 0.012, 6, 24, Math.PI), steel);
    ridge.rotation.y = Math.PI / 2;
    ridge.scale.set(1, 0.98, 1.08);
    ridge.position.y = 0.145;
    head.add(ridge);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.011, 6, 20), steel);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1, 1.08, 1);
    rim.position.y = 0.125;
    head.add(rim);
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.02, 6, 16, Math.PI * 0.8), metalDark);
    frame.rotation.set(Math.PI / 2, 0, Math.PI * 0.1);
    frame.position.set(0, 0.1, 0.005);
    head.add(frame);
    // One wide visor band across both eyes, wrapping round the front.
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.127, 0.125, 0.026, 20, 1, true, -Math.PI * 0.3, Math.PI * 0.6), glow);
    visor.position.set(0, 0.1, 0.004);
    head.add(visor);
    // The respirator: black, over the mouth and jaw, with a snout of ribs down the middle to the chin.
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10, -Math.PI * 0.62, Math.PI * 1.24, Math.PI * 0.4, Math.PI * 0.5), rubber);
    mask.position.set(0, 0.085, 0.026);
    head.add(mask);
    for (let k = 0; k < 4; k++) {
      const rib = box(0.07 - k * 0.008, 0.012, 0.03, rubber);
      rib.position.set(0, 0.085 - k * 0.019, 0.108 - k * 0.004);
      head.add(rib);
    }
    const snout = box(0.05, 0.08, 0.03, rubber);
    snout.position.set(0, 0.058, 0.098);
    head.add(snout);
  } else if (husk) {
    // The gunner: bald, a metal plate over half the skull, dark eyes and a blue grille over the mouth.
    const plate = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10, 0, Math.PI, 0, Math.PI * 0.62), mat({ color: 0x4c5c6c, shininess: 70, specular: 0x667788 }));
    plate.scale.set(0.95, 1.1, 1.04);
    plate.position.y = 0.12;
    plate.rotation.y = -Math.PI / 2 - 0.25;
    head.add(plate);
    all.push(plate.material);
    for (const sx of [-1, 1]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), metalDark);
      socket.scale.set(1.3, 0.7, 0.5);
      socket.position.set(sx * 0.038, 0.128, 0.098);
      head.add(socket);
    }
    for (let k = 0; k < 4; k++) {
      const slit = box(0.008, 0.04, 0.012, glow);
      slit.position.set(-0.03 + k * 0.02, 0.058, 0.1);
      head.add(slit);
    }
  } else if (rifleman) {
    // A soft boonie hat with a wide floppy brim, and a scarf wound round the neck.
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.11, 14), helmet);
    crown.position.y = 0.23;
    head.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.2, 0.014, 18), helmet);
    brim.position.y = 0.18;
    brim.rotation.x = 0.08;
    head.add(brim);
    const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.121, 0.025, 14), strap);
    hatBand.position.y = 0.195;
    head.add(hatBand);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.035, 6, 14), pouch);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = -0.005;
    neck.add(scarf);
  } else {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), helmet);
    shell.scale.set(1, 0.92, 1.08);
    shell.position.y = 0.155;
    head.add(shell);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 6, 20), helmet);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1, 1.08, 1);
    rim.position.y = 0.13;
    head.add(rim);
    // Goggles pushed up on the helmet front.
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.137, 0.01, 4, 20, Math.PI), strap);
    band.rotation.x = Math.PI / 2 - 0.25;
    band.position.y = 0.2;
    head.add(band);
    for (const s of [-1, 1]) {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), metalDark);
      g.rotation.x = Math.PI / 2 - 0.5;
      g.position.set(s * 0.045, 0.235, 0.115);
      head.add(g);
      const l = new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), lens);
      l.rotation.x = -0.5;
      l.position.set(s * 0.045, 0.244, 0.131);
      head.add(l);
    }
  }
  // Headset ear cup and boom mic.
  if (!husk) {
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10), polymer);
  cup.rotation.z = Math.PI / 2;
  cup.position.set(0.11, 0.11, 0);
  head.add(cup);
  const boom = box(0.008, 0.008, 0.09, metalDark);
  boom.position.set(0.1, 0.07, 0.05);
  boom.rotation.y = -0.4;
  head.add(boom);
  }

  // Legs hang from the hips: thigh, knee, shin, foot.
  const legs = {};
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const thigh = new THREE.Group();
    thigh.position.set(s * 0.1 * B, -0.04, 0);
    hips.add(thigh);
    thigh.add(limb((st.bare ? 0.098 : 0.085) * B, (st.bare ? 0.08 : 0.07) * B, THIGH, fatiguesLegs));
    const cargo = box(0.05, 0.12, 0.1, fatiguesLegs);
    cargo.position.set(s * 0.08, -0.22, 0.01);
    thigh.add(cargo);
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    thigh.add(knee);
    if (!husk) {
      const kneePad = box(0.1, 0.1, 0.05, polymer);
      kneePad.position.set(0, -0.02, 0.07);
      knee.add(kneePad);
    } else if (!st.bare) {
      const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.075 * B, 12, 8), armour);
      kneeCap.scale.set(1, 1, 0.75);
      kneeCap.position.set(0, -0.01, 0.045);
      knee.add(kneeCap);
    }
    knee.add(limb(0.068 * B, 0.055 * B, SHIN - 0.08, fatiguesLegs));
    if (husk) {
      // Big boots to the knee: the trooper's grey with folds, the gunner's black greaves.
      const bt = st.bare ? 0.38 : 0.32;
      const bootTop = limb((st.bare ? 0.1 : 0.085) * B, (st.bare ? 0.088 : 0.075) * B, bt, st.bare ? boots : armour);
      bootTop.position.y = -(SHIN - bt + 0.02);
      knee.add(bootTop);
      if (st.bare) {
        // The trooper's: a big domed knee pad, a rounded shin guard down the front and a cuff at the ankle.
        const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.085 * B, 14, 10), boots);
        kneeCap.scale.set(1, 1.05, 0.8);
        kneeCap.position.set(0, -0.01, 0.05);
        knee.add(kneeCap);
        const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.075 * B, 0.065 * B, 0.24, 12, 1, false, -Math.PI * 0.42, Math.PI * 0.84), boots);
        guard.position.set(0, -0.2, 0.035);
        knee.add(guard);
        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.088 * B, 0.016, 6, 16), boots);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.y = -(SHIN - 0.06);
        knee.add(cuff);
      }
    } else {
    const bootTop = limb((st.bare ? 0.085 : 0.065) * B, (st.bare ? 0.08 : 0.065) * B, st.bare ? 0.2 : 0.1, boots);
    bootTop.position.y = -(SHIN - 0.12);
    knee.add(bootTop);
    }
    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);
    const foot = box((st.bare ? 0.17 : 0.12) * B, st.bare ? 0.12 : 0.09, (st.bare ? 0.32 : 0.27) * (1 + (B - 1) * 0.5), boots);
    foot.position.set(0, -ANKLE / 2, 0.06);
    ankle.add(foot);
    const sole = box(0.13 * B, 0.025, 0.28 * (1 + (B - 1) * 0.5), metalDark);
    sole.position.set(0, -ANKLE + 0.012, 0.06);
    ankle.add(sole);
    legs[side] = { thigh, knee, ankle };
  }

  // Arms are placed each frame from shoulder, elbow and hand points.
  const arms = {};
  for (const side of ['L', 'R']) {
    const upper = new THREE.Group();
    upper.add(limb(0.06 * BA, 0.05 * BA, UPPER, upperWear));
    const fore = new THREE.Group();
    fore.add(limb(0.05 * BA, 0.042 * BA, FORE - 0.04, upperWear));
    const cuff = limb(0.047 * BA, 0.047 * BA, 0.05, handWear);
    cuff.position.y = -(FORE - 0.06);
    fore.add(cuff);
    if (husk && !st.bare) {
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.062 * BA, 10, 8), armour);
      fore.add(elbow);
      const gauntlet = limb(0.058 * BA, 0.054 * BA, FORE - 0.12, armour);
      gauntlet.position.y = -0.06;
      fore.add(gauntlet);
    }
    const hand = new THREE.Group();
    const palm = box(0.07 * BA, 0.1, 0.04 * BA, handWear);
    palm.position.y = -0.04;
    hand.add(palm);
    rig.add(upper, fore, hand);
    arms[side] = { upper, fore, hand };
  }

  // The rifle, built around its pistol grip, barrel along +z.
  const rifle = new THREE.Group();
  const parts = [
    [0.05, 0.07, 0.36, 0, 0.06, 0.08, metal], // receiver
    [0.045, 0.06, 0.2, 0, 0.055, 0.34, polymer], // handguard
    [0.035, 0.1, 0.05, 0, -0.03, 0.0, polymer], // grip
    [0.03, 0.14, 0.06, 0, -0.03, 0.15, metalDark], // magazine
    [0.04, 0.08, 0.2, 0, 0.05, -0.2, polymer], // stock
    [0.05, 0.11, 0.04, 0, 0.03, -0.3, metalDark], // butt pad
    ...(rifleman
      ? [
          [0.05, 0.05, 0.3, 0, 0.14, 0.06, metalDark], // long scope
          [0.07, 0.07, 0.04, 0, 0.14, 0.22, metalDark], // its objective bell
          [0.06, 0.06, 0.03, 0, 0.14, -0.1, metalDark], // its eyepiece
          [0.045, 0.06, 0.2, 0, 0.055, 0.52, polymer], // the longer handguard
          [0.04, 0.03, 0.14, 0, 0.1, -0.2, polymer], // cheek rest
        ]
      : [[0.035, 0.035, 0.12, 0, 0.12, 0.08, metalDark]]), // optic
    [0.025, 0.06, 0.035, 0, -0.02, 0.33, polymer], // foregrip
  ];
  for (const [w, h, d, x, y, z, m] of parts) {
    const b = box(w, h, d, m);
    b.position.set(x, y, z);
    rifle.add(b);
  }
  // The rifleman's barrel is 0.22 m longer, and everything at the muzzle moves out with it.
  const ext = rifleman ? 0.22 : 0;
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2 + ext, 8), metal);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.06, 0.54 + ext / 2);
  rifle.add(barrel);
  const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 8), metalDark);
  brake.rotation.x = Math.PI / 2;
  brake.position.set(0, 0.06, 0.65 + ext);
  rifle.add(brake);
  const optLens = new THREE.Mesh(new THREE.CircleGeometry(0.014, 10), lens);
  optLens.position.set(0, rifleman ? 0.14 : 0.12, rifleman ? 0.241 : 0.141);
  rifle.add(optLens);
  const flash = muzzleFlash();
  flash.position.set(0, 0.06, 0.72 + ext);
  rifle.add(flash);
  const flashLight = new THREE.PointLight(0xffd9a0, 0, 1.5, 2);
  flashLight.position.set(0, 0.06, 0.75 + ext);
  rifle.add(flashLight);
  const grips = { R: new THREE.Vector3(0, -0.04, 0.0), L: new THREE.Vector3(0, -0.05, 0.33) };
  if (st.bare) {
    // The trooper's short submachine gun, held in one hand: the rifle's parts swapped for a chunky black
    // receiver, a magazine and a grip.
    for (const c of [...rifle.children]) if (c !== flash && c !== flashLight) rifle.remove(c);
    for (const [w, h, d, y, z, m, rx] of [
      [0.055, 0.085, 0.27, 0.06, 0.08, metalDark, 0], // receiver
      [0.04, 0.03, 0.12, 0.115, 0.06, metalDark, 0], // top rail
      [0.04, 0.12, 0.05, -0.03, -0.005, polymer, -0.25], // grip
      [0.035, 0.15, 0.05, -0.04, 0.13, metalDark, 0.12], // magazine
      [0.012, 0.035, 0.05, 0.0, 0.06, metalDark, 0], // trigger guard
      [0.03, 0.03, 0.1, 0.07, 0.26, metal, 0], // barrel shroud
    ]) {
      const b = box(w, h, d, m);
      b.position.set(0, y, z);
      b.rotation.x = rx;
      rifle.add(b);
    }
    flash.position.set(0, 0.07, 0.33);
    flashLight.position.set(0, 0.07, 0.36);
    flash.scale.set(0.22, 0.22, 1);
    grips.L.set(0.01, -0.075, 0.03);
  }
  rig.add(rifle);

  holder.updateMatrixWorld(true);
  const inRig = (obj, v) => rig.worldToLocal(obj.localToWorld(v.clone()));

  function placeArm(arm, S, E, H) {
    const down = new THREE.Vector3(0, -1, 0);
    arm.upper.position.copy(S);
    arm.upper.quaternion.setFromUnitVectors(down, E.clone().sub(S).normalize());
    arm.fore.position.copy(E);
    arm.fore.quaternion.setFromUnitVectors(down, H.clone().sub(E).normalize());
    arm.hand.position.copy(H);
    arm.hand.quaternion.copy(arm.fore.quaternion);
  }

  /** Elbow for a shoulder S reaching H, bending toward the pole direction. */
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

  /** Apply a pose (angles in degrees, positions in meters). */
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
      const L = legs[side];
      L.thigh.rotation.set(deg(l.rx ?? 0), 0, deg(l.rz ?? 0), 'YXZ');
      L.knee.rotation.set(deg(l.knee ?? 0), 0, 0);
      L.ankle.rotation.set(deg(l.foot ?? -(l.rx ?? 0) - (l.knee ?? 0) - (p.hips?.rx ?? 0)), 0, 0);
      const a = deg((l.rx ?? 0) + (p.hips?.rx ?? 0)), k = a + deg(l.knee ?? 0);
      hipNeed.push(ANKLE + 0.04 + THIGH * Math.cos(a) + SHIN * Math.cos(k));
      footZ.push(-THIGH * Math.sin(a) - SHIN * Math.sin(k));
    }
    // Standing poses keep the straighter leg's foot on the ground; falls place the hips themselves.
    const h = p.hipsAt ?? [0, Math.max(...hipNeed) - 0.04, -(footZ[0] + footZ[1]) / 2];
    hips.position.set(h[0], h[1], h[2]);

    const rf = p.rifle ?? {};
    const parent = rf.dropped ? holder : chest;
    if (rifle.parent !== parent) parent.add(rifle);
    rifle.position.set(...(rf.pos ?? [-0.1, -0.02, 0.26]));
    rifle.rotation.set(deg(rf.rx ?? 0), deg(rf.ry ?? 0), deg(rf.rz ?? 0), 'YXZ');
    holder.updateMatrixWorld(true);

    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const S = inRig(chest, new THREE.Vector3(s * SH[0], SH[1], SH[2]));
      const a = p.arms?.[side];
      let E, H;
      if (!a || a.ik) {
        // Hands on the rifle; elbows bend down and out.
        const target = inRig(rifle, grips[side]);
        const pole = inRig(chest, new THREE.Vector3(s * 0.6, -0.8, -0.2)).sub(inRig(chest, new THREE.Vector3()));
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
      placeArm(arms[side], S, E, H);
    }

    flash.visible = !!p.flash;
    flashLight.intensity = p.flash ? 6 : 0;
    const tint = p.tint ?? 0;
    // Emissive adds in linear light, so a little goes a long way on screen.
    for (const m of all) m.emissive.setScalar(tint * 0.06);
  }

  return { object: holder, pose };
}

function muzzleFlash() {
  const tex = paint(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,245,1)');
    g.addColorStop(0.25, 'rgba(255,240,190,0.95)');
    g.addColorStop(0.55, 'rgba(255,200,110,0.5)');
    g.addColorStop(1, 'rgba(255,170,80,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    // Star points.
    x.fillStyle = 'rgba(255,250,220,0.9)';
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + 0.3;
      x.beginPath();
      x.moveTo(w / 2 + Math.cos(a) * w * 0.48, h / 2 + Math.sin(a) * h * 0.48);
      x.lineTo(w / 2 + Math.cos(a + 0.25) * w * 0.1, h / 2 + Math.sin(a + 0.25) * h * 0.1);
      x.lineTo(w / 2 + Math.cos(a - 0.25) * w * 0.1, h / 2 + Math.sin(a - 0.25) * h * 0.1);
      x.fill();
    }
  });
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const s = new THREE.Sprite(m);
  s.scale.set(0.34, 0.34, 1);
  return s;
}
