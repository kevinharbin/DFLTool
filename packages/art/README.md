# @dfl/art

## The core library (`packs/core`)

The game's art is kept once, in the core library, and every pack uses it from there: the scripts below
write sheets, images, models and sounds into `packs/core`, not into a pack. A pack names a core actor,
sheet, pickup, sound or image as if it were its own; loading the pack merges in what it names (docs/spec.md
6.8, The core library). A pack's own item of the same id or path wins, for that pack only.

```bash
python3 packages/art/core.py [pack ...]            # move art written into a pack folder into core
python3 packages/art/core.py --update midway       # and replace core's copy where the pack's differs
```

Scripts that write a whole pack (`midway-levels.py`, `marsh-levels.py`, `freedoom.py`) write its art into the
pack folder; run `core.py` after them. New items move to core, items the same as core's are taken out of
the pack, and items that differ stay in the pack as its own version (Relay Station's Freedoom barrel, shotgun
and grenade; Range Day's steel plate). Running it again changes nothing. `pnpm check-pack packs/<pack>`
checks a pack with the core items it uses.

## Sprite sheets

Renders the enemy sprite sheets (`packs/core/assets/sheets/grunt.png`, `rifleman.png`, `drone.png`,
`bolt.png`) from low-poly 3D models, in a 2000s-console style: smooth shading, painted canvas
textures, a warm key light and a cool rim light. The models are original and built in code with
three.js; each frame is a pose, rendered by an orthographic camera at twice the cell size and scaled
down into its cell.

```bash
pnpm --filter @dfl/art render            # all sheets
pnpm --filter @dfl/art render grunt      # one sheet
pnpm --filter @dfl/art render targets walls props range-bay range-bay-near   # the range-day pack
```

It needs Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`); WebGL
runs in headless Chromium through SwiftShader.

- `src/grunt.js` builds the soldier and poses it: angles in degrees, arms reach the rifle with a
  two-bone solver, standing poses keep the feet on the ground.
- `buildGrunt('rifleman')` is the rifleman (`rifleman.png`): the same body and frames in desert tan, with a boonie hat, a scarf and a long marksman rifle with a big scope. `riflemanFrames` dips its longer muzzle more steeply at low ready so it stays in the cell.
- `src/grunt-anims.js` lists its frames in the sheet's order. Standing, walking and crouched, the grunt holds the rifle right-handed at low ready: right hand on the pistol grip at the belly, stock up by the right shoulder, muzzle down across the body toward the left hip, left hand on the foregrip; falls go toward or away from the camera
  so the body stays in its cell.
  Walk cycles (8 frames, rifle carried across the chest so it fits the cell side on) face left,
  right, the camera and away from it.
- The drone (8 x 6 frames) hovers with a slow bob, its eye scanning side to side and its antenna
  nodding; powers up by unfolding its rotor pods from over its body; charges its eye and fires twice,
  the guns kicking back; is knocked aside with sparks and rights itself; and dies spinning down,
  smoking, a pod torn loose and the eye flickering out. Its flying frames bank into turns to the
  left and right and dip toward or away from the camera, the pods tilted into the way it flies and
  the eye looking there.
- `src/drone.js` is the drone and its frames, `src/bolt.js` the bolt.
- The aliens (`src/aliens.js`), our own set for any pack, in violet shell, pale bone and cyan and amber
  glows (never green or red, and no blood: they come apart in violet motes, core's `motes` effect):
  the skitter (a six-legged runner that rears and lunges), the stalker (a tall biped on bird-like legs
  with a bio-launcher), the drifter (a floating bell trailing tendrils, its cyan core the weak point),
  the spore pod (a growth that bursts open when shot, hurting what is near it), the Hive Mother (their
  boss: six spiked legs, an egg sac, scythe arms and a crowned head with a cyan crown eye), their spit
  (a shootable glob) and the Lancer (their weapon: heavy single shots, as a pickup). Each has its own
  sheet; all but the spit have models. Their debris is in the world builder (`packages/app/src/world/
  build.ts`): props `pod` (a crashed pod split open), `crystal` (a crystal cluster) and `hive` (a hive
  mound). The Hangar Demo's Crash Site level uses the lot.
- The gunship (`src/gunship.js`, 8 x 7 frames in the drone's order) is the boss of the hangar, canyon and
  city levels: an armoured hover gunship with a cyan sensor visor across its nose (its weak point), a
  rotary cannon in a chin turret, a ducted fan at each wing tip, rocket pods and a twin-fin tail. It drops
  in from above, spins up its cannon and fires four times and a rocket from each pod, is knocked aside
  with sparks, and goes down smoking and spinning with a fan torn loose. It banks to fly left and right,
  and shows its glowing exhausts flying away.
- `src/barriers.js` is the cover: a concrete barrier, crates, sandbags and a steel barricade, one per
  frame, each filling its cell so the cell is its blocking box. The grunt's crouch (frames 67-68) is
  for ducking behind them.
- `src/barrel.js`: the explosive barrel, a yellow drum with a black hazard band at the grunt's scale (frame 0 standing, 1 rocking from a hit), and its burst (frames 2-7), a fireball and smoke painted in 2D over the cells. Its 3D model bursts in 3D instead (`barrelModelFrames`): the drum breaks into ten painted pieces that fly out spinning and fall, the lid blows off upward, and a fireball of layered balls (a white-hot core in yellow and orange, no strong red) swells, rises and burns out into smoke.
- `src/powerups.js`: the shotgun (rocking side to side) and grenade (turning) pickups over a cyan
  ring, 8 frames each in 256 x 256 cells.
- `src/targets.js` (range-day pack): paper targets (A/C/D and -0/-1/-3), their no-shoots, a popper
  and a plate on a stand, at the grunt's scale. Paper turns edge-on in frames 1-4 of its row; steel
  falls back in frames 1-5. Its exported outlines and zones are where the actors' hit zones come from
  (cell x = (m + 0.6667) / 1.3333, y = (1.96 - m) / 2, paper bottom at 0.98 m).
- `src/stage.js`: plywood walls (one with a port) in 512 x 512 cells, and drums, a low wall, a fault
  line and a start box in 512 x 256 cells. The port's place in the cell is the barrier's opening.
- `src/bay.js`: the outdoor bay backgrounds, painted in 2D.
- Glows are cyan, not red: the laser detector looks for red, so red glows on screen read as strikes.

The frame layouts must match the sheet JSON files next to the PNGs, and the hit zones in the actor
files (head at the top 15% of the grunt's cell, the drone's eye in the middle).

## Training plates and the Basic Training level

```bash
python3 packages/art/practice.py           # the plate and DON'T SHOOT board (practice-sheet)
node packages/art/training-level.mjs        # packs/basic-training/levels/training.json
```

- `practice.py` (Pillow) draws the Basic Training pack's practice plate on a post (amber with a white centre; it
  rocks when hit and falls back) and its DON'T SHOOT board, in 256 x 256 cells 2 m on a side. Their
  sizes are where the `plate` and `no-shoot` actors' hit zones come from.
- `training-level.mjs` writes the Basic Training level. It runs on Node 22, which runs the engine's
  TypeScript directly, and places everything in meters from each station (right and ahead), turned
  into scene positions with the engine's own camera. Edit it and run it again rather than the JSON.

## Civilians and Evacuation

```bash
pnpm --filter @dfl/art render worker tech   # the don't-shoot people (hangar-demo sheets)
node packages/art/evac-level.mjs             # packs/hangar-demo/levels/evacuation.json
```

- `src/civilian.js` builds the civilians on the grunt's body and joints, unarmed: `worker` (white hard
  hat, yellow safety vest with pale bands, navy work clothes) and `tech` (short hair, pale blue-gray
  shirt, khaki trousers, an ID card on a lanyard). Arms can be posed by where the hand goes
  (`reach`, in the chest's frame) as well as by angles.
- `src/civilian-anims.js` lists their frames in the grunt's sheet order: hands up standing and
  walking, cowering with the hands over the head (spawn and crouch), and, when shot, a flinch and a
  drop to the knees covering the head: no fall and no blood. The `worker` and `tech` actors are
  `friendly`: hitting one costs points and health.
- `evac-level.mjs` writes Evacuation, a short level of grunts among the crew, the same way as Basic
  Training.

## Health pack

```bash
python3 packages/art/health-pack.py    # the cross of core's health-pack.png from red to cyan
```

The laser detector looks for red, so the health pack's cross is the cyan of the pickups' rings, in its
sprite and in its 3D model (`src/props3d.js`).

## 3D models

```bash
node packages/art/models.mjs            # every model, or name some: grunt drone duck ...   # packs/core/assets/models/*.glb
```

`src/models.js` exports an actor's or a pickup's build as a glTF binary (`.glb`), with a clip for every
animation of its sprite sheet (or the ones it is drawn with, where the sheet holds several
things), a keyframe per sheet frame. Every actor and pickup built in code has one, in core, so every pack
that uses them has them: the soldiers, drones, crew, barrels, pickups (shotgun, grenade, health pack), the
practice plate and don't-shoot board, Range Day's paper targets and popper, the midway's tin ducks and
rabbits, bottle, pop-up cards and balloons, and Marsh Flight's birds (real and cartoon) and clay disc. The
Freedoom monsters, items and their shots are sprites, and the drone's bolt is a glow, not a model. Relay
Station's actors also have our own 3D builds after their Freedoom sprites, matched to every view the sheets
draw: the husk trooper and gunner (the soldier rig in two new looks, `grunt.js`), the brute (a squat worm
whose face opens into petals) and the wisp (hooded, with curling tentacles) in `src/relay3d.js`; the two
bosses in `src/relaybosses.js`, the hulk (a heap of flesh with a cannon on each shoulder, melting when it
falls) and the crawler (an olive shell on four splayed legs); and in `src/relayitems.js` the valve's wall
panel (its light, screen and slider change with its two frames) and the medkit, armour and breacher
pickups. Their models are fitted to the Freedoom cells (`fit` in `MODELS`: the view is worked out from the
model's height). The barrel, the shotgun and grenade pickups and the shots stay sprites only. Relay Station's manifest says
`"actors_3d": false`, so it draws sprites unless the player turns 3D actors on for that pack.
The plate, board and health pack were 2D sprites: `src/props3d.js` builds them in 3D at their sprites'
sizes, colours and movements. The models are drawn live in world levels unless the play page's **3D actors** option
is turned off. models.mjs also adds each file to core's manifest and `"model"` to the actors and
pickups drawn with it (`TARGETS` in models.mjs). A model stands with its feet at y 0 facing +z (a pickup's
middle at the origin), in meters; its root's extras (`dfl`) hold
the sheet's view, each clip's frame rate and which clips loop. A part that shows only in some frames is
scaled to nothing in the others. Not in the model: colour changes during a pose (the drone's eye heating
up) and effects painted over a frame in 2D (the balloons' pop). The barrel's model has its own 3D burst in place of the painted one.

To add one, put its build, frames and sheet view in `MODELS` (src/models.js), and its packs, sheet and
actors or pickups in `TARGETS` (models.mjs). The **3D models** page (`models.html`) shows every model in the packs with its clips, with filter chips from the tags of the actors and pickups drawn with it (`packages/app/src/tags.ts`); the editor can draw world levels with the models (its **3D models** box).

With **3D actors** on (Options on the play page, shown for packs with models; remembered for each pack, and on unless the pack's manifest says `"actors_3d": false`), a world level
draws each actor and pickup that has a model as that model in the 3D set (`packages/app/src/world/actors.ts`):
where its sprite stands, as tall as the sprite's box, facing the camera, playing the clip of the sprite's
animation at the sprite's time, lit by the same lights as its sheet (turned with the camera), so it is as
bright as its sprite. Props hide it by depth. The sprite still decides where it can be hit,
so play is the same either way. The play page fetches a pack's models only when the option is on. Turned off, the sprites are drawn as before (for a slow phone or TV). Levels drawn on a flat background (the midway, Marsh Flight, Range Day) draw sprites either way; their models are ready for 3D sets.

## Survival: Last Stand and Holdout

```bash
node packages/art/survival-levels.mjs     # last-stand.json (hangar-demo), holdout.json (relay-station), their strings
```

A level with a `survival` section is played as waves made up when it starts (`packages/engine/src/survival.ts`),
different every run, until the player is down; the summary gives the waves cleared and ranks by them.
Its scenes are only arenas (place, camera, cover). `survival` lists:

- `arenas`: a scene id and its `points`, where things come on: `at`/`depth`, an optional `path` (walk in from
  behind cover; the spawn is at its first point), `air: true` for flyers. Arenas change every `arena_waves` waves.
- `enemies`: `actor`, `weight` (how often), `from_wave`, `cost` (a wave's strength is spent on costs).
- `friendlies` (crowd waves), `objects` (powder-keg waves), `bosses` (every `boss_every` waves; an elite squad
  if there are none), `supply` (a pickup every `supply_every` waves).
- `strength` (the first wave's) and `growth` (added each wave).

Wave kinds: assault, rush, heavies, pincer, air raid (if an enemy flies), crowd, powder keg, and boss or elite
squad, never the same kind twice running.

## Midway Nights, the carnival pack

```bash
pnpm --filter @dfl/art render duck duck-gold rabbit bottle bandit pal balloon-blue balloon-yellow balloon-violet balloon-silver counter midway-ducks midway-shelves midway-alley midway-sky
python3 packages/art/midway-levels.py        # packs/midway: manifest, sheets, actors, rules, levels, campaign
python3 packages/art/core.py midway            # its sheets and actors into the core library
```

- `src/midway.js`: tin cutout ducks (blue, and gold with a star) and rabbits on posts, facing right
  and (mirrored) left, knocked flat backward when hit; milk bottles that tip off their shelf; pop-up
  cards on sticks (a masked bandit with a pistol, a pal in a straw hat, painted in 2D); balloons in
  four colours that burst into scraps; the counter the cards hide behind; and the four booths
  painted in 2D. The booths are dark where the targets are; lights are warm white and blue.
- `midway-levels.py` writes the pack: Duck Row, Milk Bottles, Pop-up Alley, Balloon Release and
  Grand Midway, each with a quota of hits. The rails and shelves it places targets on are
  `RAILS` and `SHELVES` in `src/midway.js`; change both together.

## Outflow, the Relay Station's second level

```bash
node packages/art/outflow-level.mjs         # packs/relay-station/levels/outflow.json
```

- `outflow-level.mjs` writes Outflow, the same way: its walls, floors and props in world meters, and
  each scene's actors and pickups placed in the world and turned into scene positions with the
  engine's camera from that scene's station. Everything must stand 6.25 to 25 m ahead of its
  station (depth 0 to 1); it stops with the scene and point when one does not. Edit it and run it
  again rather than the JSON.

## Freedoom sprites and sounds (`freedoom.py`)

Converts [Freedoom](https://github.com/freedoom/freedoom)'s own sprites and sounds (BSD-3-Clause)
into Relay Station's sheets, actors and audio:

```bash
git clone --depth 1 https://github.com/freedoom/freedoom /tmp/freedoom
python3 packages/art/freedoom.py /tmp/freedoom
python3 packages/art/core.py relay-station     # its sheets, sounds and actors into the core library
```

It needs Pillow and ffmpeg (with libvorbis).

- Each frame's feet go where its offsets (the PNG `grAb` chunk) say, and the cells are scaled up 4x with no smoothing.
- Walk angles map to `move_toward` (1), `move_right` (7), `move_away` (5) and `move_left` (3); idle, attack, hit and die use the front.
- Recolouring: strong reds turn steel blue, greens teal and leftover orange amber, and the script stops if any pixel still passes the laser detector's red or green test. Fireballs are cyan and the barrel's burst amber.
- The boss, the shaft crawler (`crawler`, kind `boss`), is CYBR A-P, about 3.4 m tall.
- It writes the actors (with our names and stats), `items`, `switch` and `face` sheets, the sounds as Ogg, `assets/audio.json`, the manifest's asset entries with credit, and copies Freedoom's licence to `LICENSE-freedoom.txt`.
- Textures for the base kit, at 32 pixels a meter: `tex-wall` (patch `BASE2`), `tex-floor` (`FLOOR4_8`), `tex-carpet` (`FLAT14`), `tex-sludge` (`NUKAGE1`, turned teal), `tex-catwalk` (`FCGRATE1`) and `tex-ceiling` (`CEIL5_1`).

## Sound levels (`loudness.py`)

Every pack's sounds should play at the same loudness as each other and as the game's built-in sounds:
-20 LUFS momentary max (EBU R128, the loudest 400 ms), explosions -17, with peaks under -1 dBTP.

```bash
python3 packages/art/loudness.py packs/*         # report each sound, and fail if any is off by more than 1 dB
python3 packages/art/loudness.py --fix packs/*   # re-encode the ones that are off
```

It needs ffmpeg. The report also shows each sound as heard in the game, with its `volume` from `assets/audio.json`. A very spiky sound (a click) is held under the peak ceiling, so it can end up a little under the target. `freedoom.py` levels its sounds the same way as it converts them, measuring the encoded file and correcting it, since resampling and the codec can move the level by a few dB.
