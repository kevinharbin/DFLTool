/**
 * Replay a recorded clip through the M0 detector, frame by frame, with the clip's own timestamps.
 * Needs ffmpeg and ffprobe on the PATH.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  DEFAULT_PARAMS,
  replay,
  scoreSuite,
  summarize,
  type SuiteRecord,
  type SuiteScore,
  type ColorFilter,
  type DetectorParams,
  type Quad,
  type ReplayFrame,
  type ReplayResult,
  type Signal,
} from '../src/index.ts';

const HELP = `Replay a recorded clip through the M0 detector.

Usage: pnpm replay <clip> [options]

Options:
  --log <file>        Laser log JSON exported from the test page: use its detector size,
                      detector settings and screen corners (options below override it)
  --width <px>        Detector width (default: the log's, else 640); height follows the clip's
                      aspect ratio. With a comma list, areas scale with the pixel count
  --signal <s>        luma, red, green or white: what must rise for a pixel to count as lit (default
                      ${DEFAULT_PARAMS.signal}); red and green subtract the other channel's rise
  --threshold <n>     Rise of the signal for a pixel to count as lit (default ${DEFAULT_PARAMS.threshold})
  --min-area <n>      Smallest spot in detector pixels (default ${DEFAULT_PARAMS.minArea})
  --max-area <n>      Largest spot in detector pixels (default ${DEFAULT_PARAMS.maxArea})
  --debounce <ms>     Least time between strikes (default 80)
  --color <c>         any, red or green (default any)
  --headroom <n>      Headroom threshold (ShootOFF): smaller rises count on bright pixels; 0 = off (default)
  --motion <n>        Motion threshold (ShootOFF): raise the threshold by up to this share while many
                      pixels are lit; 0 = off (default)
  --quad <corners>    Screen corners as x,y;x,y;x,y;x,y in 0..1 camera coordinates,
                      top left first, clockwise (default: the whole frame)
  --suite <n>         Score test suite n from the log (1 = the first suite in it). By default the
                      suite recorded with this clip is found by its file name
  --json <file>       Write the strikes and summary as JSON
  -h, --help          Show this help

Give a comma list for --width, --signal, --threshold, --headroom, --motion, --min-area, --max-area or --debounce (for example
--threshold 30,40,50) to try every combination and print a comparison table.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    log: { type: 'string' },
    width: { type: 'string' },
    threshold: { type: 'string' },
    signal: { type: 'string' },
    'min-area': { type: 'string' },
    'max-area': { type: 'string' },
    debounce: { type: 'string' },
    color: { type: 'string' },
    headroom: { type: 'string' },
    motion: { type: 'string' },
    quad: { type: 'string' },
    json: { type: 'string' },
    suite: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (values.help || !positionals[0]) {
  console.log(HELP);
  process.exit(values.help ? 0 : 1);
}
// pnpm runs this from the package folder; resolve paths from where the command was typed.
const here = (p: string) => resolve(process.env.INIT_CWD ?? process.cwd(), p);
const clip = here(positionals[0]);

interface PageLog {
  detectorSize?: [number, number];
  quad?: [number, number][];
  suites?: SuiteRecord[];
  pictureMm?: [number, number];
  params?: { thr?: number; deb?: number; mina?: number; maxa?: number; color?: ColorFilter; signal?: Signal; motion?: number };
}
function readLog(file: string): PageLog {
  try {
    return JSON.parse(readFileSync(here(file), 'utf8')) as PageLog;
  } catch (e) {
    fail(`Could not read the log ${here(file)}: ${(e as Error).message}`);
  }
}
const log: PageLog = values.log ? readLog(values.log) : {};

const list = (v: string | undefined, fallback: number, name: string): number[] => {
  if (v === undefined) return [fallback];
  const xs = v.split(',').map((s) => Number(s.trim()));
  if (!xs.length || xs.some((x) => !Number.isFinite(x))) fail(`--${name} must be a number or a comma list of numbers`);
  return xs;
};

function parseQuad(s: string): Quad {
  const pts = s.split(';').map((p) => p.split(',').map(Number));
  if (pts.length !== 4 || pts.some((p) => p.length !== 2 || p.some((v) => !Number.isFinite(v)))) {
    fail('--quad needs four x,y pairs separated by semicolons, for example 0.1,0.1;0.9,0.1;0.9,0.9;0.1,0.9');
  }
  return pts as unknown as Quad;
}

const WHOLE_FRAME: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const quad: Quad = values.quad ? parseQuad(values.quad) : log.quad?.length === 4 ? (log.quad as unknown as Quad) : WHOLE_FRAME;
const color = (values.color ?? log.params?.color ?? 'any') as ColorFilter;
if (!['any', 'red', 'green'].includes(color)) fail('--color must be any, red or green');

function pickSuite(): SuiteRecord | null {
  const all = log.suites ?? [];
  if (values.suite !== undefined) {
    const s = all[Number(values.suite) - 1];
    if (!s) fail(`--suite ${values.suite}: the log has ${all.length} suite(s)`);
    return s;
  }
  // Uploaded or renamed copies keep the original name at the end.
  return all.find((s) => s.clip && basename(clip).endsWith(s.clip)) ?? null;
}
const suite = pickSuite();
if (suite && !suite.pictureMm && log.pictureMm) suite.pictureMm = log.pictureMm;

function probeSize(file: string): [number, number] {
  let out: string;
  try {
    out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', file], { encoding: 'utf8' });
  } catch (e) {
    fail(`Could not read ${file} with ffprobe. Is ffmpeg installed?\n${String(e)}`);
  }
  const s = (JSON.parse(out) as { streams?: { width?: number; height?: number }[] }).streams?.[0];
  if (!s?.width || !s.height) fail(`${file} has no video stream`);
  return [s.width, s.height];
}

/** Per-frame presentation times in ms; gaps in the list are filled from the median interval. */
function frameTimes(file: string): number[] {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  return out
    .split('\n')
    .map((l) => l.trim().replace(/,$/, ''))
    .filter(Boolean)
    .map((v) => parseFloat(v) * 1000);
}

