// Shared pieces for the art: seeded random numbers, painted canvas textures, materials, and a few
// low-poly shapes. The look aims at a 2000s console: smooth shading, modest polygon counts, small
// painted textures with bilinear filtering, a warm key light and a cool rim light.
import * as THREE from 'three';

export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A texture painted on a canvas. */
export function paint(w, h, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  return t;
}

/** Fine speckle, so flat colors read as cloth, rubber or metal. */
export function grain(ctx, w, h, amount, seed) {
  const r = rng(seed);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Woodland-style camouflage: overlapping blotches in a few colors on a base. */
export function camo(colors, seed, scale = 1) {
  return paint(128, 128, (x, w, h) => {
    const r = rng(seed);
    x.fillStyle = colors[0];
    x.fillRect(0, 0, w, h);
    for (let layer = 1; layer < colors.length; layer++) {
      x.fillStyle = colors[layer];
      for (let k = 0; k < 9; k++) {
        const cx = r() * w, cy = r() * h, rad = (8 + r() * 14) * scale;
        // Draw wrapped copies so the pattern tiles.
        for (const ox of [-w, 0, w])
          for (const oy of [-h, 0, h]) {
            x.beginPath();
            for (let a = 0; a < 7; a++) {
              const ang = (a / 7) * Math.PI * 2, rr = rad * (0.6 + r() * 0.7);
              const px = cx + ox + Math.cos(ang) * rr * 1.4, py = cy + oy + Math.sin(ang) * rr;
              if (a) x.lineTo(px, py);
              else x.moveTo(px, py);
            }
            x.closePath();
            x.fill();
          }
      }
    }
    grain(x, w, h, 14, seed + 1);
    // Seams and stitching hints.
    x.strokeStyle = 'rgba(0,0,0,0.18)';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(0, h * 0.5);
    x.lineTo(w, h * 0.5);
    x.stroke();
  });
}

/** Plain material with grain, for gear, boots and gloves. */
export function cloth(color, seed, amount = 18) {
  return paint(64, 64, (x, w, h) => {
    x.fillStyle = color;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, amount, seed);
  });
}

/** Painted metal panels with seams, rivets and edge wear. */
export function panels(base, seed, opts = {}) {
  return paint(256, 256, (x, w, h) => {
    const r = rng(seed);
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 16, seed);
    // Panel seams.
    x.strokeStyle = 'rgba(0,0,0,0.45)';
    x.lineWidth = 2;
    for (const p of [0.25, 0.5, 0.75]) {
      x.beginPath();
      x.moveTo(p * w, 0);
      x.lineTo(p * w, h);
      x.stroke();
    }
    x.beginPath();
    x.moveTo(0, h * 0.5);
    x.lineTo(w, h * 0.5);
    x.stroke();
    // Highlights along seams, as if bevelled.
    x.strokeStyle = 'rgba(255,255,255,0.12)';
    x.lineWidth = 1;
    for (const p of [0.25, 0.5, 0.75]) {
      x.beginPath();
      x.moveTo(p * w + 2, 0);
      x.lineTo(p * w + 2, h);
      x.stroke();
    }
    // Rivets.
    x.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 40; i++) {
      x.beginPath();
      x.arc(r() * w, ((r() * 8) | 0) * (h / 8) + 6, 1.6, 0, 7);
      x.fill();
    }
    // Hazard stripe band.
    if (opts.stripe) {
      const y0 = h * 0.82, bh = h * 0.1;
      x.save();
      x.beginPath();
      x.rect(0, y0, w, bh);
      x.clip();
      x.fillStyle = '#d9b33a';
      x.fillRect(0, y0, w, bh);
      x.fillStyle = '#1d1d1f';
      for (let k = -2; k < 20; k++) {
        x.beginPath();
        x.moveTo(k * 24, y0 + bh);
        x.lineTo(k * 24 + 12, y0 + bh);
        x.lineTo(k * 24 + 24, y0);
        x.lineTo(k * 24 + 12, y0);
        x.fill();
      }
      x.restore();
    }
    // Scuffs and grime.
    for (let i = 0; i < 60; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.04 + r() * 0.06})`;
      x.fillRect(r() * w, r() * h, 2 + r() * 10, 1 + r() * 3);
    }
    if (opts.text) {
      x.fillStyle = 'rgba(230,230,220,0.7)';
      x.font = 'bold 18px monospace';
      x.fillText(opts.text, w * 0.06, h * 0.2);
    }
  });
}

export function mat(opts) {
  return new THREE.MeshPhongMaterial({ shininess: 12, specular: 0x1a1a1a, ...opts });
}

/** A box with a few segments so it shades a little rounder than a cube. */
export function box(w, h, d, material) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
  // Pull the corner vertices in a little: a cheap bevel.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ex = Math.abs(Math.abs(x) - w / 2) < 1e-6, ey = Math.abs(Math.abs(y) - h / 2) < 1e-6, ez = Math.abs(Math.abs(z) - d / 2) < 1e-6;
    if (ex + ey + ez >= 2) {
      const k = 0.92;
      p.setXYZ(i, ex ? x * k + x * (1 - k) * 0.5 : x, ey ? y * k + y * (1 - k) * 0.5 : y, ez ? z * k + z * (1 - k) * 0.5 : z);
    }
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

/** A limb segment: a capsule hanging down from its joint, length l. */
export function limb(radiusTop, radiusBottom, l, material, segments = 10) {
  const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, l, segments, 3);
  g.translate(0, -l / 2, 0);
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(g, material));
  const capT = new THREE.Mesh(new THREE.SphereGeometry(radiusTop, segments, 6), material);
  const capB = new THREE.Mesh(new THREE.SphereGeometry(radiusBottom, segments, 6), material);
  capB.position.y = -l;
  grp.add(capT, capB);
  return grp;
}

/** The lights every model is rendered with. */
export function lights(scene, opts = {}) {
  scene.add(new THREE.HemisphereLight(0xb8c4d6, 0x3a332c, opts.ambient ?? 0.9));
  const key = new THREE.DirectionalLight(0xfff0dc, opts.key ?? 2.4);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fd8ff, opts.rim ?? 1.6);
  rim.position.set(4, 3, -5);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0xd8e0ff, 0.5);
  fill.position.set(5, 1, 4);
  scene.add(fill);
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const deg = (d) => (d * Math.PI) / 180;
