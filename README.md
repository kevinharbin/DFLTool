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
- `packages/schema` (`@dfl/schema`): the level pack format (spec 6.8 to 6.11). Schemas for every pack file, the pack validator, rule defaults, the JSON Schema files for editors (`packages/schema/json`) and the `check-pack` command.
- `packs/basic-training`: Basic Training, one level that teaches the game, first on the game select screen (see below).
- `packs/hangar-demo`: the sample pack from spec 6.12, with placeholder art and sounds. Its campaign runs Hangar (4 scenes: two hangar bays and two docks), Canyon Run (6 wrecks up a canyon, each fought in three waves, with two side loops), Hangar Turns (8 stops, turning in place and crossing the hangar floor) and City Blocks (8 scenes: six blocks and two corners). Every view in its world levels stands 2 m up, looking up 6° (world `eye: 2`, station `pitch: 6`).
- `packs/range-day`: practical-shooting stage pieces on an outdoor bay (see below).
- `packs/marsh-flight`: an arcade bird shoot over painted marshes (see below).
- `packs/relay-station`: two world levels in a relay station, Relay Station and Outflow, with a status-bar HUD (see below).
- `packages/engine` (`@dfl/engine`): the game core. It plays a level from a loaded pack for one player: timed events, camera, actors on paths with hit zones, telegraphed and projectile attacks, health, the magazine and reload spot, pickups, holds, checkpoints, scoring with combos and end-of-level bonuses, and campaign links. It does no drawing, so it is tested in Node.
- `packages/app` (`@dfl/app`): the pages deployed to GitHub Pages.
  - `index.html` is the hub: **Play** opens the game as it is meant to be played, and tiles open the tools and test pages below.
  - `laser-test.html` is the M0 detection test page: camera and exposure controls, screen mapping, the detector in a Web Worker, test runs for the M0 experiments with target, mid-gray and game-like screens, live stats, strike log, JSON export and clip recording.
  - `play.html` is the game: it loads a hosted pack (or your own, below), checks it, and plays its campaign in Canvas 2D. Its menus are made to be shot with the laser, which is less precise than a mouse: full-screen menus of big buttons and no drop-downs (a tile per pack with its picture, then the pack's campaign, the level to start from (a button per level of the campaign, its first lit; the campaign carries on from the one picked), difficulty and options, and START), and big buttons on the pause, down and level-complete cards. The level-complete card has **Choose level**, which goes back to the start card with that campaign and level lit, to pick another. While no level is being played, a laser strike presses the button it lands on and shows a ring there; strikes in the first 0.8 s after a card or menu appears are ignored, so shots carried over from the game do not press anything. Sound starts at the first real click or tap (laser setup needs one anyway). `play.html?dev` (the Play test tile, and play-tests from the editor) adds the test tools: a hit zones option and H key, and the pack check's messages. Laser setup on its start screen turns on the camera (a phone's rear camera unless another is picked), finds the picture's corners by flashing the screen black and gray (or drag them on the camera preview), and zeroes each gun: 5 shots at a bullseye, and the mean offset is taken off every later strike. **Measure delay** times how long a change on the screen takes to reach the game through the camera, the whole loop a shot goes through: the browser putting the frame on screen, the TV's own lag, the camera and the detector. The screen flashes black and white 8 times (about ten seconds; hold fire), and for each switch it takes the time from the animation frame that drew it to the first camera frame whose brightness over the picture crossed halfway (`measureDelay` in `@dfl/detector`). The median, fastest and slowest are kept in the browser and shown in setup and, with the laser on, in the F overlay with the camera's frame rate and detector time. It is how far behind the game a shot lands: a moving target the player aimed at was where it was drawn that long before. Nothing uses it yet; it is there to tell whether shots need to be judged against where targets were (lag compensation). **Zero check** (on the first menu while the laser is on, and in Laser setup) shows the zero target again to check the zero without redoing it: shots, corrected by the gun's zero, stay on the target as cyan rings, with a white cross at the group's centre and, from 3 shots, the shot count, the group's spread and how far its centre is from the target (in shares of the picture height). The verdict is **On zero** when the centre is on the red dot (within 2% of the picture height), **Off zero** (re-zero) otherwise, or too scattered to tell when the spread is over the zero's limit (`checkZero` in `@dfl/detector`). Its buttons, Clear shots, Re-zero and Back, sit along the bottom and are shot like menu buttons; a strike anywhere else is a shot at the target. Guns, corners and settings are kept in the browser. Play full screen so the picture matches the corners. **Load pack:** the last tile on the first menu opens a pack of your own from this computer, a zip of it (**Zip file…**, or drop the zip on the menu) or its folder (**Folder…**), and goes on to its menu like a hosted pack. Nothing is uploaded: the pack is read in the browser (`unzip` and `readFolder` in `packio.ts`; stored or deflated zip entries, as the editor's download and the usual zip tools write; hidden files and `__MACOSX` left out), and a zip with the pack folder inside it works too. A pack that does not load shows the pack check's messages. The editor's Open dialog has **Open zip…** as well (read-only, like the fallback folder picker, so saving downloads). **Stats:** each level finished is kept in the browser (not play-tests from the editor; the latest 1,000). The level-complete card shows your best on that level and difficulty before this run, or **New best!** when this run beats it (for a match stage, its hit factor or final time). **Stats** on the first menu shows totals over all levels (levels finished, shots and hits, accuracy, kills, average time to kill, levels without damage), the latest five runs, and a line per level and difficulty (plays, accuracy overall and over its latest five, best), cut to what fits since a laser cannot scroll. **Clear stats** asks first, with Cancel as the big button. The page keeps the screen on while it is open (a screen wake lock, taken again whenever the page shows), since laser play goes minutes without a touch; a browser without wake lock, or one that refuses it, plays as before. Where the game's own red content changed lately, a strike must rise 4 times the detector threshold to count (spec 8, step 6). Mouse clicks and taps also shoot. R reloads, P pauses, H shows hit zones. **Frame rate:** F (or `play.html?fps`) shows a counter in the top left, over the last second: frames per second, the mean and worst frame time; the ms per frame spent on the game update, the 3D set (a world level; drawn again only while the camera moves) and the picture on top (sprites, HUD); how often the 3D set was drawn, with its draw calls and triangles; and how many sprites were drawn, and how many of them were cut by props in front. The first line turns amber under 50 fps. Reloads and grenades have mechanical sounds made in code (`play/foley.ts`): the magazine coming out and seating in time with the reload, the slide racking when ready, a grenade's pin pulled when it is armed, and its spoon flying off when thrown. A pack's own `arm_sfx` still plays as well. **Sound levels:** every sound plays at about the same loudness, whichever pack it comes from: -20 LUFS momentary max (EBU R128, a 400 ms window), explosions 3 dB louder at -17. Pack sound files are levelled to that with `packages/art/loudness.py` (see its README), so a sound's `volume` in `assets/audio.json` and a sound event's `volume` only turn it down from there. The built-in sounds are set to the same level (`SYNTH_LEVEL_DB` in `play/foley.ts`), and everything goes out through a soft clipper, so sounds that land together round off instead of clipping.
  - `editor.html` is the level editor. Open a hosted pack, or a pack folder on your computer (Chrome and Edge save back to the folder; other browsers download the level or a zip of the pack). The picture shows the scene at the playhead, with the camera, background layers and actors drawn as the game draws them; later events are faint. Drag actors, pickups and choice targets to move them, drag path points, and use the mouse wheel to change depth. The palette places an actor or pickup at the playhead. The timeline has lanes for camera keys, actors, items, flow and text; drag a marker to change its time (0.1 s steps, Shift for 0.01 s) and double-click the camera lane to add a key. The inspector edits every field of the selected event, camera key, scene (background layers, duration) or level. The pack is checked as you type, and clicking a problem selects the event at fault. **Check scene** (above the pack check) looks at the open scene of a world level from its station, as the player sees it, for enemies and pickups that cannot be shot: one hidden behind props or off the picture the whole time it is there, or that appears or stops inside a prop, the canyon rock, a wall or a building (errors); and one hidden behind props or off the picture where it stops, standing (crouched behind cover is fine, it stands up to shoot), or that walks through a prop or wall on its path (warnings). An enemy whose path cycles or bounces comes round again, so stopping hidden or off the picture is fine when some part of its path can be shot. Clicking a result selects that event and moves the playhead to it; the results stay up to date as the scene is edited, and go when another scene is opened. Undo and redo (Ctrl+Z, Ctrl+Shift+Z), Ctrl+D duplicates, Delete removes, Space plays the scene. In a world level, the scene's station section has **▶ Play** on each way in (under Arriving) and each way out (under Leaving, one per scene it leads to: the next, a goto or a choice's targets): the picture shows the camera travelling that way from one station to the other as the game does (from the last camera key of the scene it leaves, through the way's via points at its speed, turning as it goes), and on the map the camera's view cone moves along the way. T plays the first way in, Shift+T the first way out; Esc, the button again, or Play stops it. A message's colour and outline are picked from preset swatches that leave out the strong reds and greens the laser detector looks for; **Custom…** opens the full colour picker, and a strong red or green picked there is kept, with a warning under it and in the pack check. **Play-test from this scene** opens the play page in its own browser window, on the edited pack, starting the level at that scene; a later play-test uses the same window. In a world level, **Map** (or M) swaps the picture for a top-down map in meters, north up: the set as it is built (canyon rock with the foot of each wall outlined and the boulders, the street's buildings, the hangar's walls and its crate and container stacks; redrawn when a drag ends), the roads the camera travels (every way, forks and rejoins included), each scene's station with its view cone (the current scene's in amber, with its ways in and their via points, and its ways out dashed; a way through a prop in red), where the camera looks at the playhead, the actors and pickups of the current scene (an actor that explodes, such as a barrel, with its blast zone dashed in orange: the circle of ground its blast reaches, `radius_m` round it), and each prop's footprint as the game's cover. A prop selected on the map is lit in the inspector's Props table (amber edge) and its row scrolled into view; clicking into a prop's row selects that prop on the map. Drag a station, a via point or a prop to move it (0.5 m steps, Shift for 0.1 m), and drag the dot ahead of the current station or a selected prop to turn it (5° steps, Shift for 1°). **Edit walls** copies the walls the set builds into the level's own `world.walls`, so they can be moved by hand: each wall is a line along its foot with ticks on its solid side. Drag a wall's point to move it or the wall's line to move the whole wall, double-click a wall to add a point there and a point to remove it, **+ wall** draws a new one point by point (Esc or Enter stops), and with a wall selected **Flip side**, **Close loop** and **Delete wall** change it. A red dot marks a way crossing a wall. **Auto walls** drops them, and the set is built along the ways again. Double-click a way between two stations to add a via point to that way (a way from a scene other than the one before in the list stores it in the station's `arrive_from`), and double-click a via point to remove it. The `+ prop` buttons place a prop where you click (Shift to place more), Delete removes the selected one, the wheel zooms and dragging empty ground pans; clicking a station opens its scene and clicking an actor selects it. Dragging an actor or pickup of the current scene moves it over the ground (0.5 m steps, Shift for 0.1 m): its position and depth change to match, its path moves with it, and a flyer keeps its height; it stops where it would go behind the station or out of the scene's depth range. An actor's path shows as a dashed line in its colour (the selected actor's bright), a dot at each point and a square where it stops. Points are placed as the game places them: a point without its own depth is at the depth of the point before it (the first at the spawn's), and an actor whose path starts at once is marked where its path starts. A path changed on the map gets every point's depth written out, so a change to one point cannot move the points after it. Drag a point to move it over the ground (its height kept; the first point is where the actor starts, so dragging the actor moves the whole path), double-click a leg of the path to add a point there (its time halfway between its neighbours'), and double-click a point to remove it (not the first). In the base kit, the map draws the `floors` filled under everything else (catwalks dashed): pick a type and **+ floor** draws a new area corner by corner (Esc or Enter stops; one with fewer than three corners is dropped), a click selects an area, dragging a selected one moves it, its corners drag, double-click adds a corner on an edge or removes one, and the type list and **Delete floor** change the selected area. The world settings pick the textures from the pack's images. All of it goes through undo.
  - `renderer.html` is the M2 renderer comparison: the same scene (camera path, parallax layers, depth-sorted sprites behind cover, particles) in Canvas 2D and PixiJS, with frame timing and JSON export.
- `packages/art` (`@dfl/art`): renders the demo pack's enemy sprite sheets from original low-poly 3D models (three.js, run in headless Chromium). `pnpm --filter @dfl/art render` rebuilds them; see its README.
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
3. Under Test suites, press **Record suite A** (screen content) or **Record suite B** (camera exposure; needs manual exposure), or **Record suite C** (the game's zero target: five screens of 6 seconds, one careful shot at the centre dot on each, with a cyan mark where each shot landed). After a countdown that lets the browser's messages clear, ten full-screen screens with three targets each run for 2 seconds each. Hit each target once. The clip downloads at the end.
4. Press **Export JSON**. The export holds the suite timing and target positions that replay needs to score the clip.
5. For single experiments, use Test run instead: pick E2 to E10, start the run and fire, then enter the shots fired.
6. Fill in `docs/m0-results.md`.

The detector reads only the part of the camera image inside the corners, at 1280 px wide by default. In headless Chromium at 1280x720 it takes about 4 ms a frame (1.4 ms to read the pixels, 2.9 ms to detect), down from about 12 ms. The page shows the read and detect times separately.

The detector's default signal is **red rise**: a pixel counts when its red channel rises by the threshold more than its green channel does. On the first Pixel clip, a Blackbeard spot on a gray screen raised red by about 40 but brightness by only about 25, so the brightness detector missed every hit.

## Logging a play session

To look at false strikes in the game itself: in the game, open **Laser setup**, then **Laser log**. Tick **Record the camera** to keep the camera video too (up to 10 minutes, about 7.5 MB a minute, in clips of 2½ minutes so each stays near 20 MB). Play as usual. Then press **Save log**, there or on the pause card (**Save laser log**). It downloads `laser-play-log-….json` (every strike: where it landed on the camera and the picture, peak, area, pulse length, and what the game did with it: a shot and its result, a menu press, a zero shot, or set aside by the mask) and one `laser-play-….webm` (or .mp4) per clip. Finding corners restarts the camera and also starts a new clip. Each strike carries its time in its clip. Nothing is kept after the page closes.

**Follow-up drill:** Range Day has a stage of quick follow-up shots for checking that every real shot counts: double taps on three paper targets, five on one target, a plate rack, five on one again, and a close pair. Each scene starts on the stage's beep. Record it with the camera on and save the log: the end sheet shows your first shot and splits, and the log says what happened to every strike, including any set aside as an echo, by the mask or as too faint.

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

## Make and share your own levels

Anyone can make levels for the game and share them. Levels come in a **pack**: a folder with a manifest, one or more campaigns, the levels, and any art or sound of your own. The game's shared library (`packs/core`: enemies, targets, birds, barrels, pickups, weapons, backgrounds, wall and floor textures, songs) can be used by any pack without copying it.

### 1. Start a pack

The quickest start is a copy of a pack that is close to what you want: open it in the editor (`editor.html`, **Open pack…**), press **Download pack (.zip)**, unzip it, and give it a new `id` and `name` in `manifest.json`.

Or make one from nothing. Three files are enough:

`my-pack/manifest.json`:

```json
{
  "schema": 1,
  "id": "my-pack",
  "name": "My Pack",
  "version": "0.1.0",
  "author": "Your name",
  "description": "What the pack is, in a sentence or two.",
  "engine_min": "0.1.0",
  "modes": ["one"],
  "strings": ["main"],
  "assets": []
}
```

`my-pack/strings/main.json` (the campaign: which levels play, in what order):

```json
{
  "schema": 1,
  "id": "main",
  "name": "My Pack",
  "start": "first",
  "nodes": [
    { "id": "first", "level": "level-1", "end": true }
  ]
}
```

`my-pack/levels/level-1.json` (one scene in the core hangar picture, one enemy):

```json
{
  "schema": 1,
  "id": "level-1",
  "name": "Level 1",
  "scenes": [
    {
      "id": "start",
      "background": [{ "image": "assets/images/hangar-far.png" }],
      "camera": [{ "t": 0, "x": 0.5, "y": 0.5 }],
      "events": [
        { "t": 0.5, "type": "spawn", "actor": "grunt", "at": [0.5, 0.7] },
        { "t": 1, "type": "hold", "until": "clear", "max_hold": 30 }
      ]
    }
  ]
}
```

Ids are lowercase letters, digits, hyphens and underscores. A pack's `id` should be its own, not one of the packs already on the site.

### 2. Build levels in the editor

Open `editor.html` and **Open pack… → Open folder…**, and pick the pack folder. In Chrome and Edge, **Save to folder** (Ctrl+S) writes your changes back into it; other browsers download the level or a zip instead.

- **New level** adds a level; **Add** under Scenes adds a scene. Every scene has a background picture (or, in a 3D world level, a station where the camera stands) and a timeline of events.
- Pick an enemy, target or pickup in the **palette** and click the picture to place it at the playhead. Drag things to move them, use the mouse wheel to change how far away they are, and drag markers along the **timeline** to change when they happen. The **inspector** on the right edits everything about what is selected.
- A **hold until clear** keeps the camera in a scene until its enemies are down; **end scene** moves on, or jumps to another scene.
- For a **3D world level**, open the **World** section under Level and pick a set: canyon, hangar, street or base. Every scene then gets a station. **Map** (M) shows the level from above, where you drag stations, walls and props, and **▶ Play** under a station shows the camera travelling there. **Check scene** finds enemies that cannot be shot from the station. Tick **placed in the world** on a barrel or an enemy to have it standing there before the camera arrives.
- **Play-test from this scene** opens the game in its own window, on your pack at that scene, with hit zones and other test tools.
- The **pack check** panel lists problems as you work. Click one to go to it. Errors stop the pack from loading; warnings do not.

The rest of this README and `docs/spec.md` describe every field, for anything the editor does not cover.

### 3. Add levels to the campaign

The editor does not edit campaigns yet: a new level plays only once a campaign names it. Add a node for it in `strings/main.json` and link to it from the one before. For example, for two levels in a row:

```json
"nodes": [
  { "id": "first", "level": "level-1", "next": [{ "to": "second" }] },
  { "id": "second", "level": "level-2", "end": true }
]
```

A link can also have a condition, such as a score or a choice made in a level, to branch (spec 6.11.8). A pack can have several campaigns: list each in the manifest's `strings`.

### 4. Your own pictures and sounds (optional)

In the editor, **Add file…** does this for you: pick pictures (PNG, WebP or JPEG), sounds (OGG, MP3 or WAV) or 3D models (GLB), check where each goes and a sound's id, and give their author, licence and where they are from. Each is put in its folder (`assets/images/`, `assets/audio/` or `assets/models/`) and listed in the manifest with that credit, and a sound gets its id in `assets/audio.json`. A picture with much strong red or green is flagged. They are then offered in the editor at once: pictures as backgrounds and textures, sounds wherever a sound is named.

By hand: put them in the pack's `assets/` folder. Add each file to the manifest's `assets` with its licence, for example:

```json
{ "file": "assets/images/my-background.png", "license": "CC0-1.0", "author": "Your name", "origin": "human" }
```

- **Pictures** (PNG) go in `assets/images/`, and a level names them by path, as `"image": "assets/images/my-background.png"`.
- **Sounds** (OGG) go in `assets/audio/`, each with an id in `assets/audio.json` that actors, weapons and sound events use. The core sounds stay available beside them:

  ```json
  {
    "schema": 1,
    "id": "audio",
    "sfx": {
      "my-boom": { "file": "assets/audio/my-boom.ogg" }
    }
  }
  ```

- **Your own pickups:** the same dialog (**Actors and pickups…**; pick *a new pickup*, or a pickup, at its top, or press **Edit…** beside a pickup event's pickup) makes or edits one: its type, what it gives (health, armor, grenades or points) or its weapon, its size, lifetime, points and collect sound, and its sprite: an animation of a sheet the pack has, or a new sheet from a picture of frames or rendered from a 3D model's clip (the model then draws it in world levels). It is saved in the pack's own `pickups.json`; a core pickup becomes the pack's own copy there, and what the dialog does not show (an effect) is kept.
- **Your own enemies, targets, friendlies and objects:** in the editor, **Actors and pickups…** makes one, or edits one the pack has (pick it at the top of the dialog, or press **Edit…** beside a spawn's actor). Editing changes only what the dialog shows and keeps the rest of the actor's file (sounds, drops, explosions, zones per pose); a core library actor becomes the pack's own copy, replacing it in that pack only, and only files that changed are written. Its sprite sheet is made from a 3D model, rendered in the editor from the model's clips with the built-in sheets' camera and lights so the sprite and model match, or from a picture of frames (cells across and down, and each animation's frames such as `0-3, 8`). Draw the hit zones on the frame, set health, points, movement, size and attack, and press **Create**: it writes `assets/sheets/<id>-sheet.json` (and the rendered `assets/sheets/<id>.png`, with the model's credit) and `actors/<id>.json`, and offers it in the palette. Each sheet animation is named, with its frames, speed and loop, and each role (idle, attack, die, move_left, and so on) picks the one it plays. Finer settings (sounds, drops, explosions, zones per pose) are in the actor's file.
- **3D models** of your own enemies, drawn in world levels in place of their sprites: see [docs/enemy-models.md](docs/enemy-models.md).
- A file at the same path as a core file, or an actor, pickup or sound with the same id, replaces the core one for this pack only.

Use only art and sound you made or have the right to share, and name its source and licence. Keep strong reds and greens off the screen: the laser detector reads red as a shot, and the pack check warns about strong red or green in message and status-bar colours. Keep the picture dark enough that players need not turn their screen down. Keep the pack under about 50 MB, counting the core items it uses. `packages/art/loudness.py` levels sounds to the game's loudness.

### 5. Check and play it

- In the editor, the pack check should show no errors.
- From a copy of this repository, `pnpm check-pack packs/my-pack` checks it the same way. Put the pack folder under `packs/`, beside `packs/core`, so the core items it uses are found.
- To play it, open the game (`play.html`), shoot or click **Load pack**, and pick its folder (**Folder…**) or a zip of it (**Zip file…**, or drop the zip on the menu). Nothing is uploaded. The game keeps it on that device, so it is in the pack list from then on, also offline.

### 6. Share it

In the editor, **Download for sharing (.zip)** writes the pack with the core items it uses, so it works on its own in any copy of the game, now and after the core library changes. Send that zip to anyone: they load it with **Load pack**.

## Level packs
A pack is a folder of JSON files and assets, laid out as in spec 6.10. `pnpm check-pack` validates one and lists errors and warnings by file, with a JSON pointer to each problem:

```bash
pnpm check-pack packs/hangar-demo
```

Errors block loading, and the command exits 1 when there are any. Warnings do not block loading: unknown fields, unused levels, holds without a maximum time, and similar. Besides each file's schema, the validator checks that:
- every id a file refers to exists, with a "did you mean" hint;
- every animation exists in its sprite sheet, and every frame fits the image;
- every image and sound has a license entry in the manifest;
- event and path times are in order, and holds can end;
- every scene and campaign node can be reached, and every campaign can finish;
- the limits in spec 6.11.9 hold.

Hosted packs are copied into the site with a `packs/index.json` listing their files; `pnpm dev` serves them the same way. The same `validatePack` function takes a map of file paths to bytes, so the app can run it on a folder or zip the player loads.

In VS Code, `.vscode/settings.json` links pack files under `packs/` to the JSON Schema files, which gives autocomplete and inline errors. Other packs can add `"$schema"` to each file instead. After changing `packages/schema/src/schemas.ts`, run `pnpm gen-schema`; a test fails if the JSON Schema files are out of date.

Actors may also name movement animations: `move`, and `move_left`, `move_right`, `move_toward` and `move_away`. While an actor moves along a path, the game shows the one for the way it is going (down the screen or nearer counts as toward the camera), else `move`, else `idle`. The editor shows them too.

Cover and enemy routes (additions to spec 6.11.7):
- A scene may list `barriers`: a sprite (sheet and animation) standing at `at` (its bottom edge), `depth` and `height`. They are drawn at their depth among the actors. A shot that lands on a blocking barrier stops there (`cover`) and does not reach an actor behind it. The demo pack's `barriers-sheet` has a concrete barrier, crates, sandbags and a steel barricade. A barrier's `openings` (`[center x, center y, width, height]`, shares of its box) are holes shots pass through, such as a port in a wall.

- A path point may have `dwell` (seconds to stop there; later points come that much later) and `crouch` (crouch while stopped, using the actor's `crouch` animation and `crouch_zones`). A crouched actor stands up just before its attack lands. An actor whose path has stops shoots only while stopped.
- An actor's `pose_zones` gives hit zones for one of its animations, by role (`move_left`, `move_right`, `attack` and so on), for poses where the body sits elsewhere in the frame: side on, the demo's grunt and rifleman carry their head toward the way they walk, so their `move_left` and `move_right` zones sit there. Its `zones` apply otherwise, and `crouch_zones` while crouched. The play page's hit zones (H) and the editor's show the zones for the pose on screen.
- A spawn or move may set `loop`: `cycle` walks back to the first point and goes round again, and `bounce` goes back along the path and forth again. Without it, the actor stays at the last point.

Scene flow (additions to spec 6.11.7):
- A scene may set `enter`, which says how the view arrives from the scene before, over `time` seconds (1.2 by default):
  - `move` glides the camera from where the last scene left it to this scene's first camera key, for another vantage point on the same background (with a different background it crossfades);
  - `dolly` rushes forward into the new scene;
  - `turn_left` and `turn_right` pan sideways;
  - `fade` goes through black;
  - `cut` is the default.

  Nothing in the new scene starts, and shots are ignored, until the view arrives.
- A `trigger` event puts a shootable item in the scene (sprite, position, depth, size, optional lifetime). Shooting it can set where the scene goes when it ends (`goto`), or go there at once (`now`), set a flag for campaign links, and give points.
- A scene may set a `timer`: after `time` seconds it moves on even if enemies are left, to `goto` if given, else the usual way. It runs through holds and choices, is scaled by the difficulty's timer setting, and shows a countdown unless `show` is false.

One addition to spec 6.11: a choice event may have an `id`, which a string condition `{"choice": {"id": ..., "target": ...}}` names. The spec's condition refers to a choice id that no event defined.

### 3D world levels
A level may have a `world`. Then it is a 3D place the camera travels through, rather than a set of painted pictures. The hangar demo has three of these after its first level:
- **Canyon Run** goes down a canyon from one crashed ship to the next. Each wreck is fought in three waves, a hold until clear between them, so each takes at least three magazines of body shots (34 to 37 health of enemies). At the third wreck a choice of way signs (`signs-sheet`, drawn by `packages/art/signs.py`) goes ahead or right; right runs through a side canyon (Side canyon) and loops back to the first wreck. At the fourth, left runs through the Dry wash and loops back to the second. Not shooting a sign goes ahead after 8 s.
- **Hangar Turns** turns from bay to bay inside a hangar.
- **City Blocks** goes down a street and round a corner.

**The world block.** `world` names a low-poly set, `kit`: `canyon`, `hangar`, `street` or `base` (a tech base: plated floor, 4 m textured walls with a baseboard and lit strips, and a ceiling with light panels). The set is built along every way the camera can travel between stations (see **Branches** below); a level that only runs scene after scene has one way, through every station in order. It also takes:
- `seed`: changes the shapes of the rocks, buildings and so on.
- `clutter` (default on): the set's own scattered dressing, boulders in the canyon, crates and containers in the hangar, parked cars in the street. It is placed at random, clear of the route, and can stand in front of enemies on screen without stopping shots, so turn it off (the **clutter** box in the editor's world settings) for a level that places all its props itself.
- `floors` (base kit only): areas drawn over the plated floor, each a `type` and `pts`, a list of at least three `[x, z]` corners in order. `tech` is the plated floor again (to cover another area), `carpet` a carpet, `sludge` a pit sunk half a meter with glowing coolant in it, and `catwalk` a grating with two amber rails along every edge a meter or longer that no way crosses (so the camera walks on and off at its ends). Later areas draw over earlier ones. Actors still stand at floor height, so keep spawns off a pit.
- `textures` (base kit only): pack images for `wall`, `floor`, `carpet`, `sludge`, `catwalk` and `ceiling`, at 32 pixels a meter, repeated and drawn with sharp pixels. One left out is painted by the kit. The pack check warns about `floors` or `textures` in another kit, and needs each file in the pack.
- `speed`: travel speed in m/s (default 6).
- `turn_rate`: degrees per second (default 90).
- `eye`: camera height in meters (default 1.7).
- `fov`: vertical field of view in degrees (default 55).
- `props`: set pieces placed in meters. Each is a `wreck`, `rock`, `crate`, `container`, `car`, `barrel`, `lamp`, `tree`, `pillar`, `console`, `mainframe` or `elevator`, with `at` [x, z], `heading` and `scale`.
  - Drawing: the 3D set is a WebGL canvas on the page under the sprite canvas, drawn again only when the camera moves or the window is resized, and at most 1920 × 1080 pixels (a bigger window shows it scaled up; sprites and the HUD stay sharp). The laser's content mask reads a 160 × 90 copy of the picture about 30 times a second.
  - `world.walls` (optional) replaces the walls the kit builds along the ways with the level's own: lines of `[x, z]` points along the foot of each wall (`closed` joins the last point to the first), the solid side on the right going from point to point. Canyon rock rises to the right of each line, the hangar's and the base's hall walls stand on the lines facing left (floor and roof cover them), and the street's buildings stand to the right of each line. An empty list means no walls. The editor's map makes and edits them.
  - Props are cover, like barriers. A shot whose line of fire meets a prop before an actor, pickup or trigger hits the prop instead (the engine uses a few boxes per prop type, `PROP_COVER`). The part of a sprite behind a nearer prop is hidden in the game, cut along the same boxes, so what shows is exactly what a shot can reach, and an enemy can stand or crouch behind a crate, car or wreck and show only what is above or beside it. An enemy standing still with a prop in front of its feet, across its width, stays down out of sight behind it and pops up to shoot: it rises just before its attack lands and sinks back a moment after, and stays up once it has no more attacks to come or right after it is hit. If its actor has `rise` and `sink` animations, it plays `rise` as it stands up and `sink` as it goes back down, and `crouch` while it waits; the demo's grunt and rifleman have all three. While it is down, shots hit the prop. In the demo's `canyon-run`, a `rifleman` (a grunt whose attack repeats, in desert tan with a boonie hat and a long scoped rifle, against the grunt's woodland green, helmet and carbine) does this behind the crate in the first scene. The editor draws the hidden part faintly, so it can still be picked. Hit-radius probes are not stopped, the same as with barriers. Blasts are: see **Blasts** below.
  - What a scene leaves stays in the world while the camera travels on to the next station: bodies finish dying where they fell, birds keep flying off, and uncollected pickups stay where they were (shots are ignored while the camera moves, so a pickup can be shot from the next station if it is still in view and its lifetime has not run out). While shots are ignored, between scenes or before a match stage's beep, the rounds counter and the weapon bar turn grey and pickups are drawn grey and faint, so the player can see the gun is not live; the reload and grenade spots still work. An actor still alive when its scene ends fades out over a second and does nothing more. None of them can be shot or holds the new scene up, and each goes once it is behind the camera, off the picture or more than 60 m away (at most 12 are kept). A cut or a fade into the next scene, a flat level, or a checkpoint restart clears everything as before.
  - **Placed in the world.** A spawn with `placed: true` (anything but a projectile: a barrel, a spore pod, a sentry already standing in the next room) is there from the start of the level instead of appearing at its time: laid out from its own scene's station, it shows while the camera is still on its way, and can be shot or set off by a blast from afar, in which case it is gone when the camera gets there. Until its spawn time comes it stands at the start of its path and does nothing: an enemy holds its fire, stays down behind cover in front of it, and does not escape, and a hold until clear does not wait for it. At its spawn time it wakes and acts as one that has just appeared there: it walks its path, its attack delay and `escape` run from then. An enemy shot before it wakes scores as the fastest kill (its speed bonus in full) and is left out of the reaction-time stats. When its scene plays it is one of the scene's actors; when the camera moves on, an object or one still waiting stays where it is, and one that woke is left behind and fades like any other. One of another scene shows, and can be hit, only where the camera sees it past the set's walls and buildings (the play page hands them to the engine, `Game.setOccluders`) and past lift cars: from inside one, nothing outside shows until its doors are more than half open (`ELEVATOR_WAIT`, the same timing as the set's doors). Relay Station's atrium barrel shows by the pillar as the lift doors part. The pack check errs on a placed projectile (`spawn/placed-kind`) and warns about `placed` in a flat level (`spawn/placed-flat`).
  - **Blasts** (grenades, launcher rounds, barrels) work in meters. A grenade or round bursts where the shot lands: on the first actor, prop, barrier or wall in its way, else on the ground, else 60 m off. A barrel bursts at the middle of its first hit zone. The blast reaches every actor whose body is within its `radius_m` all round, nearer and farther as well as to the sides; without `radius_m`, its `radius` is converted at depth 0.5. Walls (the set's and the lift cars'), props (`PROP_COVER`: columns, crates, consoles) and the scene's blocking barriers stop it: an actor is spared when every line from the blast to its body (its nearest point, its middle and its top) is stopped, so an enemy crouched behind a low crate is still caught over the top, but one round a column or behind a wall is not. The ring on screen is drawn at the blast's real size where it bursts. A blast still on its fuse when a scene ends goes off on the camera's way, where it landed, and still reaches what the scene left behind there; one passed behind the camera is only heard. With a cut or a fade, or in a flat level, it goes off at once, in the scene it was thrown in.

World axes are x east and z north, in meters. A heading is degrees clockwise from north. Colours stay clear of strong red and green, because the laser detector looks for those.

**Stations.** Every scene has a `station`: where the camera stands (`at` [x, z]), which way it looks (`heading`, `pitch`), and optionally its own `eye` height. The scene's positions keep their usual meaning: x and y across and down the picture, and depth 0 near to 1 far. They are laid out in front of the station, so from the station a scene looks just as it would flat, with depth 0.5 at 10 m. The scene's camera keys move the camera from there, and nearer things shift more as it moves.

**Travel.** Between scenes, the camera travels from one station to the next, unless the scene's `enter` is `cut` or `fade`.
1. It turns toward the way.
2. It travels the smoothed route through the station's `via` points, at `speed` (the station's own or the world's). It speeds up and slows down at the ends, facing along the way through the bends.
3. It turns to the new heading.

Shots are ignored on the way, as in any scene change.

**Branches.** The ways between stations follow the scene links, not only the scene order: a scene leads to the next one in the list when it has no `end_scene`, and to every scene an `end_scene`, trigger, choice target or timer sends play to. So a choice or a trigger that sends play to another scene also sends the camera there, along its own way.
- Each way has its own via points. The way from the scene before in the list uses the station's `via` and `speed`. A way from any other scene uses the station's `arrive_from` entry for that scene's id, for example `"arrive_from": {"fork": {"via": [[-30, 50]], "speed": 8}}`. With neither, the camera goes straight there.
- The canyon walls, the street with its buildings, and the hangar floor are laid along every way. Where ways fork or rejoin, their corridors open into each other, so the camera never travels through a wall. Stations a way only passes through are joined smoothly. The set runs on past the start and the finish once; where several ways start or finish at one station, it runs on along that station's heading.
- A typical fork: scene `fork` with a choice whose targets go to `left` and `right`. `left` ends with `end_scene` goto `rejoin`. `right` comes just before `rejoin` in the list, so it can simply run on into it (or also end with a goto). `rejoin` takes `arrive_from.left` for the left-hand way, and its `via` for the right.
- The pack check warns when:
  - an `arrive_from` names a scene that never leads here (`world/arrive-from-unused`), or no scene at all (an error);
  - a station's `via` is for the scene before it, which never leads here (`world/via-unused`);
  - one branch has no `end_scene`, so it runs on into its sibling branch (`world/branch-runs-on`);
  - a way passes over another scene's station (`world/way-over-station`).
- The map in the editor draws the part of a way that runs through a prop in red.

**In the editor.** The picture shows the 3D set from the station:
- **World section** (under Level): pick the set and edit the props. Picking a set gives every scene a station.
- **Station section**: set the scene's place and heading, and under Arriving the via points and speed of each way into it (one per scene that leads here). **Place on map** opens the map and adds that way's via points where you click, in order toward the station (0.5 m steps, Shift for 0.1 m), until Esc or **Stop placing**. Each point then has its own x and z to correct by hand, and ✕ removes it.
- **On the ground**: stands a spawn's feet on the floor at its depth.
- **Moving a station keeps the scene's things in place.** Changing a station's `at`, heading, pitch or eye height, in the inspector or by dragging the station or its heading on the map, rewrites everything the scene places (spawns and their paths, moves, pickups, switches, choice targets, effects, barriers, the survival points of an arena on that scene) to the same world points seen from the new station (`editor/restation.ts`), so they stay where they are in the world and only the view from the station changes. A drag works from where things were when it started. Anything the new station cannot see (behind it, or nearer or farther than depth reaches) stays as it was in the picture, and the status line says how many.
- **Placed in the world**: any spawn but a projectile's in a world level has a **placed in the world** checkbox, on by default for an exploder put down from the palette. A placed spawn is not drawn faint before its time, and other scenes' placed enemies are drawn where their paths start. The picture also shows other scenes' placed things that are in view from the station past the walls and buildings, and the camera's travel (**▶ Play**, T, Shift+T) shows them on the way, as the game does.

Flat levels are unchanged.

### Basic Training (`packs/basic-training`)

A pack of its own, the first tile on the game select screen (packs are listed by folder name), with one level: a walk round a training hangar. The camera follows a loop of shooting bays and turns to face each one; every bay teaches one thing with a line or two of instructions at the top, and waits until it is cleared (90 s at most, so an idle player cannot stall it):

1. **Shooting:** practice plates, one at a time, then three: the white centre scores double.
2. **Reloading:** twelve plates for a magazine of 10, so RELOAD (bottom right, or R) has to be shot.
3. **Head hits:** training dummies (the grunt, harmless) take two body hits or one to the head; then one walking back and forth.
4. **Shoot first:** grunts that shoot back; their click is the warning.
5. **Cover:** grunts walk behind crates and crouch; shoot when they stand.
6. **Don't shoot:** plates among white DON'T SHOOT boards, which cost points and health.
7. **Pickups:** a health pack and the shotgun, then a tight group of plates for the shotgun.
8. **Grenades:** a grenade pickup (3), then dummies crouched behind a row of crates: arm a grenade and throw it over them.
9. **Barrels:** dummies, then grunts, round a barrel that comes a second after them (a blast does not reach one still appearing).
10. **Drones:** shoot the bolts down, then the drone.
11. **Final drill:** a bit of everything, on a 40 s timer.
12. **Choose:** the left sign goes round again, the right one finishes (after 20 s it finishes).

Packs stand alone, so it carries its own copies of the Hangar Demo's grunt, drone, bolt, barrel, pickups, way signs, effects and sounds. The plate and board are drawn by `packages/art/practice.py` (`practice-sheet`); the actors are `plate` (kind `target`: each hit scores by zone, centre double), `no-shoot` (kind `friendly`) and `dummy` (the grunt's sprite and zones, kind `target`, no attack). The level is made by `node packages/art/training-level.mjs`, which places everything in meters from each station and turns it into scene positions with the engine's camera; edit and run that rather than the JSON. A test plays it through as a player would: it reloads, takes the pickups, clears the grenade bay with grenades alone, the barrel bay with one shot at each barrel, and never hits a board.

A message where another still shows (the same `at`, or the same position without one) now takes its place, so instructions never print over each other when a bay is cleared quickly.

### Practical-shooting stages (`packs/range-day`)

Pieces for a USPSA, PCSL or IDPA style stage on an outdoor range, drawn generic (no league's marks):

- Actors of kind `object` are things in the scene that can be shot, such as the demo's explosive `barrel`. An object never attacks or escapes, a scene does not wait for it (a hold until clear or the scene's end), and destroying it scores its `points` but is not a kill. An actor with an `explode` block (any kind) blows up a moment after it dies (`delay`, default 0.15 s), from the middle of its first hit zone. It does `damage` to every actor in reach, like a grenade: in a world level within `radius_m` meters all round, not through walls, props or barriers (see **Blasts** under 3D world levels); in a flat level within `radius` (in the actor's own sprite heights) at about its depth (within 0.2), except behind a blocking barrier. An exploding actor caught in it goes off too, so barrels set each other off. What a blast kills scores its points × `score_mult`, labelled "blast". The demo's barrel (yellow with a black hazard band, not red: the detector looks for red) takes one hit and does 4 damage within 2.5 m (0.9 of its height in a flat level); grenades reach 3 m and the breacher's round 2 m. There are barrels beside the first grunts in `canyon-run` and `city-blocks`.
- Actors of kind `target`: shot for score, never shoot back, and count toward clearing the scene. Every hit scores `points` × the zone's `score_mult`, labelled with the zone's name.
  - `paper-classic`: cardboard target with A, B (head), C and D zones scoring 5, 3, 3 and 1; two hits neutralize it, and it turns edge-on.
  - `paper-defensive`: cardboard target with -0, -1 and -3 zones scoring 5, 3 and 1; two hits.
  - `popper` and `plate`: steel, one hit, falls back on its hinge.
- No-shoots (`no-shoot-classic`, white; `no-shoot-defensive`, white with open hands) are `friendly`: the pack's rules make one cost 10.
- Paper targets appear by turning to face the shooter, like a turner. A swinger is a paper target on a path with `loop: bounce`.
- Barrier sheets: `walls-sheet` (`wall`, `port-wall`, whose port is an opening) and `props-sheet` (`drums`, `low-wall`, `fault-line`, `start-box`). A fault line or start box is a barrier with `blocks: false`.
- Backgrounds: `range-bay.png` (sky, impact berm, side berms, gravel) and `range-bay-near.png` (timber berm faces for parallax).
- The rules score like a match (`rules.match`, below): no combo, no health or flawless bonuses, 15-round magazines.
- `stage-2` is defensive style, from cover, scored time plus: the -0/-1/-3 zones set `points_down`.
- `stage-1` shows them together: a start box with a port wall, a no-shoot over a target and steel, then a `move` to a second position behind drums with a swinger. Each position has a 20 second timer.

Match scoring (`match` in rules.json or a level's `rules`; addition to spec 6.11.6):
- "Shooter ready", then "Standby", then a start beep after a random delay (`start_delay`, 1 to 4 seconds). The targets stand there during standby, but shots are ignored and nothing moves until the beep. A stage clock runs from the beep, like a shot timer.
- The stage time is the time of the last shot. Each target needs as many hits as its health; any still needed at the end are misses, and so is steel left standing.
- `style: hit_factor` (USPSA, PCSL): (points − misses × `miss_penalty` − no-shoots × `no_shoot_penalty`) ÷ time, never below 0.
- `style: time_plus` (IDPA): time + (points down + misses × `miss_penalty`) × `down_seconds` + no-shoots × `no_shoot_penalty` seconds. A zone's `points_down` sets its points down.
- A no-shoot on a match stage is a penalty on the score sheet, not a wound.
- The end screen is a score sheet: time, hits by zone, points, misses, no-shoots, penalties or points down, hit factor or final time, the first shot from the beep and the split times.

### Bird shooting (`packs/marsh-flight`)

An original arcade bird shoot in flat painted scenes. Birds burst up from behind the reeds, corn or grass of a near layer and zig-zag across the sky; each wave gets three shots. The pieces it adds to the format:

- A spawn's `escape`: seconds after it appears that it escapes if not killed. An actor with `movement` `fly` flies up and away; anything else (a walker, a standing target) runs off sideways along the ground, out of whichever side of the picture is nearer, using its `move_left` or `move_right` animation. It is not shootable then, the scene does not wait for it once it is off the picture, and it counts as escaped ("Got away").
- A scene's `shots`: rounds for that scene only, with no reloading and no reload spot. Once they are spent, everything with an escape time escapes at once.
- A level's `quota`: targets to kill to pass. A tally along the bottom shows a mark for each target (hit, escaped or still to come) and a bar at the quota; short of it at the end, the round is failed and the player tries again.
- An actor's `die_fall`: a hit bird hangs a moment where it was hit, then drops out of the picture. It has a `flee` animation for flying off and an `escape` sound.
- A level where nothing shoots back and no friendly can be hit shows no health bar.

The pack: three plumages of one marsh bird (slate 500, russet 750, golden 1500, faster), a clay disc, and three places with near layers (marsh at dawn, a cornfield, a lakeside at dusk). Five rounds of ten waves, one bird a wave and then two, with faster birds, shorter escapes and higher quotas each round, and a clay-pair bonus round after round 3. A second campaign, **Marsh Flight: Cartoon**, plays the same rounds in a cartoon style: big-headed, big-eyed toon-shaded birds with a dark outline (sky blue, violet and sunny yellow for the same three roles) over flat, outlined picture-book versions of the three places. Pick it with Campaign on the play page's start card, which appears for any pack with more than one campaign. Its art is rendered from `packages/art/src/birds.js` (the `cartoon` style), `marsh.js` and `toon-marsh.js`; the levels and both campaigns come from `packages/art/marsh-levels.py`.

### Status bar and Relay Station (`packs/relay-station`)

- A manifest's `hud: status_bar` draws the HUD as a bar of panels under the picture: grenades, health, arms (the weapon and what is left of it, or the magazine), a face, armor and ammo (grenades on the left and ammo on the right, where the overlay HUD has its grenade button and reload spot), in a blocky amber pixel font with no red in it. The picture shrinks to make room.
- The **ammo panel is the reload button** and the **grenade panel is the grenade button**: shoot them as you would the corner spots. There are no spots in the picture then, so a shot in a corner is a shot. The R key presses the ammo panel. The engine side is `GameOptions.spots: 'bar'` and `Game.press('reload' | 'grenade', x, y)`.
- A manifest's `status_bar` sets the bar up (the editor's **Status bar…** button edits it, with a live preview under the picture and its own undo):
  - `panels`: left to right, each a `type` (`ammo`, `grenade`, `health`, `armor`, `arms`, `face`, `score` or `timer`), a `width` against the others (they are scaled to fill the bar) and an optional `label` (empty for none). Without it: grenade, health, arms, face, armor, ammo. Wherever they sit, the ammo panel reloads and the grenade panel arms.
  - `colors`: `digits` and `digits_low` (the top and bottom of the big digits), `label`, `plate` (the bar), `well` (inside the panels) and `accent` (a weapon pickup's name and bar).
  - `face.sheet`: a sprite sheet for the face panel, drawn with sharp pixels. It shows `healthy`, `hurt` or `low` by health, `pain` just after a hit, `grin` just after a pickup and `dead` when down. Only `healthy` is required; a missing one falls back to the nearest it has. Without a sheet, a drawn helmet whose visor dims and cracks as health drops.
  - The pack check warns about a bar with no ammo panel (reload only with R) or no grenade panel in a pack with grenades, a button panel under 10% of the bar, a panel used twice (an error), strong red or green colours, and a `status_bar` while `hud` is `overlay`.
- A level's `about` (author, description, credits) shows under the level picker. Licences stay per asset in `manifest.json`.
- The level: a lift and eight stations in the base kit with its own walls and its own props (`clutter` off), at 12 m/s with 300°/s turns. Its walls, floor, carpet, coolant, catwalk grating and ceiling are Freedoom textures (`assets/images/tex-*.png`). The atrium has a carpet, the coolant hall a sludge pit along its south wall, and the catwalk room a railed catwalk between two sludge pits:
  - **Lift:** the level starts inside an arriving elevator, its doors shut and its up arrow lit, with "Relay Station Kestrel" over it; the doors open and the camera walks out into the atrium.
  - **Atrium:** two troopers step out from behind two pillars, a barrel beside the right one; a gunner pops up behind a console, and the armour appears on that console once the room is clear.
  - **West door**, then the **coolant hall:** two troopers cross the hall through a diagonal row of barrels, one walking out from behind the consoles, while two wisps throw embers from the far end. A third trooper, the sentry (`placed`), already stands just past the barrels: it can be seen down the corridor from the west door, and shot or caught by a barrel from there before it wakes when the hall's scene starts.
  - **Catwalk room:** the shotgun turns up and one brute charges.
  - **Maze**, **maze bend** and **maze corner:** short stations between mainframe banks and two wall fins; gunners step out close from behind the banks or round the corners, and a trooper pops up behind a bank.
  - **Exit hall:** two brutes charge down two lanes between the pillars, each past a barrel that stops the charge when shot, with a wisp in an alcove on each side. Clearing the hall shows the exit switch; shooting it sends the camera out through a door in the end wall at 22 m/s and into an elevator at the end of the corridor.
  - **Elevator:** the camera turns round inside the car to face its open doors, which slide shut; the floor display's up arrow lights, "Going up" shows, and the level ends 5 s after arriving.
  - The magazine holds 8, so reloads come often, and the gunner (husk gunner) fires 0.9 s after its warning. Its actors have their own names (husk trooper, husk gunner, wisp throwing embers, brute). Drops: a trooper leaves a grenade one time in seven or so (chance 0.15), a gunner the shotgun (0.3), a brute a medkit (0.25).
- **Outflow**, the campaign's second level, made by `node packages/art/outflow-level.mjs` (edit and run that rather than the JSON): the processing deck one floor up, where the pumps brought up the outflow from the deep shaft. Fourteen scenes, three of them off the main route:
  - **Lift:** the level starts inside the lift that came up from the relay (an arriving elevator: doors shut, up arrow lit, "Outflow" over it); the doors open and the camera walks out.
  - **Lift lobby:** two troopers step out from behind the pillars.
  - **Pump hall:** a coolant channel down the left with a ledge beyond it; wisps throw embers from the ledge while troopers come down the walkway.
  - **Pipe bridges:** a catwalk bridge over the coolant pool to a pump island with the shotgun on it; gunners step out on the far bank and a trooper comes along the west bridge.
  - **Control gallery:** gunners from behind two banks of mainframes. Once it is clear, the crew locker's lock shows on the far wall for 6 s; shooting it goes to the **crew locker** for the armour (a hold with `linger`, so it waits until the armour is taken).
  - **Service corridor:** down to the valve room, past the side passage's mouth. A switch on the wall beside it sends the camera down the **side passage** (a medkit, grenades and a charging brute) and out at the **passage end** into the valve room's corner.
  - **Valve room:** a 30 s scene timer. Three valve controls (the `valve` actor: kind `target`, the switch sprite, two hits each) on the walls must be shot, with the husks rushing in, before it runs out; if it does, the **surge** brings wisps, a brute and troopers before the cut-off shuts the valves.
  - **Drained tank:** brutes charge down two lanes past barrels while wisps throw from alcoves in the far wall.
  - **Shaft crawler:** the boss (the `crawler` actor, kind `boss`, 40 health, 2,000 points). It climbs out at the back of the tank and walks the side lanes, stopping close to launch embers, while wisps join it from the alcoves; the scene holds until it is down (90 s at most).
  - **Freight lift:** the doors shut, the lift's down arrow lights (`"going": "down"` on the elevator prop) and "Going down" shows.
  - A test plays it three ways: the main route, the locker and side passage, and leaving the valves for the surge; another follows the boss bar through the crawler fight.
- Its sprites, status-bar face, exit switch and sounds are [Freedoom](https://freedoom.github.io)'s (BSD-3-Clause, by contributors to the Freedoom project), converted by `packages/art/freedoom.py` and recoloured so no strong red or green is left: blood and red glows turn steel blue, fireballs cyan, the barrel's burst amber. The licence text travels with the pack as `LICENSE-freedoom.txt` (the pack check accepts `LICENSE*`, `COPYING*` and `NOTICE*` text files), and each asset in `manifest.json` names its source sprites. Freedoom has no grenade sprite, so its rocket stands in for the grenade pickup.
- World props `pillar`, `console` and `mainframe` join the others (in the map editor's prop buttons too), with cover boxes like the rest.
- World prop `elevator`: a lift car seen from inside, with steel walls, a handrail, a lit ceiling, a button panel and a floor display, behind a 4 m front wall (to close off a corridor) with a 1.8 m doorway facing its heading. Its doors stand open, and close by themselves 1.2 s after the camera comes inside (in the game; the editor shows them open), then the display's arrow lights: up, or down with `"going": "down"` on the prop (the map editor's prop table has a lift column for it). With `"arrive": true` it is the car a level starts in: its doors start shut with the arrow lit and open a moment after the camera is first inside, and stay open (the lift column's `arrive up` and `arrive down`). Its walls are cover; the doorway is not. The 3D view redraws while they move, and stays still otherwise.

### Two players

Two players can play split screen (spec 6.7.1): matching lasers, player 1 on the left half of the picture and player 2 on the right.

- **Picking it:** the start card's **Players** option (beside Full screen) switches between 1 and 2, kept on the device. It shows for packs whose manifest `modes` include `split`. A level whose own `modes` leave out `split`, or a match stage, plays one player; the level info says so.
- **Zero:** each player has their own gun profile (Laser setup: **Player 2's gun**, made the first time it is needed) and zeroes it at a target in their own half, one after the other, before the session's first play. **Zero player 2** in setup does player 2's alone.
- **Whose strike:** the half it lands in, judged before any zero; that player's zero then moves it, and it stays in their half. A click or tap goes by its half too. When one player is down, every strike is the other's, with their zero, anywhere on the screen. Menus between levels are shot through the zero of the half they land in.
- **HUD:** each player's on their own side, as in wireframe 4: their tag, health and armour in the top outer corner, score and combo at the top beside the middle, rounds along the bottom beside their own RELOAD and grenade buttons, and EMPTY in their own half. A thin dashed gray line marks the middle while both are in. Only the hurt player's half darkens. A player who is down has DOWN and a wait note in their half and no buttons, and a banner tells the other to shoot the whole screen; another says when they are back. Timers, the boss bar, the tally and the level's messages are shared. A pack with a status bar (`hud: status_bar`) uses this HUD with two players: the bar is one player's.
- **Keys:** R reloads player 1, L player 2.
- **Level end:** a column per player, a rank each (each against half the par) and who leads. Shared bonuses are in both columns in full. A campaign branch reads the two scores together and the lower health (spec 6.8, proposal).
- **Stats:** each player's run is kept, marked with their seat. The stats page lists them by seat; the level picker's bests and the pack cards count one-player runs only.
- **Events for two players only:** any level event can take `players`: `2` for one that happens only when two play split screen (an extra enemy for the second half, a pickup on the quieter side), `1` for one a two-player game leaves out (to swap it for a two-player version). Without it an event happens in every game. Nothing is added automatically: extras are placed by hand. In the editor, the event's **players** setting (any number, 1 player only, 2 players only) sets it, **Add a 2-player copy** (spawns and pickups) puts a copy mirrored to the other half, path and all, for two players only, and such events show a 1P or 2P badge on the picture and the timeline. The estimated par, the level info's count of targets and the balance score count what each game has. The pack check warns about `players: 2` in a level two never play (`event/players-mode`).
- **Pickups for each player:** in a level two can play, each player needs their own pickups. A pickup on one half has a two-player copy on the other; one across the middle, which either player could take, is for one player only, with a two-player one squarely on each half. The pack check warns about a pickup without them (`pickup/no-two-player`: the same pickup, for two players only, within 0.5 s), and the balance score warns about one across the middle. Survival waves drop their supply the same way: one anywhere for one player, one on each half for two. Every pack's two-player levels have their copies; the Relay Station levels are for one player only for now.
- **Balance score:** how evenly a level splits the work between the two halves, from 0 to 100 (spec 6.9): 85 and above balanced, 70 to 84 slight skew, below 70 unbalanced. In the editor, **Score balance** (under the scene check) scores the open level. It shows each difficulty's score, each measure for the left and right half, a chart of the enemies on each half through the level, and warnings and suggestions, which open their scene or event when clicked. From a copy of this repository, `pnpm balance packs/my-pack` prints the same for each level of a pack (add level ids to score only those, or `--json`). Survival levels, which are made fresh each run, and levels that do not play split screen have no score.
  - **How:** the level is played on each difficulty with two players who never shoot. Attacks are counted but take no health, and a wait only a player could end (a hold until cleared, a choice, a scene waiting to be cleared) is ended after 5 s. Each half owns what has its centre in it, as for enemy fire, and an enemy that crosses the middle counts for both halves by the time it spends in each. The measures and their weights: threat time (seconds enemies are on each half) 20, potential points 20, damage potential 20, peak load (most enemies at once) 15, ammo and reloads (rounds to clear each half, one per point of health) 10, idle gaps (each half's longest wait with nothing to shoot, with 3 s added to each so short waits count as even) 10, and pickups and friendlies 5. Each is the smaller half over the larger, and the score is their weighted sum. The level's score is the lowest of its three difficulties.
  - **Each scene, and one player's layout:** each scene is scored on its own too (its measures from its first enemy to its end), and the box and `pnpm balance` list the scenes' scores (a click opens the scene). The same measures on one player's game, as if a split screen were drawn over it, give **one player's layout** score: how evenly a single player has to look both ways. Damage potential counts what an attack would do on average (its damage times its chance to hit), with no dice.
  - **Targets:** our levels are made to two players at least 99 for the level and 95 for every scene, and one player's layout at least 85 (`BALANCE_TARGETS`); the test `balance-targets` holds every shipped level to them. Where to balance, a two-player game gets more to shoot, never less: the one-player events stay, and the two-player game has copies for the other half.
  - **The layout tool:** `pnpm balance-layout packs/my-pack [level ids] [--write]` balances a pack's levels for you, written into the level as ordinary events to see and change (nothing is made up while playing). Each event (spawn or pickup) with a mirror image across the middle about the same time is paired already. In a scene whose one-player layout leans, unpaired one-player events are moved across, one at a time, the one that helps most, while that helps (then over the whole level, so scenes can take turns). Each unpaired event then gets a mirrored copy for two players only; one in the middle is for one player only, with a two-player one squarely on each half, its path kept to its half. In a world level nothing is moved or copied into a prop, the set's rock or walls, or a building, to walk through one, or to be hidden where it stands: a copy goes a little across, nearer or farther on its half instead, and where nothing fits the tool says so, to place by hand. Running it again changes nothing. Without `--write` it prints what it would change. After regenerating a built-in level from its generator in `packages/art`, run it on that pack again.
  - **Warnings and suggestions:** a measure under 70% even, each scene whose enemy time or damage leans to one side (under 60% even), with the spawn to copy for two players (or move) that evens that scene the most, a pickup to move or add, and scenes that end on their own (a duration or timer) before a half could clear its enemies at 0.4 s a shot plus its reloads. It is a static estimate for two equally good players.
- **Colour mode** (a red and a green laser, both shooting anywhere) is not offered yet: the detector has no green profile, which needs a green laser to make and test.

The engine underneath:

- `new Game(pack, level, { players: 2 })`. `game.players` holds each player's own health, armour, magazine and reload, score, combo, shots and hits, kills, grenades and weapon. The one-player fields (`game.health`, `game.score` and so on) are player 1's, so one-player code is unchanged.
- `strike(x, y, player)` and `press(button, x, y, player)` say whose shot it is (0 for player 1, the default). Points, kills, pickups, choices and triggers go to the player who shot; a grenade's and a barrel's blast kills go to the player who threw it or set it off. Markers, points and damage events carry `player`.
- Spots: with two players each has a reload spot and a grenade spot in their own bottom corner, player 1 on the left and player 2 on the right (`spotsFor(player, players)`).
- Balance score: `balanceReport(pack, levelId, layout?)` (layout 1 scores one player's layout) and `hasBalance(pack, level)`; `measureBalance(pack, levelId, difficulty, layout?, scene?)` for one difficulty, or one scene; `BALANCE_TARGETS`. `balanceLayout(levelJson, options)` is the layout tool's engine; `walkProblems` and `hiddenStarts` find walkers through props and ground enemies hidden where they stand in a world level. The game's `eventsFor: 1 | 2` plays one number of players' events with another number of players. For analysis the game takes `unhurt: true` (attacks send damage events but take no health) and has `places()` (where each actor in play and each pickup is, cheaper than `sprites()`), `stall()` and `skipWait()` (what holds the level up that only a player could end, and ending it).
- Enemy fire: an attack lands on the player whose half of the picture the enemy is in (for both two-player modes; the spec gives this rule for split-screen, and it is used for colour mode too until play says otherwise).
- Down: a player at zero health is down while the other plays on. Their strikes and buttons are ignored, every attack goes to the survivor, and a `down` event goes out. When the survivor clears a hold-until-clear, reaches a checkpoint event or moves on to a new scene, the downed player is back with full health and a full magazine (a `back` event). When both are down the level is down as usual; a restart brings both back at the last checkpoint (normally the start of the scene), each with their score there.
- `hud(player)` gives that player's HUD, with `player`, `players` and `down`. At the end, `summaries` has one summary per player (`summary` is player 1's): shared bonuses (clear time, friendlies saved) go to both in full, and each is ranked against half the level's par.
- A match stage is one player only (the constructor throws).

### Boss bar

Spec 10.2's boss bar (top centre rather than under the score plate): while an actor of kind `boss` is alive (and for a moment as it dies), the game's `hud().boss` gives its name and the share of its health left, and the play page draws it at the top centre of the picture, under the stage timer when there is one: the name over a wide amber bar with quarter marks, and a light trail behind the bar that falls more slowly, so the last hits show. It is amber, not red, like everything on screen, and the same in both HUD styles. Its full health is the actor's health times the spawn's `health_mult`.

### Weapons, grenades and enemy fire

Additions to spec 6.11.4, 6.11.5 and 6.11.7:
- **Enemy accuracy:** an attack hits the player with chance `accuracy` (default 1), multiplied by:
  - `moving_accuracy` (default 0.5) when the actor shoots while moving along a path;
  - `crouch_accuracy` (default 1.2) when it shoots from a crouched stop, steadier than standing;
  - the difficulty's `accuracy_mult` (easy 0.75, normal 1, hard 1.2), and the actor's own `difficulty` override if it sets one.

  The chance is capped at 1. A miss shows "missed you" by the shooter, with a whiz. A projectile's chance is set when it is fired.
- **Shooting while moving:** a spawn or move with `fire_while_moving: true` attacks on the way between stops as well. Without it, an actor whose path has stops attacks only while stopped, and one whose path has none attacks whenever its timer comes up. In the editor it is a checkbox under the path.
- **Flyers stop to shoot:** an enemy or boss that flies and attacks (a drone, drifter or gunship), given a path, stops at each point long enough to shoot from it and goes back and forth (`loop: "bounce"`). A stop needs its first shot (spawn animation and attack `delay`) or its next (`repeat`), whichever is longer, at the difficulty that slows attacks most, plus 0.3 s: 4.1 s for a drone or drifter, 2.7 s for the gunship. A bounce plays the path backwards, so the stop at each end comes twice in a row, a shot each. The pack check warns about a stop too short (`path/flyer-stop`) or a missing bounce (`path/flyer-bounce`); in the editor, **Stops to shoot** under the path sets both. Targets that fly (birds, clay, balloons) never shoot, and keep flying through.
- **Weapons** (weapons.json) come from a `weapon` pickup, or from the level's `loadout`:
  - Each shot fires `pellets` spread over `pellet_spread`. With `hit_radius`, a near miss within that distance still hits.
  - Damage is multiplied by `damage_mult`.
  - `magazine_bonus` adds rounds to the magazine, and `free_rounds` are shots that use none.
  - The weapon lasts `duration_seconds` or `duration_rounds`, whichever runs out first.
  - A spread of pellets counts as one shot and at most one hit for accuracy.
  - The demo pack's shotgun fires 6 pellets and lasts 8 rounds or 20 seconds.
- **Drops:** an enemy can leave a pickup where it dies (killed by a shot, a grenade or a blast, not escaped). The actor's `drops` lists pickups with a `chance` each (default 1, and optional `lifetime`, `count` and `time` as on a pickup event). They are tried in order and the first that comes up drops, so an enemy drops at most one. A spawn's `drop` names a pickup that one always leaves, in place of its actor's drops. A drop stands on the ground at the enemy's feet, and is collected and timed out like any pickup, so a hold's `linger` waits for it too. The pack check finds drops that name no pickup. In the editor, a spawn has a **drops** field for its own drop, with a hint listing its actor's drops.
- **Grenades:**
  - When weapons.json has a `grenade` block, a grenade button sits in the bottom left, like the reload spot. Shoot it to arm a grenade (shoot it again to disarm), then shoot where it should land.
  - A thrown grenade uses no round. It goes off after half a second, where the shot landed. In a flat level everything within `radius` (a share of the picture height) takes `damage`, except an actor shielded by a blocking barrier in front of it; in a world level everything within `radius_m` meters (see **Blasts** under 3D world levels), not through walls, props or barriers. Kills score `points × score_mult`.
  - A `grenade` pickup adds `value` grenades, up to `max_carried`.
- **Settings on each pickup:** a pickup event may set its own `count` and `time`, instead of the pickup's own values:
  - On a grenade pickup, `count` is the number of grenades it gives.
  - On a weapon pickup, `count` is the rounds the weapon lasts and `time` is the seconds it lasts. 0 means no limit of that kind, and it runs out at whichever comes first.

  The level's `loadout` has the same settings for its weapon: `weapon_rounds` and `weapon_time`. The editor shows these with the pickup, and under "Starts with".
- **Starting loadout:** a level's `loadout` gives `weapon` and `grenades` at the start. The editor shows these under Level, as "Starts with".
- A pickup's `height` sets its size on screen (default 0.08).

## Safety
Dry fire only. Firearm unloaded, no live ammunition in the room, laser trainer only. Never point a laser at people, pets or mirror-like surfaces.

## License
Not chosen yet. Until one is added, all rights are reserved.
