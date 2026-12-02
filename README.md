# Laser dry fire arcade (working title)

A browser-based, arcade-style light-gun game for laser dry fire. A camera watches a TV, monitor or projector, finds where each laser flash lands, and the game scores it. Rail-shooter gameplay in the spirit of classic arcade games, with data-driven JSON level packs that other people can create and share.

Status: design complete. The M0 detection test page is ready for the hardware experiments. No game code yet.

## Hardware targets
- Android phone (Pixel 8 or newer) with a USB-C to HDMI adapter, phone camera on a tripod watching the screen.
- Computer with a webcam.
- Lasers: DryFireMag laser cartridge and Mantis Blackbeard (both red).

## Layout
- `site/index.html` is the M0 detection test page: camera and exposure controls, screen mapping, a spot detector in a Web Worker, test runs for the M0 experiments with target, mid-gray and game-like screens, live stats, strike log, JSON export and clip recording.
- `site/renderer.html` is the M2 renderer comparison: the same scene (camera path, parallax layers, depth-sorted sprites behind cover, particles) in Canvas 2D and PixiJS, with frame timing and JSON export.
- Both pages are deployed to GitHub Pages.
- `docs/spec.md` is the product and technical spec, exported from the design doc. `docs/m0-results.md` is the template for the M0 experiment results.
- `.github/workflows/pages.yml` deploys `site/` to GitHub Pages on every push to `main`.

## Running the M0 test
1. Open the Pages URL on the phone or computer (camera access needs HTTPS or localhost).
2. Start the camera and drag the four corner handles onto the corners of the picture.
3. Under Test run, pick an experiment (E2 to E10), start the run and fire. Enter the shots fired afterwards.
4. Export the JSON log, record clips for offline testing, and fill in `docs/m0-results.md`.

For local use: `python3 -m http.server --directory site 8000` and open `http://localhost:8000`.

## Safety
Dry fire only. Firearm unloaded, no live ammunition in the room, laser trainer only. Never point a laser at people, pets or mirror-like surfaces.

## License
Not chosen yet. Until one is added, all rights are reserved.