async function* decode(file: string, w: number, h: number, times: number[]): AsyncGenerator<ReplayFrame> {
  const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${w}:${h}:flags=bilinear`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1']);
  let stderr = '';
  ff.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  const closed = new Promise<number | null>((res) => ff.on('close', res));
  const good = times.filter(Number.isFinite);
  const step = good.length > 1 ? (good[good.length - 1]! - good[0]!) / (good.length - 1) : 1000 / 30;
  const size = w * h * 4;
  let buf: Buffer = Buffer.alloc(0);
  let i = 0, lastTs = -step;
  for await (const chunk of ff.stdout as AsyncIterable<Buffer>) {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    while (buf.length >= size) {
      const t = times[i];
      const ts = t !== undefined && Number.isFinite(t) && t > lastTs ? t : lastTs + step;
      lastTs = ts;
      yield { ts, rgba: buf.subarray(0, size) };
      buf = buf.subarray(size);
      i++;
    }
  }
  const code = await closed;
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`);
}

const [vw, vh] = probeSize(clip);
const baseWidth = log.detectorSize?.[0] ?? 640;
const widths = list(values.width, baseWidth, 'width');
if (widths.some((w) => !(w > 0))) fail('--width must be a positive number or a comma list of them');
const heightFor = (w: number) => (w === log.detectorSize?.[0] && log.detectorSize[1] ? log.detectorSize[1] : Math.round((w * vh) / vw));
/** Areas are given for the first width (or the log's); scale them with the pixel count at other widths. */
const areaScale = (w: number) => (w / (values.width ? widths[0]! : baseWidth)) ** 2;
const times = frameTimes(clip);

const signals = (values.signal ?? log.params?.signal ?? DEFAULT_PARAMS.signal).split(',').map((v) => v.trim()) as Signal[];
if (signals.some((v) => !['luma', 'red', 'green', 'white'].includes(v))) fail('--signal must be luma, red, green or white, or a comma list of them');
const grid = {
  threshold: list(values.threshold, log.params?.thr ?? DEFAULT_PARAMS.threshold, 'threshold'),
  minArea: list(values['min-area'], log.params?.mina ?? DEFAULT_PARAMS.minArea, 'min-area'),
  maxArea: list(values['max-area'], log.params?.maxa ?? DEFAULT_PARAMS.maxArea, 'max-area'),
  debounce: list(values.debounce, log.params?.deb ?? 80, 'debounce'),
  headroom: list(values.headroom, 0, 'headroom'),
  motion: list(values.motion, log.params?.motion ?? 0, 'motion'),
};
const combos: { width: number; params: DetectorParams; debounceMs: number }[] = [];
for (const width of widths)
for (const signal of signals)
for (const threshold of grid.threshold)
  for (const minArea of grid.minArea)
    for (const maxArea of grid.maxArea)
      for (const debounceMs of grid.debounce)
        for (const headroom of grid.headroom)
          for (const motion of grid.motion) {
            const k = areaScale(width);
            combos.push({ width, params: { threshold, signal, minArea: Math.max(1, Math.round(minArea * k)), maxArea: Math.max(1, Math.round(maxArea * k)), color, quad, headroom, motion }, debounceMs });
          }

