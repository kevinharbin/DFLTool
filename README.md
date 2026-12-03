# Laser dry fire arcade (working title)

A browser-based, arcade-style light-gun game for laser dry fire. A camera watches a TV, monitor or projector, finds where each laser flash lands, and the game scores it. Rail-shooter gameplay in the spirit of classic arcade games, with data-driven JSON level packs that other people can create and share.

Status: design complete. The M0 detection test page is ready for the hardware experiments. No game code yet.

## Hardware targets
- Android phone (Pixel 8 or newer) with a USB-C to HDMI adapter, phone camera on a tripod watching the screen.
- Computer with a webcam.
- Lasers: DryFireMag laser cartridge and Mantis Blackbeard (both red).

## Layout
A pnpm workspace in TypeScript (strict), built with Vite and tested with Vitest.

- `packages/detector` (`@dfl/detector`): laser spot detection, strike tracking (debounce and pulse length) and screen mapping (homography), with unit tests and the clip replay command. The M0 page and the replay use this same code.
- `packages/app` (`@dfl/app`): the pages deployed to GitHub Pages.
  - `index.html` is the M0 detection test page: camera and exposure controls, screen mapping, the detector in a Web Worker, test runs for the M0 experiments with target, mid-gray and game-like screens, live stats, strike log, JSON export and clip recording.
  - `renderer.html` is the M2 renderer comparison: the same scene (camera path, parallax layers, depth-sorted sprites behind cover, particles) in Canvas 2D and PixiJS, with frame timing and JSON export.
- `docs/spec.md` is the product and technical spec, exported from the design doc. `docs/m0-results.md` is the template for the M0 experiment results.
- `.github/workflows/ci.yml` runs lint, type check, tests and build on every push and pull request, and deploys `packages/app/dist` to GitHub Pages from `main`.

## Development
Needs Node 22 or newer and pnpm 10 (`corepack enable` installs the pinned version).

```bash
pnpm install
```

```bash
pnpm dev
```

`pnpm dev` serves the pages at `http://localhost:5173` (camera access works on localhost). `pnpm check` runs lint, type check, tests and build, the same as CI.

## Running the M0 test
1. Open the Pages URL on the phone or computer (camera access needs HTTPS or localhost).
2. Start the camera and drag the four corner handles onto the corners of the picture.
3. Under Test run, pick an experiment (E2 to E10), start the run and fire. Enter the shots fired afterwards.
4. Export the JSON log, record clips for offline testing, and fill in `docs/m0-results.md`.

## Replaying recorded clips
`pnpm replay` runs a clip recorded on the test page through the same detector, frame by frame with the clip's own timestamps, so detector settings can be tuned without firing again. It needs ffmpeg.

```bash
pnpm replay laser-clip.webm --log laser-log.json
```

`--log` takes the detector size, settings and screen corners from the page's JSON export. Give a comma list to compare settings:

```bash
pnpm replay laser-clip.webm --log laser-log.json --threshold 30,40,50 --min-area 2,3,5
```

`pnpm replay --help` lists every option.

## Safety
Dry fire only. Firearm unloaded, no live ammunition in the room, laser trainer only. Never point a laser at people, pets or mirror-like surfaces.

## License
Not chosen yet. Until one is added, all rights are reserved.
