# Spec: a 3D model for an enemy

How to make a 3D model that the game draws in place of an enemy's sprite in 3D world levels. The same rules hold for any actor (targets, friendlies, objects) and, with the small differences noted, for pickups.

## What the model does, and what it does not

- In a world level, with the **3D actors** option on, each sprite whose actor has a `model` is drawn as that model in the 3D set (`packages/app/src/world/actors.ts`). It stands where the sprite stands, is exactly as tall on screen as the sprite's box, turns to face the camera, and plays the clip of the sprite's current animation at the sprite's time.
- **The sprite still runs the game.** Its hit zones decide where a shot lands, and its animations decide timing. The model is only the picture. So in every frame the model's body must be where the sprite's body is, or players will shoot at a model and miss.
- Flat levels, and players with 3D actors off, still see the sprite. **An enemy needs a working sprite sheet.** The editor can make it from the model (below), so the two match frame for frame; or draw the sheet first and make the model follow it.

## Requirements

**File.** One glTF binary (`.glb`), under 4 MB (the pack check warns above that and errs above 16 MB). The built-in models run about 60 KB to 900 KB.

**One root.** The file's scene has a single top-level node that holds the whole model. The game reads that node as the model, and reads its glTF `extras` (see View and loops below).

**Units and pose.** Meters. Y up. Feet at y = 0, centred on x = 0, facing **+z** (toward the camera). A pickup has its middle at the origin instead. In Blender, which converts to Y up on export, build it facing −Y: that is the front view.

**Parts and animation.**
- Build it from rigid parts, each a node, and animate the nodes' position, rotation and scale. This is how every built-in model works.
- Skinned (rigged) meshes are not supported: the game copies the model once per actor on screen, and those copies would not keep their own skeletons.
- glTF cannot animate visibility. To show a part only in some frames (a muzzle flash, an opened mouth), scale it to 0 in the other frames.

**Clips.**
- One clip for each animation the actor uses, named exactly like the animation in its **sprite sheet** (the names on the right of the actor's `animations`, not the roles on the left). The pack check warns about any that are missing (`model/no-clip`).
- Each clip lasts as long as its sheet animation: frames ÷ fps. The usual way is one keyframe per sheet frame, at the sheet's frame rate.
- A clip whose sheet animation loops goes round. One that does not loop holds its last frame, as the sprite does (a death ends lying down).
- The game turns the whole model to face the camera, so a clip that shows the enemy from the side or back turns the body itself. `move_left`, `move_right` and `move_away` turn it to match those sprite frames.

**View and loops (root extras).** The root node's glTF `extras` hold a `dfl` object:

```json
{ "dfl": { "view": [-0.6667, 0.6667, -0.04, 1.96], "loop": ["grunt-idle", "grunt-walk"] } }
```

- `view` is the part of the model that one sprite-sheet frame covers: `[left, right, bottom, top]` in meters, in the model's own front view. The game scales the model so that the view's height fills the sprite's box. The sprite's anchor (usually its feet) lands at the same point of the view as of the frame. If `view` does not match the frame, the model floats, sinks or stands off to one side of where it can be hit. Without it the game assumes `[-1, 1, 0, 2]`: a 2 × 2 m frame with the feet at the bottom edge.
- `loop` lists the clips that loop.

In Blender, set it on the root object from the Python console, then export with **Include → Custom Properties** ticked:

```python
bpy.context.object["dfl"] = {"view": [-0.6667, 0.6667, -0.04, 1.96], "loop": ["grunt-idle", "grunt-walk"]}
```

**Materials.**
- Use glTF's standard (metallic-roughness) materials. The game flashes their emissive colour when the enemy is hit; unlit materials do not flash.
- The model is lit by the same lights as the sprite sheets, turned with the camera, so match the sprite's colours and it will look as bright.
- Like everything on screen, no strong red or green: the laser detector reads red as a shot.

## Matching the sprite

Model from every view the sheet draws, not only the front. Before you start and when you think you are done, put the model's clips beside the sheet's frames from the same front camera and fix what differs:
- the idle and attack frames, from the front;
- `move_away`, from the back: what is on its back and how the legs trail;
- `move_left` and `move_right`, from the sides;
- `hit`, `die`, and `crouch` if it has one.

## Hooking it up

**The quick way, in the editor.** Add the file with **Add file…**, then press **Actors and pickups…**, pick *made from: a 3D model* and the model, pick a clip for each animation (idle at least; the editor guesses them from the clip names) and its frames per second, and press **Make sheet**. Each frame is the model at that moment of its clip, seen from the front over its `view`, under the lights of the built-in sheets (`packages/art`), drawn at twice the size and scaled down. A clip gets a frame every 1/fps from its start to its end. The sheet is saved as `assets/sheets/<id>.png` with the model's credit, its animations named as the clips. Draw the hit zones on the frame (**Fit body** boxes the idle frame), set health, points, movement and attack, and press **Create**: it writes the sheet, `actors/<id>.json` with the model, and offers the actor in the palette. Steps 1 to 3 below are then done; check it as in step 4.

By hand:

1. Put the file in the pack, for example `assets/models/my-enemy.glb`.
2. Add `"model": "assets/models/my-enemy.glb"` to the actor's JSON (`actors/my-enemy.json`). A pickup takes `model` in its `pickups.json` entry; its clip is named as its sprite's animation.
3. List the file in `manifest.json` `assets` with its licence, author and origin, as for any picture or sound.
4. Check it:
   - The pack check is clean.
   - The **3D models** page (`models.html`) shows the model with every clip.
   - In the editor, the **3D models** box under the picture draws it in place in a world level.
   - In the game, turn **3D actors** on under Options and play the level. With hit zones shown (`play.html?dev`, H), the zones should sit on the model's body.

## Models built in code (this repository)

The game's own models are built with three.js in `packages/art/src` and exported by `node packages/art/models.mjs <name>`. That command writes the `.glb` into `packs/core/assets/models/`, adds `model` to the actors and pickups that use it, and lists the file in core's manifest. To add one:
- put its build, frames and sheet view (or `fit`, for a sprite drawn by someone else) in `MODELS` in `src/models.js`;
- put its sheet, and the actors or pickups drawn with it, in `TARGETS` in `models.mjs`.

See "3D models" in `packages/art/README.md`.
