# To do

Ideas and planned work not started yet. Each item says what it is and what to look into first; move it to a pull request when work starts.

## A level built on Freedoom's graphics and sounds

[Freedoom](https://freedoom.github.io/) is a free, open-source set of graphics, sounds and levels made as a replacement for Doom's, for use with the open-sourced Doom engine. Design a level (or a small pack) for DFLTool that uses its sprites, textures and sounds, with layouts and encounters of our own.

Started: `packs/relay-station` has the level (a world level in the base kit with its own walls, floors and Freedoom textures, our own names and layout) and the status-bar HUD, its sprites, face, switch and sounds converted from Freedoom by `packages/art/freedoom.py`, the pillar, console and mainframe props, and an elevator to finish in. The level follows the planned rooms with what the engine has (pop-outs behind pillars, consoles and mainframe banks, lanes with barrels, alcoves). A second level, Outflow (`packages/art/outflow-level.mjs`), adds a crew locker and a side passage off the main route and a timed valve room. Its troopers, gunners and brutes sometimes drop a grenade, the shotgun or a medkit. Both levels have moving lights (flickering and glowing areas, `world.lights`). Each level has a Freedoom song ("Steel and Brass", "Flood the City"), played by the game's MIDI synth. In Outflow's drained tank, a hidden hatch control opens a secret maintenance tunnel to the Breacher (a launcher: each round bursts where it lands) and the sump, where the sump hulk (a boss whose hide takes a quarter of a bullet's damage) waits; a service passage leads back up to the tank for the crawler.

Look into first:

- **Licence.** Freedoom's assets are under a BSD-style licence. Read the project's licence file and confirm that a pack can bundle converted sprites and sounds, and what credit it must carry (the pack's `manifest.json` author and description, and a credits file in the pack).
- **Only Freedoom's own assets.** No art, sound, maps or names from the commercial Doom games. The level is a DFLTool level, not a copy of a Freedoom or Doom map.
- **Getting the art out.** Freedoom's source repository keeps its sprites and textures as image files. Doom-format sprites come as one image per frame and per facing angle (named by a frame letter and an angle digit), with offsets for where the feet go. A small script in `packages/art` would turn them into our sheets (`sheets/*.json` and one image per sheet), choosing the front-facing angle or mapping the angles to `move_left`, `move_right`, `move_toward` and `move_away`.
- **Scale.** The sprites are small pixel art. Draw them scaled up with smoothing off so they stay crisp on a TV.
- **Red.** Much of the palette is red and orange (blood, fire, brick, imps). The laser detector looks for strong red, so check every sheet and background with `laserTint` and the false-positive test content. Recolour what fails, or keep it small and short-lived, the same rule as messages and HUD colours.
- **Fit to a rail shooter.**
  - Enemies need: idle, attack (with a telegraph), hit, die, and walk animations for paths.
  - Projectiles (fireballs and the like) can be shootable `projectile` actors.
  - Health and ammo pickups map to our pickups.
  - Doors and switches could be triggers.
- **Sound.** Convert Freedoom's sounds to the formats packs already use, and pick ones for each actor's spawn, hit and die, the weapons, and the pickups.
- **Look.**
  - Either flat painted layers built from Freedoom textures, or a world level with a new kit textured with them: corridors, rooms, lifts and doors along the camera's ways.
  - The new kit would also need the map editor's walls (`WorldPlan`).
