/**
 * Rebuilds pixel-blackbeard.bin.gz and pixel-blackbeard.times.json from the original clip (not in the repo): small crops of the
 * Pixel recording around four Blackbeard hits on a gray screen, and around two quiet areas.
 * Usage: pnpm exec tsx packages/detector/test/fixtures/extract-pixel.ts <laser-clip.webm>
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { CROP, WINDOWS } from './pixel-blackbeard.ts';

const clip = process.argv[2];
if (!clip) throw new Error('Give the clip path');
const times = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', clip], { encoding: 'utf8' })
  .split('\n').map((l) => parseFloat(l)).filter(Number.isFinite);
const parts: Buffer[] = [];
const windowTimes: number[][] = [];
for (const w of WINDOWS) {
  const first = times.findIndex((t) => t >= w.from);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', clip, '-vf', `crop=${CROP}:${CROP}:${w.x0}:${w.y0}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 1 << 30 });
  const size = CROP * CROP * 3;
  for (let i = 0; i < w.frames; i++) parts.push(raw.subarray((first + i) * size, (first + i + 1) * size));
  windowTimes.push(times.slice(first, first + w.frames).map((t) => Math.round(t * 10000) / 10));
  if (Math.abs(times[first]! - w.from) > 0.05) throw new Error(`No frame near ${w.from} s`);
}
writeFileSync(new URL('./pixel-blackbeard.bin.gz', import.meta.url), gzipSync(Buffer.concat(parts), { level: 9 }));
writeFileSync(new URL('./pixel-blackbeard.times.json', import.meta.url), JSON.stringify(windowTimes) + '\n');
