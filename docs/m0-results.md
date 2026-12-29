# M0 results: laser detection prototype

Status: in progress (Pixel clip 2026-12-03, first TV session 2026-12-22, five projector sessions 2026-12-29). Fill this in as the experiments run, then update the spec numbers (spec section 13.1, "Outputs that feed back into the spec").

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

1. Open the test page, press **Start camera**, and press **Find corners** (or drag the four corner handles onto the corners of the picture). Check the outline on the preview.
2. Enter the picture size in mm under **Camera**. Spread and offset are reported in mm from it.
3. Pick the test, check the screen and stop time it suggests, and type a label (laser, distance, frame rate, exposure).
4. Press **Start run**. A full-screen test screen ends the run when you tap it or press Escape, or when the stop time runs out.
5. After the run, type the number of shots fired in the **Runs** table.
6. Press **Export JSON** at the end of the session and save the file with **Record clip** videos next to this document (large clips outside the repo or with Git LFS).

## Test suites

**Record suite A** and **Record suite B** on the test page run ten full-screen screens of three targets each (4 seconds per screen by default; 2 was too short to hit all three targets in the first TV session) while recording the camera. Hit each target once. Then press **Export JSON** and replay the clip with the export: `pnpm replay laser-suite-A-....webm --log laser-log-....json` scores targets found, extra strikes and aim offset per screen, for any detector settings.

- Suite A, screen content: mid gray, black, white, small dots on light gray, dark red, targets near the edges, a busy checkerboard, the moving game scene, half white and half black, a night scene.
- Suite B, camera exposure: mid gray and the moving game scene at automatic exposure, then 8, 4, 2 and 1 ms (needs manual exposure).
- Suite C, zero target: the game's zeroing screen, five screens of 6 s, one careful shot at the centre dot on each, a cyan mark where each landed. Its aim offsets show where a shot at the centre is recorded (mapping error plus aim).

## First Pixel session (2026-12-03)

Pixel 8, Chrome 158, 1280x720, Blackbeard at 10 ft, gray screen, room lights on, detector at 1280 px, brightness signal, threshold 50.

- The detector missed all four hits in the clip. Each spot was about 3 to 4 camera pixels and raised the red channel by about 40 but luminance by only about 25.
- Every logged strike was false: browser toasts, the full-screen hint, page scrolling, and two spots where the corner handles included the TV bezel. The tracker merged anything lit in consecutive frames into one pulse, so these stuck spots made pulses of 1 to 15 seconds and could swallow real hits.
- Detector time at 1280 px was 30 to 40 ms per frame (target 8 ms), so the camera ran at 15 to 30 fps with dropped frames.
- Fixes: red-rise signal (default threshold 18), pixels lit for more than 15 frames go into the background, a scene flash re-takes the background, and a spot far from the current pulse starts a new one. On the same clip: 4 of 4 hits at 1280 px (min area 2, max 60), 3 of 4 at 640 px (min 1, max 15), with about 1 false strike in the 8 quiet seconds plus a few while a toast faded. Crops of the four hits are test fixtures in `packages/detector/test/fixtures`.

## First TV session (2026-12-22)

Android phone, Chrome 145, rear camera 1280x720 at 30 fps (automatic exposure, about 83 ms reported), detector at 1280 px with the worker reading frames by `copyTo`. A 55-inch TV (picture 1218 x 685 mm), red signal, threshold 18, debounce 80 ms, area 2 to 60. Eight runs (E2, E3 and E5 on no screen, target dots, gray and the game scene); shots fired were not entered and no suite was run, so there is no detection rate.

- **Hits are bright.** The strikes that are surely shots rose 140 to 240 (median about 190), with an area of 36 to 59 px, lasting 1 to 2 frames (35 to 105 ms). That is 4 to 6 times the first Pixel session's hits.
- **Repeatability.** Shots at the bottom-centre dot in run 6 spread 3.8 x 2.0 mm (SD), against the 3 mm target. Their group sat about 25 mm right of and 25 mm above the dot: laser zero or a small corner error.
- **False strikes: 2 to 6 per second all session**, between runs and on the plain gray screen too (about 3/s), the game scene the worst (6/s). They were dim (rise 18 to 80, median 33) and all in the left third of the picture. Of 1,014 strikes, about 750 were this flicker. The phone was mirrored to the TV, which likely adds compression flicker.
- **Threshold.** A threshold of 90 to 100 would have left about 24 of the 750 and kept every sure hit. This led to the automatic threshold (spec section 8, step 4): measured after Find corners, 1.3 times the loudest flicker, between 18 and 120.
- **Speed.** 30 fps held; each frame took 14 ms (read 6.5, detect 7.8; target 8 ms, though 30 fps leaves 33). One burst of about 1,600 dropped frames, probably while the page went full screen.
- **Suite A rerun (2 s screens, same evening):** 12 of 30 targets found at threshold 18, 6 at 90. The camera saw even the mid-gray screen as white (automatic exposure 8.3 ms), so hits on light screens vanished; 11 of the 12 found were on dark screens. Hits rose only 20 to 67, with the picture smaller in the camera view than before (the phone farther away): the dot was about 3 camera pixels. This led to darkening the camera after Find corners (spec section 8, step 1).
- **Next session:** run Record suite A and B (now at the top of the page), enter shots fired for each run, record a clip, and try threshold 90.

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

