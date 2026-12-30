/**
 * Keeps what the player shoots at from glaring (spec 8, "Bright targets lose shots"). The detector sees a
 * laser dot as a rise in the camera's red over what was there; on bright screen content the camera is
 * already near the top of its range, so the dot rises little, and less still than a moving target needs
 * past the content mask (2.5 times the threshold). A drone's bright cyan eye lost every shot while it
 * flew (play log, 2026-12-30). So everything shootable is drawn with its highlights pressed down: a
 * colour's brightest channel is kept under GLARE_MAX, by scaling all three together so its hue stays;
 * anything under GLARE_KNEE is left as it is.
 *
 * Measured from the play video at the camera settings found by Find corners: the brightest screen
 * content reached about 190 of 255 in the camera, the old drone eye too; content capped at 190 on screen
 * leaves the dot about 100 to rise, well past what the mask asks.
 */
import * as THREE from 'three';

/** On screen, 0 to 255: under the knee nothing changes; above it, brightness is pressed toward GLARE_MAX. */
export const GLARE_KNEE = 160;
export const GLARE_MAX = 190;

/** The brightest channel a colour's brightest channel m (0 to 255) is drawn at. */
export function glareLevel(m: number): number {
  if (m <= GLARE_KNEE) return m;
  return GLARE_KNEE + ((m - GLARE_KNEE) * (GLARE_MAX - GLARE_KNEE)) / (255 - GLARE_KNEE);
}

/**
 * Presses down the highlights of RGBA pixels in place. desaturate (0 to 1) also moves each colour toward
 * its own grey first: for effects drawn over targets (sparks), so red and green rise together and the
 * detector, which takes red's rise minus green's, sees little.
 */
export function capPixels(d: Uint8ClampedArray, desaturate = 0) {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
    if (desaturate > 0) {
      const y = 0.3 * r + 0.59 * g + 0.11 * b;
      r += (y - r) * desaturate;
      g += (y - g) * desaturate;
      b += (y - b) * desaturate;
    }
    const m = Math.max(r, g, b);
    if (m > GLARE_KNEE) {
      const k = glareLevel(m) / m;
      r *= k;
      g *= k;
      b *= k;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}

/** A copy of an image, or of the part of it in rect, with its highlights pressed down (see capPixels). */
export function capImage(img: CanvasImageSource & { width: number; height: number }, desaturate = 0, rect?: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const r = rect ?? { x: 0, y: 0, w: img.width, h: img.height };
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(r.w));
  c.height = Math.max(1, Math.round(r.h));
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  const data = x.getImageData(0, 0, c.width, c.height);
  capPixels(data.data, desaturate);
  x.putImageData(data, 0, 0);
  return c;
}

/** The same curve in GLSL, on the colour as it goes to the screen (after the output colour conversion). */
export const GLARE_GLSL = `
{
  float glareM = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
  float glareK = ${(GLARE_KNEE / 255).toFixed(5)};
  if (glareM > glareK) gl_FragColor.rgb *= (glareK + (glareM - glareK) * ${((GLARE_MAX - GLARE_KNEE) / (255 - GLARE_KNEE)).toFixed(5)}) / glareM;
}`;

/** Draws a 3D model's material with its highlights pressed down, as capPixels does for sprites. */
export function capMaterial(m: THREE.Material) {
  if (m.userData.glare) return;
  m.userData.glare = true;
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.fragmentShader = capShader(shader.fragmentShader);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|glare`;
  m.needsUpdate = true;
}

/** A fragment shader with the cap added where it writes its final colour. */
export function capShader(src: string): string {
  for (const at of ['#include <colorspace_fragment>', '#include <dithering_fragment>']) if (src.includes(at)) return src.replace(at, `${at}\n${GLARE_GLSL}`);
  return src.replace(/\}\s*$/, `${GLARE_GLSL}\n}`);
}
