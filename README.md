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
2. Start the camera and press **Find corners**: the page goes black, then light gray, for about five seconds while the camera watches, and places the corner handles on the picture's corners. If it cannot find them it says why and leaves the handles alone; drag them onto the corners yourself. **Undo corners** puts back the previous ones.
3. Under Test suites, press **Record suite A** (screen content) or **Record suite B** (camera exposure; needs manual exposure). After a countdown that lets the browser's messages clear, ten full-screen screens with three targets each run for 2 seconds each. Hit each target once. The clip downloads at the end.
4. Press **Export JSON**. The export holds the suite timing and target positions that replay needs to score the clip.
5. For single experiments, use Test run instead: pick E2 to E10, start the run and fire, then enter the shots fired.
6. Fill in `docs/m0-results.md`.

The detector reads only the part of the camera image inside the corners, at 1280 px wide by default. In headless Chromium at 1280x720 it takes about 4 ms a frame (1.4 ms to read the pixels, 2.9 ms to detect), down from about 12 ms. The page shows the read and detect times separately.

The detector's default signal is **red rise**: a pixel counts when its red channel rises by the threshold more than its green channel does. On the first Pixel clip, a Blackbeard spot on a gray screen raised red by about 40 but brightness by only about 25, so the brightness detector missed every hit.

## Replaying recorded clips
`pnpm replay` runs a clip recorded on the test page through the same detector, frame by frame with the clip's own timestamps, so detector settings can be tuned without firing again. It needs ffmpeg.

```bash
pnpm replay laser-clip.webm --log laser-log.json
```

`--log` takes the detector size, settings and screen corners from the page's JSON export. Give a comma list to compare settings:

```bash
pnpm replay laser-clip.webm --log laser-log.json --threshold 30,40,50 --min-area 2,3,5
```

For a test suite clip, give the JSON export that holds the suite. Replay finds the suite by the clip's file name and scores it screen by screen (targets found, extra strikes, aim offset in mm). With a comma list, the comparison table shows targets found per setting:

```bash
pnpm replay laser-suite-A-1796269262683.webm --log laser-log.json --signal red,luma --threshold 15,18,22 --width 640,1280
```

`pnpm replay --help` lists every option.

## Safety
Dry fire only. Firearm unloaded, no live ammunition in the room, laser trainer only. Never point a laser at people, pets or mirror-like surfaces.

## License
Not chosen yet. Until one is added, all rights are reserved.
