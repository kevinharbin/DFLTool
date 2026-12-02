# Laser dry fire arcade (working title)

A browser-based, arcade-style light-gun game for laser dry fire. A camera watches a TV, monitor or projector, finds where each laser flash lands, and the game scores it. Rail-shooter gameplay in the spirit of classic arcade games, with data-driven JSON level packs that other people can create and share.

Status: design complete, M0 detection prototype in progress. No game code yet.

## Hardware targets
- Android phone (Pixel 8 or newer) with a USB-C to HDMI adapter, phone camera on a tripod watching the screen.
- Computer with a webcam.
- Lasers: DryFireMag laser cartridge and Mantis Blackbeard (both red).

## Layout
- `site/index.html` is the M0 detection test page (camera, exposure, screen mapping, spot detector, strike log, clip recording). It is deployed to GitHub Pages.
- `docs/` holds the product and technical spec (export it from the design doc and save it as `docs/spec.md`).
- `.github/workflows/pages.yml` deploys `site/` to GitHub Pages on every push to `main`.

## Running the M0 test
1. Open the Pages URL on the phone or computer (camera access needs HTTPS or localhost).
2. Start the camera, drag the four corner handles onto the screen corners, and fire.
3. Export the JSON log and record clips for offline testing.

For local use: `python3 -m http.server --directory site 8000` and open `http://localhost:8000`.

## Safety
Dry fire only. Firearm unloaded, no live ammunition in the room, laser trainer only. Never point a laser at people, pets or mirror-like surfaces.

## License
Not chosen yet. Until one is added, all rights are reserved.
