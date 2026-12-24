# To do

Planned work not started yet. Each item says what it is and what to look into first; move it to a pull request when work starts. Play-testing with a laser is not listed here.

## Small fixes

- **Grenades across a scene change.** A grenade thrown just before a scene ends can go off in the next scene: `blasts` are cleared on a restart but not in `Game.startScene`. Decide whether a pending grenade should burst on the way (a world level) or be dropped (a cut, a fade, a flat level).

## Editor

- **Remember the 3D models box.** The **3D models** checkbox under the picture goes back to off on every visit; keep it in the browser with the editor's other settings.

## Content and engine (optional)

- **Placed enemies.** `placed` is for objects only. An enemy already standing in the next room (a sentry) would need it to wait without attacking until its scene plays, and walk or crouch behind cover as usual from then on.
- **More armor kinds.** One armor pickup today (`armor.glb`); light and heavy vests with different values, each with its model.
- **Two players.** The engine supports two players (README, "Two players in the engine"); the play page and HUD do not yet. Low value for now.