## Detector speed and automatic corners (2026-12-03)

- The detector now reads only the picture inside the corners and works in integers. On 120 frames of the first Pixel clip in Node, red rise went from 6.7 to 2.7 ms a frame and brightness from 4.1 to 1.9 ms, with the same strikes found. In headless Chromium with a 1280x720 camera, the whole step went from 11.9 to 4.3 ms at detector width 1280 (1.4 ms read, 2.9 ms detect) and from 7.9 to 6.4 ms at 640, where scaling the image is the slow part. The default detector width is now 1280.
- **Find corners** shows the screen black, then light gray, and compares the two camera images. The picture is the large region that changed; the page fits a straight line to each side and intersects them. On simulated camera images it lands within half a camera pixel. It refuses, with a reason, when the change was too small, the picture runs off the camera view, the sides are not straight (a toast or window over the picture), or part of the picture did not change. On the dark page and gray screen from the first Pixel clip it refuses rather than return wrong corners.
- Not yet measured on the Pixel. The next session's timeline shows read and detect times.

## Darkened camera and a dark room (2026-12-23)

- **Camera darkened by Find corners, room light on** (4 s screens, all three targets hit on every screen): suite A 13 of 30, suite B 16 of 30 on replay. On the mid-gray screens no laser dot shows at all, even searched for by hand in the raw frames; dark screens found most hits.
- **Room light off, TV slightly dimmed:** suite A 17 of 30. Dark screens 13 of 15 (dark red, dark gray and the night scene 3 of 3); mid gray, white and light gray 1 of 9.
- **Why:** a TV screen is glossy. It mirrors most of the laser away and scatters only a little back to the camera. That faint dot shows on a dark picture and is lost on a lit one. Darkening the camera does not change the dot's contrast, and only turning the TV's backlight well down would, which players cannot be asked to do. The first session's bright hits on gray were all at one spot, where the mirrored glint reached the camera.

- **Next test: zoom and 1080p.** Find corners now zooms so the picture fills the camera's view, and the detector can run at 1920 px. With the TV at the right of the view nothing can zoom; aimed at the middle, this TV allows about 1.3x, and 1080p another 1.5x.
- **Zero screen phantoms:** the user could not zero for phantom strikes. Zeroing now takes laser strikes at most one every 300 ms, and none in the first 0.6 s; taps on the phone no longer count while the laser is on. A filter on distance from the target was tried and dropped: hits landed about 0.3 picture heights below the target with the phone on a tripod and fresh corners, and the filter hid them. So strikes count wherever they land, a zero up to 0.6 picture heights is accepted (called large above 0.25), and the zero screen warns when the phone was bumped since the corners were found.
- **How other laser trainers manage:** most laser-dot apps use a matte target (paper, a wall or a projector screen) instead of a TV, which scatters the dot toward the camera; one says outright that a TV does not work. Systems that use a TV add a filter film over the screen, or use an infrared laser with an infrared filter on the camera; others track the gun's aim without a laser at all.

- **Darker camera, as ShootOFF does:** Find corners now darkens until white reads about 80 of 255 instead of 205. Suite B had shown mid gray finding hits only at 2 ms exposure (2 of 3, against 0 of 3 at automatic, 8 and 4 ms), with the dark game scene still 3 of 3 there. Other ShootOFF ideas to try after this one: a per-pixel threshold that shrinks as the background gets brighter, a threshold that rises when many pixels change at once, and a whiteness signal for dots that clip every channel. A projector is also available to test.

