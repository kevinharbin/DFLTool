# M0 results: laser detection prototype

Status: not started. Fill this in as the experiments run, then update the spec numbers (spec section 13.1, "Outputs that feed back into the spec").

M0 answers one question: can a browser camera pipeline find laser strikes on a screen accurately and fast enough, on the Pixel 8 and on a desktop webcam?

## Setup

| Item | Value |
| --- | --- |
| Test page version (commit) | |
| Phone, browser and version | |
| Webcam (E9) | |
| Display, size, glossy or matte | |
| Picture size on the screen (mm, width x height) | |
| Shooter distance | |
| Room lighting | |
| Lasers | DryFireMag (red), Mantis Blackbeard (red) |

## How to run each test on the page

1. Open the test page, press **Start camera**, and drag the four corner handles onto the corners of the picture.
2. Enter the picture size in mm under **Test run**. Spread and offset are reported in mm from it.
3. Pick the test, check the screen and stop time it suggests, and type a label (laser, distance, frame rate, exposure).
4. Press **Start run**. A full-screen test screen ends the run when you tap it or press Escape, or when the stop time runs out.
5. After the run, type the number of shots fired in the **Runs** table.
6. Press **Export JSON** at the end of the session and save the file with **Record clip** videos next to this document (large clips outside the repo or with Git LFS).

## Results

| # | Experiment | Page settings | Result | Pass? |
| --- | --- | --- | --- | --- |
| E1 | Camera capabilities | Camera capabilities panel | Max fps at 720p: / 1080p: . Manual exposure: yes/no. Exposure range: . Lenses listed: | n/a |
| E2 | Pulse capture | Test E2, this page | DryFireMag pulse: frames at 30 fps, frames at 60 fps, about ms. Blackbeard: frames (expected about 60 ms). Spot area: . Peak: | n/a |
| E3 | Detection rate | Test E3, mid gray, then game-like | DryFireMag: % gray, % game. Blackbeard: % gray, % game | Target 95% or better at 30 fps |
| E4 | Fast strings | Test E4, this page | Separated at 60 fps, short exposure: %. At 30 fps: % | Target 90% or better at 60 fps |
| E5 | Position repeatability | Test E5, target dots | Spread (SD) x, y: mm. Mean offset from dots: mm | Target about 3 mm SD on a 55-inch screen at 10 ft |
| E6 | False positives | Test E6, game-like, 300 s | False detections per 5 min: | Target fewer than 1 |
| E7 | Latency | Second phone filming at high frame rate | Flash to marker: ms | Target 150 ms or less |
| E8 | Sustained load | Test E8, 1200 s, at 30 and 60 fps | Detector time avg / max: ms. Frame rate at start / end: . Dropped frames: | Target 8 ms or less, no sustained drop |
| E9 | Webcam path | Repeat E1 to E6 on the webcam | | |
| E10 | Screen surface | Test E10, glossy and matte | Detection glossy: %, matte: % | |

The exported JSON holds a per-second timeline (frame rate, jitter, detector time, dropped frames) for E8, per-strike pulse length, area, peak brightness and color for E2, and per-dot spread for E5.

## Decision

- [ ] Single-shot detection, repeatability and false positives pass at 30 fps: move to M1.
- [ ] They pass only at 60 fps or only with manual exposure: these become setup requirements for the setup wizard.
- [ ] Neither works: evaluate a lower-noise resolution, the microphone click as a confirming signal, or a native companion app.

## Numbers to feed back into the spec

| Spec item | Value from M0 |
| --- | --- |
| DryFireMag pulse length | |
| Debounce default (now 80 ms) | |
| Exposure limits for the setup wizard | |
| Detector settings (threshold, areas, detector width) | |
| Frame rate and resolution to request | |
| Recorded test clips | |