const f1 = (v: number | null, d = 1) => (v === null ? '-' : v.toFixed(d));
const table = (head: string[], rows: (string | number)[][]) => {
  const cells = [head, ...rows.map((r) => r.map(String))];
  const w = head.map((_, c) => Math.max(...cells.map((r) => r[c]!.length)));
  return cells.map((r) => r.map((v, c) => v.padStart(w[c]!)).join('  ')).join('\n');
};

console.log(`Clip ${clip}: ${vw}x${vh}, ${times.length} frames. Detector ${widths.map((w) => `${w}x${heightFor(w)}`).join(', ')}, color ${color}${signals.length === 1 ? `, signal ${signals[0]}` : ''}.`);
if (suite) console.log(`Scoring suite ${suite.suite} (${suite.screens.length} screens${suite.aborted ? ', stopped early' : ''}).`);
const results: { width: number; params: DetectorParams; debounceMs: number; result: ReplayResult; score: SuiteScore | null }[] = [];
for (const c of combos) {
  const height = heightFor(c.width);
  const result = await replay(decode(clip, c.width, height, times), { width: c.width, height, params: c.params, debounceMs: c.debounceMs });
  // Clip timestamps start at 0 when the recording starts, the same clock as the suite record.
  const score = suite ? scoreSuite(result.strikes.map((k) => ({ t: k.ts, screen: k.screen })), suite, vw / vh) : null;
  results.push({ ...c, result, score });
}

if (results.length === 1) {
  const { result, score } = results[0]!;
  const s = summarize(result);
  console.log(`${s.frames} frames in ${s.seconds.toFixed(1)} s (${s.fps.toFixed(1)} fps, longest gap ${result.maxGapMs.toFixed(0)} ms), ${s.flashFrames} flash frames.`);
  console.log(`${s.strikes} strikes. Mean pulse ${f1(s.meanPulseFrames)} frames, ${f1(s.meanPulseMs, 0)} ms. Mean area ${f1(s.meanArea)}, mean peak ${f1(s.meanPeak, 0)}.\n`);
  if (result.strikes.length) {
    console.log(
      table(
        ['#', 'clip ms', 'screen x', 'screen y', 'area', 'peak', 'color', 'conf', 'pulse fr', 'pulse ms'],
        result.strikes.map((k) => [k.n, Math.round(k.ts), k.screen[0].toFixed(4), k.screen[1].toFixed(4), k.area, k.peak, k.color, k.confidence.toFixed(2), k.pulseFrames ?? '-', k.pulseMs ?? '-']),
      ),
    );
  }
  if (score) {
    console.log('\n' + table(
      ['screen', 'name', 'exposure', 'found', 'extra', 'aim mm'],
      score.screens.map((s) => [s.n, s.name, s.exposureMs === undefined ? '-' : s.exposureMs === 'auto' ? 'auto' : `${s.exposureMs} ms`, `${s.found}/${s.targets}`, s.extra, f1(s.aimMm)]),
    ));
    console.log(`\nTargets found ${score.found} of ${score.targets}. Extra strikes ${score.extra}. Strikes outside the screens ${score.outside}.`);
  }
} else {
  console.log(
    table(
      ['width', 'signal', 'threshold', 'headroom', 'motion', 'min area', 'max area', 'debounce', 'strikes', ...(suite ? ['found', 'extra', 'outside'] : []), 'pulse fr', 'pulse ms', 'mean area', 'flash fr'],
      results.map(({ width, params: p, debounceMs, result, score }) => {
        const s = summarize(result);
        const sc = score ? [`${score.found}/${score.targets}`, score.extra, score.outside] : [];
        return [width, p.signal, p.threshold, p.headroom ?? 0, p.motion ?? 0, p.minArea, p.maxArea, debounceMs, s.strikes, ...sc, f1(s.meanPulseFrames), f1(s.meanPulseMs, 0), f1(s.meanArea), s.flashFrames];
      }),
    ),
  );
}

if (values.json) {
  const out = {
    clip,
    video: [vw, vh],
    suite: suite ? { suite: suite.suite, clip: suite.clip } : null,
    runs: results.map(({ width, params, debounceMs, result, score }) => ({ detectorSize: [width, heightFor(width)], params, debounceMs, summary: summarize(result), score, strikes: result.strikes })),
  };
  writeFileSync(here(values.json), JSON.stringify(out, null, 1));
  console.log(`\nWrote ${here(values.json)}`);
}
