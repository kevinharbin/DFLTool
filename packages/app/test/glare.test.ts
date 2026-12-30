// What can be shot is drawn without glare (spec 8, "Bright targets lose shots").
import { describe, expect, it } from 'vitest';
import { capPixels, capShader, GLARE_KNEE, GLARE_MAX, glareLevel } from '../src/glare.ts';

const px = (...c: number[][]) => new Uint8ClampedArray(c.flatMap((x) => [...x, 255]));

describe('glare', () => {
  it('leaves colours under the knee as they are', () => {
    const d = px([120, 90, 60], [GLARE_KNEE, 10, 10], [40, 50, 60]);
    const before = [...d];
    capPixels(d);
    expect([...d]).toEqual(before);
  });

  it('keeps every channel at or under GLARE_MAX, and white at GLARE_MAX', () => {
    const d = px([255, 255, 255], [74, 228, 255], [255, 183, 68], [213, 255, 255], [200, 200, 200]);
    capPixels(d);
    for (let i = 0; i < d.length; i += 4) expect(Math.max(d[i]!, d[i + 1]!, d[i + 2]!)).toBeLessThanOrEqual(GLARE_MAX);
    expect([d[0], d[1], d[2]]).toEqual([GLARE_MAX, GLARE_MAX, GLARE_MAX]);
    expect(glareLevel(255)).toBe(GLARE_MAX);
  });

  it('keeps the hue: channels scale together', () => {
    const d = px([74, 228, 255]);
    capPixels(d);
    expect(d[0]! / d[2]!).toBeCloseTo(74 / 255, 1);
    expect(d[1]! / d[2]!).toBeCloseTo(228 / 255, 1);
  });

  it('greys an effect so red and green rise about together (the detector takes red minus green)', () => {
    const d = px([255, 183, 68]);
    capPixels(d, 0.7);
    expect(d[0]! - d[1]!).toBeLessThan(25);
  });

  it('caps a shader where it writes its final colour', () => {
    const src = 'void main() {\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n  #include <fog_fragment>\n}';
    const out = capShader(src);
    expect(out.indexOf('glareM')).toBeGreaterThan(out.indexOf('#include <colorspace_fragment>'));
    expect(out.indexOf('glareM')).toBeLessThan(out.indexOf('#include <fog_fragment>'));
    expect(capShader('void main() { gl_FragColor = vec4(1.0); }')).toContain('glareM');
  });
});