- **ShootOFF's detector ideas, replayed on the 7 recorded suites (210 targets, threshold 18):**

  | Setting | Found | Extra strikes |
  |---|---|---|
  | Red rise (current) | 99 | 458 |
  | White rise (smallest channel, ShootOFF's brightness) | 150 | 1362 |
  | White rise + motion threshold | 150 | 1060 |
  | White rise + motion, edge specks and strikes under 80 ms apart dropped | 148 | 627 (red rise filtered the same way: 99, 344) |
  | Red rise + headroom threshold (128) | 125 | 715 |

  White rise finds what red rise loses on light screens (white 15 of 15 against 5, light gray 9 against 0, mid gray 20 of 45 against 8): a dot that washes out to white lifts every channel, which red minus green cancels. But it also fires on dark rings and edges as the camera pumps contrast, and requiring the spot to look red throws the gain away (68 found), since the rescued dots are white. Peak brightness does not separate real hits from extras on either signal. The motion threshold cuts extras with no lost hits; the headroom threshold adds more noise than hits and was dropped. The detector keeps all three as options, off by default; the laser test page offers White rise and the motion threshold for live tests. These clips were all recorded before the darker camera (41fbc54).

## First projector session (2026-12-29)

Android 10 phone, Chrome 159, rear camera 1280x720 at 30 fps, detector at 1280 px, red signal, threshold 18 (the default: the automatic threshold did not run), camera exposure automatic (the darkening step stuck on the white screen; fixed later the same day). A projector on a matte screen in a dark room. The page was build **5468db2** (26 Dec): a cached copy, since pages other than the game had no way to take a new version (fixed: an update banner). The picture size was left at the TV's (1218 x 685 mm), so the mm figures below are only relative. The picture filled the top left of the camera view (x 0.20 to 0.66, y 0 to 0.44) with its top edge at the frame's edge.

- **Suites, replayed** (30 targets each, 30 shots fired):

  | Setting | Suite A found / extra | Suite B found / extra |
  |---|---|---|
  | Red rise 18 (the session's) | 22 / 58 | 24 / 125 |
  | Red rise 90 | 22 / 21 | 26 / 39 |
  | Red rise 90 + motion | 20 / 17 | 24 / 12 |
  | White rise 18 | 30 / 159 | 25 / 243 |
  | White rise 40 + motion | 26 / 56 | 29 / 80 |

  Live, the page scored 2 and 10 of 30; on replay the same detector finds 22 and 24 (the old build's live scoring, not looked into since the page has changed). Against the TV (12 to 17 of 30 with the light on, light screens all but lost), the matte screen finds hits on light screens: with white rise 40, white 3 of 3, light gray 3 of 3, mid gray 2 of 3. Red rise still loses white (0 of 3) and light gray (1 of 3). White rise's price is extra strikes, mostly on light screens and the moving game scene.
- **E6, false strikes** (game scene, 300 s, no shots, threshold 18): 528, about 1.8 a second. Dim (rise median 37, at most 116), small (area median 4), mostly one frame, and mostly along the bottom edge of the picture. The automatic threshold (1.3 times the loudest flicker, at most 120) and a darkened camera should remove most of them; to measure again on the current build.
- **Next session:** update the page first (the version under the title should be the newest), aim the phone so the whole picture is inside the view with a margin (the middle of the view, so Find corners can zoom), enter the projector's picture size in mm, check that Find corners darkens the camera and sets the threshold, then repeat suites A and B and E6, and Measure delay on the game page.

## Second projector session (2026-12-29, later)

The same setup on the current build (ca64af8), the picture now inside the camera view (x 0.27 to 0.72, y 0.07 to 0.50). Find corners worked and darkened the camera to 0.1 ms exposure at ISO 100: the projector is bright. Threshold still 18 (the laser test page has no automatic threshold; the game's setup has).

- **At 0.1 ms the projector bands.** Camera frames show the picture as broad coloured stripes that change every frame: it is a DLP projector, painting red, green and blue in turn. Suite B's fixed exposures show the same: a faint band at 8 ms, broad bands at 4, 2 and 1 ms.
- **Suites, replayed:** suite A (all at 0.1 ms) found at best 14 of 30 with red rise (threshold 40: 3 extra) and 21 with white rise 18 (214 extra), against 22 and 30 in the first session at automatic exposure. Suite B at red rise 40: 28 of 30, 82 extra; per screen, mid gray found 3 of 3 with no extras at automatic and at 8 ms, and the game scene lost hits at 1 ms. The game scene's extras are its own red and orange sprites, which the game itself filters (spec 8, step 6) and this test page does not.
- **Change:** darkening lowers the ISO first (this camera goes down to ISO 16) and shortens the exposure only to 8.3 ms.
- **Next session:** Find corners again (the kept 0.1 ms exposure is replaced), then suites A and B and E6, and Measure delay on the game page.

## Third projector session (2026-12-29, later)

Build bc2df03: Find corners set ISO 16 at 8.3 ms. The camera frames are clean (no colour bands; a faint stripe on mid gray), and a laser spot shows on a white bullseye. Threshold still 18 and largest spot 60 px.

- **Suite A, replayed:** red rise threshold 90 found **28 of 30 with no extra strikes**, white and light gray included (2 of 3 on white and on the moving game scene). Lower thresholds found fewer (17 at 18, 21 at 40) because the laser's glow made the spot larger than 60 px and it was thrown away: with a largest spot of 200 px, threshold 18 and 40 both find 30 of 30 (34 and 21 extra). At threshold 90 the limit makes no difference.
- **Suite B, replayed** (its fixed exposures replace the darkening): red rise 40 found 27 of 30, 88 extra (76 with 200 px); 90 found 21, 5 extra (4).
- **E6** (300 s, threshold 18): 1557 false strikes, peak median 26, 89 over 90, at most 122, mostly along the bottom edge. It ran at **25 ms**, not 8.3: the camera was started again before it, and restoring the kept exposure took ISO 16 but kept the camera's own exposure time. To measure again.
- **Changes:** the largest spot is 200 px (the game moves a kept 60 to it), and restoring a kept exposure reads it back and sets it again, the exposure time on its own as well.

## Fourth projector session (2026-12-29, later)

Build 62cd9d9: ISO 16 at 8.3 ms throughout (the restored exposure held), largest spot 200 px, threshold 18.

- **Suites, live:** suite A **30 of 30** (62 extra), suite B 25 of 30 (141 extra).
- **Replayed** at red rise thresholds 18 / 40 / 70 / 90 / 110: suite A 29 / 27 / 25 / 22 / 18 found, with 34 / 22 / 19 / 1 / 0 extra; suite B 23 / 25 / 17 / 12 / 7, with 136 / 77 / 39 / 7 / 0 extra. The hits were dimmer than in the third session (where 90 found 28 of 30): their rise ran from about 40 to 230.
- **E6, false strikes, 300 s each:** on the moving game scene 2095 (rise at most 68, none over 90; larger than before, area median 23, since spots up to 200 px now count, in rows across the scene); on the target-dots screen 426 (rise at most 32, area about 3, at the dots).
- **Reading:** on this page no threshold separates all hits from the game scene's false strikes (hits from about 40, false strikes up to 68). The game itself ignores strikes on its own red and orange sprites (spec 8, step 6), which is where this page's game-scene strikes come from, and sets its threshold from the flicker it measures. The next test is the game: Laser setup, a level, and Measure delay.

## Fifth projector session (2026-12-29, late)

Build 3266909, then b52fa2c. ISO 16 at 8.3 ms, threshold 18, largest spot 200 px.

- **On 3266909, suite C** (the game's zero target, one careful shot per screen at the centre dot) logged every shot in a tight group at (0.51, 0.87) of the picture, while the camera video shows the laser on the centre dot. The phone sends 1280 x 960 frames whose visible 1280 x 720 starts 120 rows down; the detector's `copyTo` read counted from the top of the full frame, so every spot was found 120 rows low. Find corners draws the frame and kept to the visible area, so the corners were right. This explains the low live scores all through the projector sessions (2 to 10 of 30 live against 22 to 28 on replay). Fixed: the detector reads the visible area (the game shares it).
- **On b52fa2c, live:** suite C **5 of 5**, suite A **29 of 30**, suite B **27 of 30**.
- **Suite C, where shots land:** the 15 bright strikes (rise over 100) averaged 0.2% of the picture width right and 0.3% of its height high of the centre, spread 0.2% and 0.5%, at most 1.2% of the picture height away: all inside the centre dot (radius 2%). The mapping is right, and the gun hits where it is aimed. Its 29 faint strikes (rise at most 60) sit by the shots; the game's automatic threshold and its ignoring of strikes just after a zero shot are there for these.
- **Picture size:** a letter sheet taped low in the middle could not be found in the frames: white paper on a white matte screen looks the same as the screen. Next: dark edges on the sheet, a dark object of known size, or the screen's size.

## Decision

- [ ] Single-shot detection, repeatability and false positives pass at 30 fps: move to M1.
- [x] They pass only with conditions, which become requirements: **where the player shoots must be dark.** The game's levels are dark already; the setup screens and menus use dark fills with light outlines and text only (zero target, primary buttons), with no large bright areas or white flashes (spec section 8, step 6). A dark room helps and the setup can suggest it, but no TV settings are required.
- [ ] Neither works: evaluate a lower-noise resolution, the microphone click as a confirming signal, or a native companion app.

## Numbers to feed back into the spec

| Spec item | Value from M0 |
| --- | --- |
| DryFireMag pulse length | About 45 ms (42 to 50): 5 frames, sometimes part of a sixth, at 120 fps (quarter-speed phone video, 7 shots, 2026-12-28). Clean on and off, no fade. |
| Debounce default (now 80 ms) | |
| Exposure limits for the setup wizard | |
| Detector settings (threshold, areas, detector width) | |
| Frame rate and resolution to request | |
| Recorded test clips | |
