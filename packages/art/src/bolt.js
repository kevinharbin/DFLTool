// The drone's bolt: a cyan plasma orb (not red: the laser detector looks for red). Frames 0-1 pulse,
// 2-3 burst and fade. Painted in 2D; it is a glow, not a model.
export function boltSheet() {
  const W = 128, c = document.createElement('canvas');
  c.width = W * 4;
  c.height = W;
  const x = c.getContext('2d');
  const orb = (cx, r, a, crackle) => {
    const g = x.createRadialGradient(cx, W / 2, 0, cx, W / 2, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.25, `rgba(200,250,255,${a})`);
    g.addColorStop(0.55, `rgba(70,210,255,${a * 0.7})`);
    g.addColorStop(1, 'rgba(40,140,255,0)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(cx, W / 2, r, 0, 7);
    x.fill();
    x.strokeStyle = `rgba(210,245,255,${a * 0.9})`;
    x.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + crackle;
      x.beginPath();
      let px = cx + Math.cos(ang) * r * 0.2, py = W / 2 + Math.sin(ang) * r * 0.2;
      x.moveTo(px, py);
      for (let s = 1; s <= 3; s++) {
        const rr = r * (0.2 + s * 0.22), j = ((k * 7 + s * 3) % 5) * 0.08 - 0.16;
        px = cx + Math.cos(ang + j) * rr;
        py = W / 2 + Math.sin(ang + j) * rr;
        x.lineTo(px, py);
      }
      x.stroke();
    }
  };
  orb(W * 0.5, W * 0.42, 1, 0);
  orb(W * 1.5, W * 0.46, 1, 0.5);
  // Burst: a ring and a fading core.
  for (const [i, rr, a] of [[2, 0.36, 0.8], [3, 0.47, 0.35]]) {
    orb(W * (i + 0.5), W * rr * 0.7, a * 0.7, i);
    x.strokeStyle = `rgba(150,235,255,${a})`;
    x.lineWidth = 6 - i;
    x.beginPath();
    x.arc(W * (i + 0.5), W / 2, W * rr, 0, 7);
    x.stroke();
  }
  return c.toDataURL('image/png');
}
