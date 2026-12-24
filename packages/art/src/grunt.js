// The grunt: an original infantry enemy in a low-poly, 2000s-console style. About 1.8 m tall, facing
// +z (toward the camera), feet at the origin. Its joints are posed per frame; the arms reach the
// rifle's grips with a two-bone solver, and standing poses keep the feet on the ground.
import * as THREE from 'three';
import { box, camo, cloth, deg, limb, mat, paint, grain } from './kit.js';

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
const STYLES = {
  grunt: { camo: ['#58613f', '#474f36', '#6a6a4e', '#363b2b'], vest: '#3c4232', pouch: '#4a4f3a', strap: '#26291f', hat: ['#59603f', '#434a31', '#6e6c4c'] },
  rifleman: { camo: ['#a08e68', '#7f6d4c', '#c2b38e', '#5d5340'], vest: '#6b5e44', pouch: '#7d6f50', strap: '#3a3427', hat: ['#9c8a62', '#7b6a4a', '#b9a982'] },
  // Relay Station's husks, after their sprites: the trooper bare-chested in dark camo trousers and big grey
  // boots with a short gun, the gunner in black armour with a rifle; both with a dark mask and a blue visor.
  husk: { camo: ['#3c4a2c', '#2c3620', '#4f5a36', '#20281a'], vest: '#3c4232', pouch: '#2c2a24', strap: '#2a2620', hat: ['#3a4c5c', '#2c3a48', '#46586a'], bare: true, boots: '#8c9094', bulk: 1.32 },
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
  const armour = mat({ map: cloth(st.armour ?? '#24262a', 32, 8), shininess: 45, specular: 0x3a3a3a });
  // What covers the torso and arms: the uniform, bare skin or black armour.
  const upperWear = st.bare ? bodySkin : st.armour ? armour : fatigues;
  const handWear = st.bare ? bodySkin : gloves;
  const skin = mat({ map: faceTexture(), shininess: 8 });
  const jawSkin = mat({ map: jawTexture(), shininess: 8 });
  const neckSkin = mat({ color: 0x96684d, shininess: 8 });
  const helmet = mat({ map: camo(st.hat, 21, 0.7), shininess: rifleman ? 6 : 30, specular: rifleman ? 0x0 : 0x2a2a2a });
  const metal = mat({ color: 0x2b2d30, shininess: 70, specular: 0x666666 });
  const metalDark = mat({ color: 0x18191b, shininess: 50, specular: 0x444444 });
  const polymer = mat({ color: 0x3b3a34, shininess: 25 });
  const lens = mat({ color: 0x1e2a2c, shininess: 90, specular: 0x8a9a9a });
  const all = [fatigues, fatiguesLegs, vest, pouch, strap, boots, gloves, skin, jawSkin, neckSkin, helmet, metal, metalDark, polymer, lens, bodySkin, armour];

  // holder stays still; rig is the body, which falls. A dropped rifle belongs to holder.
  const holder = new THREE.Group();
  const rig = new THREE.Group();
  holder.add(rig);
  const hips = new THREE.Group();
  rig.add(hips);
  const pelvis = box(0.34 * B, 0.2, 0.22 * B, fatiguesLegs);
  pelvis.position.y = -0.02;
  hips.add(pelvis);
  const belt = box(0.36 * B, 0.06, 0.24 * B, strap);
  belt.position.y = 0.06;
  hips.add(belt);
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
  const abdomen = husk ? new THREE.Mesh(new THREE.CylinderGeometry(0.17 * B, 0.16 * B, 0.22, 14), upperWear) : box(0.3, 0.2, 0.2, upperWear);
  if (husk) abdomen.scale.z = 0.66;
  abdomen.position.y = 0.08;
  spine.add(abdomen);
  const chest = new THREE.Group();
  chest.position.y = 0.2;
  spine.add(chest);
  // The husks' chest is a rounded V, broad at the shoulders; the grunt's a block under its vest.
  const torso = husk ? new THREE.Mesh(new THREE.CylinderGeometry(0.25 * B, 0.17 * B, 0.36, 16), upperWear) : box(0.4, 0.34, 0.24, upperWear);
  if (husk) torso.scale.z = 0.62;
  torso.position.y = 0.12;
  chest.add(torso);
  if (husk) {
    // Heavy trapezius muscles (or the armour's collar) sloping from the neck to the shoulders.
    for (const sx of [-1, 1]) {
      const trap = box(0.16 * B, 0.09, 0.16 * B, upperWear);
      trap.position.set(sx * 0.1 * B, 0.29, -0.01);
      trap.rotation.z = -sx * 0.35;
      chest.add(trap);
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
        const pec = box(0.17 * B, 0.11, 0.05, bodySkin);
        pec.position.set(sx * 0.09 * B, 0.2, 0.125 * B);
        chest.add(pec);
      }
    else {
      const plate = box(0.34 * B, 0.24, 0.05, armour);
      plate.position.set(0, 0.14, 0.15 * B);
      chest.add(plate);
      const light = new THREE.Mesh(new THREE.CircleGeometry(0.022, 10), new THREE.MeshBasicMaterial({ color: 0x4a78ff }));
      light.position.set(0, 0.16, 0.15 * B + 0.026);
      chest.add(light);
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
  neck.position.y = 0.27;
  chest.add(neck);
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * B, 0.06 * B, 0.1, 8), st.bare ? bodySkin : neckSkin);
  neckMesh.position.y = 0.02;
  neck.add(neckMesh);
  const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.07, 10), strap);
  gaiter.position.y = -0.01;
  neck.add(gaiter);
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
  if (husk) {
    // Close-cropped hair, a dark mask over the lower face and a blue visor across the eyes.
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), helmet);
    hair.scale.set(0.95, 1.0, 1.05);
    hair.position.y = 0.135;
    head.add(hair);
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8, -Math.PI * 0.55, Math.PI * 1.1, Math.PI * 0.4, Math.PI * 0.45), metalDark);
    mask.position.set(0, 0.09, 0.03);
    head.add(mask);
    const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.04, 10), polymer);
    filter.rotation.x = Math.PI / 2;
    filter.position.set(0, 0.05, 0.11);
    head.add(filter);
    const visor = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 6, 16, Math.PI * 0.75), new THREE.MeshBasicMaterial({ color: 0x3e6cf0 }));
    visor.rotation.set(Math.PI / 2, 0, Math.PI * 0.125);
    visor.position.set(0, 0.135, 0.005);
    head.add(visor);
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
    thigh.add(limb(0.085 * B, 0.07 * B, THIGH, fatiguesLegs));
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
    }
    knee.add(limb(0.068 * B, 0.055 * B, SHIN - 0.08, fatiguesLegs));
    const bootTop = limb((st.bare ? 0.085 : 0.065) * B, (st.bare ? 0.08 : 0.065) * B, st.bare ? 0.2 : 0.1, boots);
    bootTop.position.y = -(SHIN - 0.12);
    knee.add(bootTop);
    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);
    const foot = box((st.bare ? 0.15 : 0.12) * B, st.bare ? 0.11 : 0.09, (st.bare ? 0.3 : 0.27) * (1 + (B - 1) * 0.5), boots);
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
  // The trooper's short gun: the same, cut down.
  if (st.bare) rifle.scale.setScalar(0.72);
  const grips = { R: new THREE.Vector3(0, -0.04, 0.0), L: new THREE.Vector3(0, -0.05, 0.33) };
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
