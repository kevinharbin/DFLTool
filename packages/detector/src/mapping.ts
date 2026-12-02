/** Screen mapping (spec 7.1): a homography from the screen quad seen by the camera to the picture. */

export type Point = readonly [number, number];
export type Quad = readonly [Point, Point, Point, Point];
/** Row-major 3x3 matrix with h[8] = 1. */
export type Homography = readonly number[];

export const UNIT_SQUARE: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/** Gaussian elimination with partial pivoting. Mutates A and b. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[p]![i]!)) p = r;
    [A[i], A[p]] = [A[p]!, A[i]!];
    [b[i], b[p]] = [b[p]!, b[i]!];
    const Ai = A[i]!;
    if (Math.abs(Ai[i]!) < 1e-12) throw new Error('Degenerate quad: the corners must form a convex shape');
    for (let r = i + 1; r < n; r++) {
      const Ar = A[r]!;
      const f = Ar[i]! / Ai[i]!;
      for (let c = i; c < n; c++) Ar[c]! -= f * Ai[c]!;
      b[r]! -= f * b[i]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let c = i + 1; c < n; c++) s -= A[i]![c]! * x[c]!;
    x[i] = s / A[i]![i]!;
  }
  return x;
}

/** Direct linear transform from four point pairs. */
export function homography(src: readonly Point[], dst: readonly Point[]): Homography {
  if (src.length !== 4 || dst.length !== 4) throw new Error('homography needs exactly four point pairs');
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]!;
    const [u, v] = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return [...solve(A, b), 1];
}

export function applyHomography(h: Homography, x: number, y: number): [number, number] {
  const w = h[6]! * x + h[7]! * y + 1;
  return [(h[0]! * x + h[1]! * y + h[2]!) / w, (h[3]! * x + h[4]! * y + h[5]!) / w];
}

/** Maps normalized camera coordinates inside `quad` to normalized picture coordinates. */
export function cameraToScreen(quad: Quad): Homography {
  return homography(quad, UNIT_SQUARE);
}

/** True when (x, y) lies inside the convex quad (edges count as inside). */
export function insideQuad(quad: Quad, x: number, y: number): boolean {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i]!;
    const b = quad[(i + 1) % 4]!;
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c !== 0) {
      if (s && Math.sign(c) !== s) return false;
      s = Math.sign(c);
    }
  }
  return true;
}
