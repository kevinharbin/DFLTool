# Laser Dry Fire Arcade - Product and Technical Spec v0.3

Working title only. Draft of November 27, 2026. Status: v0.3, with game design decisions consolidated and screen designs added.

New in v0.2: Pixel 8 and laser details (4.5), rail-shooter design decisions (6.7), the JSON level and pack system (6.8), two-player play by laser color, and an updated roadmap, requirements, test plan and open questions. New in v0.3: split-screen with no neutral strip, downed-player rules (6.7.2), the sample pack (6.12), shootable control sizes (10.1) and the screen designs from five wireframes (10.2).

## 1. Summary

A browser-based, arcade-style light-gun game for laser dry fire. The shooter uses their own firearm (or training pistol/rifle) fitted with a laser cartridge or laser device, aims at a TV, monitor or projector showing the game, and a camera watches the screen to detect where each laser flash lands. The game plays like an arcade rail shooter in the spirit of Area 51: enemies appear and attack, you shoot them, you manage a limited magazine, and you reload by hitting a reload spot. Levels are JSON data packs that other people can create and share, and two players can play in two ways: color mode (one red laser, one green) or split-screen mode (matching lasers, one half of the screen each).

Two hardware setups are first-class targets:

- **Profile A - Android phone:** Chrome on a Pixel 8 or newer Android phone, a USB-C to HDMI adapter sending the game to a TV or projector, and the phone's own camera (on a tripod) watching the screen.
- **Profile B - Computer + webcam:** Laptop or desktop running the web app on an external display, with a USB webcam watching the screen.

Everything runs locally in the browser. No accounts, no video upload, no backend in the MVP.

### 1.1 Goals

- G1. Reliable laser-strike detection on a screen using only a browser and a camera.
- G2. A fast, guided zeroing process (5 shots at an on-screen target) that is the first thing a new user does, and that is re-runnable from the menu at any time.
- G3. A fun, replayable arcade game that rewards accuracy and speed, with a reload mechanic that is part of the gameplay.
- G4. Works on both hardware profiles with the same code base.
- G5. Free of per-session fees and installs: open a URL and shoot.

* G6. Data-driven content: anyone can build levels, level strings and packs in JSON with their own assets. A visual editor comes later and uses the same files.
* G7. Two players in two modes: color mode (red and green lasers, separate resources) and split-screen mode (matching lasers, each player owns one half of the screen).

### 1.2 Non-goals (MVP)

- Live-fire use of any kind. This is a dry fire and laser training product only.
- Gun-mounted sensor tracking (the approach used by some phone-on-the-gun products).
- Competition stage libraries (USPSA/IDPA etc.), online multiplayer, online leaderboards, accounts, and the visual level editor (planned for a later version).
- Using Area 51 art, audio, names or characters. We borrow general arcade mechanics only; all assets and the theme are original.

## 2. Research: existing products

Sources reviewed are listed in section 15. Notes marked (secondary) come from third-party coverage because the primary site could not be opened during research.

| Product | Platform / hardware | How it works | Business model | Takeaways for us |
| --- | --- | --- | --- | --- |
| Dry Fire Online | Website for targets + native iOS/Android camera app | Site shows realistically scaled targets on any screen (user enters screen size); the phone app detects the red laser dot and sends hits to the browser. Shot timer, scoring, flinch detection, sound effects. 70+ stages, stage builder with 100+ targets. | Website free, no registration. Camera app is a subscription with a limited free tier (2 shots per round). | Closest to our architecture: browser shows the game, a camera reports hits. They use a native camera app; we are betting a browser camera pipeline is good enough. Entering real screen size to scale targets is a good idea to copy. |
| Interactive Gun Range | PC (Steam), Mac, Android, iPhone; projector/TV/monitor; Glock dry-fire mag, AR-15 insert, SIRT, Sinden lightgun, other lasers | Setup wizard picks system, gun and display, then lists needed hardware: phone tripod, long HDMI cable, USB-C or Lightning to HDMI adapter, webcam, matte screen protector for TVs. | Software plus affiliate hardware. | Validates the exact Profile A pattern (phone on tripod + HDMI out) and Profile B (webcam). The matte screen protector for TVs is a real-world detail we should document. A hardware-picker wizard is a nice onboarding idea. |
| iMarksman | Simulator systems for law enforcement/military, sport (USPSA/IPSC), and a games line | Landing page gives no technical detail on detection. LE systems start around $2,000. | Hardware + software sales. | Confirms a market for a games tier for adults and kids with escalating difficulty. Not researched in depth. |
| Dryfire Ninja (website/app) | Web app and downloads | Displays USPSA/IPSC/Steel targets and pre-built stages; customizable, animated targets; alpha-zone focus mode. No shot tracking. | Pricing page exists. | Good reference for a clean target/stage editor and a zone-contrast training feature. Only the marketing page was reviewed; the app itself at app.dryfire.ninja was not opened. |
| LASR (secondary) | PC/Mac + dedicated webcam (built-in webcams not recommended) | Point a camera at anything, click and drag to define a target region; it logs laser hits on it. Call-targets mode, target-down mode, multi-shooter. | Subscription; coverage listed monthly, yearly and lifetime tiers (may be outdated). | The idea of labeling arbitrary real-world targets is outside our scope, but shows that region-based scoring plus audio target calls are popular. Confirms webcam quality matters. lasrapp.com returned an error, so details come from articles. |
| ShootOFF | Java desktop app, webcam, optional projector arena; open source | Documented detection pipeline: brightness threshold on a moving average (about 1/3 second of frames), cluster bright pixels, check clusters are dense and round, compare surrounding pixels to the previous frame. Has a Point of Impact adjustment: shoot 5 shots at a crosshair and the offset is set. | Free / open source. | Our 5-shot zeroing idea matches an existing, working pattern. The detection pipeline gives us a proven starting recipe. Camera tips (square to the screen, no bright light sources in view, lower brightness) go straight into our setup wizard. |
| Mantis (Laser Academy app, MantisX, Blackbeard) | Phone app (iOS/Android) plus Mantis hardware | Laser Academy: a phone on a tripod uses its camera to find the laser spot on printed Smart Targets (QR code on the target). Blackbeard: AR-15 bolt carrier with built-in laser and auto trigger reset. Based on search excerpts, not full pages. | Hardware. | The nearest commercial match to our phone-camera approach, and it supports the Blackbeard. It scores spots on paper Smart Targets; we do it on a screen inside a game. App access is sold separately. |
| Virtual-Shot | Phone mounted on the firearm (iOS/Android) | Uses phone sensors and camera for motion tracking and the microphone to hear the dry-fire click. Ballistics and wind modeling, 100+ levels and mini-games, analytics. | About $149 bundle with 12 months of app access. | Shows the demand for game-like content (hunting, zombies, steel). Its microphone click detection is a useful optional signal for us to filter false laser detections. |

Other products seen during research: LaserHIT (screen mirroring, scaled targets, results in real units such as MOA/inches, claims up to 10 hits per second with its own cartridges) and iDryfire (reload drills, multiple USB cameras). Both reinforce that screen mirroring plus a camera is a mainstream setup.

## 3. What the research means for our design

1. The dominant working architecture is: screen shows targets, a camera finds the laser dot, software maps it to screen coordinates. We follow it.
2. Nobody in this set offers a free, browser-only, game-first experience with detection included. That is our gap.
3. Camera quality, exposure and room lighting decide whether detection works. A setup wizard with live feedback is a core feature, not polish.
4. A 5-shot zero is a known pattern (ShootOFF) and users understand it.
5. Realistic scaling from real screen size and shooter distance is valued; we ask for screen size and distance.
6. Matte screens or screen protectors reduce glare, so we document it.
7. Gun-side signals (audio click, optional trigger devices) help filtering but cannot be required.

## 4. Users and hardware profiles

### 4.1 Primary user

A recreational shooter who owns a laser cartridge or laser pistol insert, wants fun dry fire practice at home, and is comfortable opening a web page but not editing config files.

### 4.2 Profile A - Android phone with USB-C to HDMI

Layout: phone on a tripod beside or behind the shooter, rear camera facing the display; HDMI cable from the phone adapter to the TV or projector; the phone screen is mirrored to the display.

Constraints and design responses:

- Target phone: Pixel 8 or newer. Pixel 8-series phones gained USB-C DisplayPort output (mirroring only, no full desktop mode at launch) in a June 2024 update, and Google sells a Cable Matters USB-C to HDMI cable for it. Use an adapter that supports DisplayPort Alt Mode and test with the actual adapter. The setup wizard asks the user to confirm their display is mirroring and shows a short compatibility note.
- Mirroring means the TV shows exactly what the phone shows, so the game must be fullscreen, landscape, and the camera preview must be hidden during play to avoid a camera-sees-screen-showing-camera feedback loop. Calibration steps show the preview only on the phone's own screen where possible, or temporarily on the display.
- Use the Screen Wake Lock API, fullscreen API and a PWA install to keep the screen on and remove browser chrome.
- Mobile thermal throttling can cut frame rate. Provide a detection resolution setting and a CPU/frame-rate meter in the debug panel.
- Exposure control: request manual or locked exposure through the camera constraints API when the browser reports support; fall back to a brightness-based wizard otherwise.

### 4.3 Profile B - Computer with webcam

Layout: laptop or desktop driving an external TV, monitor or projector; USB webcam on a tripod near the shooter, framing the whole screen.

Constraints and design responses:

- Dedicated external webcams generally outperform built-in ones (LASR coverage recommends this). The wizard recommends a dedicated webcam but allows any.
- Webcam wide-angle lenses distort edges; provide a multi-point screen mapping with residual error display, and optional lens-distortion correction later.
- The game should run fullscreen on the external display while the control panel remains reachable (second window or keyboard shortcuts).

### 4.4 Common requirements

- Secure context (HTTPS) is required for camera access. Host as a static site.
- Laser color: red for both owned lasers. The detector is designed so a green profile can be added for two-player color mode, which cannot be tested until a green laser is available.
- Matte screen or projector surface recommended. Document glare problems and solutions.
- Room lighting guidance: dim, no bright lights or reflective surfaces in the camera view.

### 4.5 Supported lasers

The MVP targets the two laser sources named for this project. Details come from vendor and review excerpts and need bench confirmation in milestone M0.

| Laser source | Gun | What it does | Laser | Implication |
| --- | --- | --- | --- | --- |
| Smart DryFireMag with Laser Ammo SureStrike cartridge | Pistols (Glock, Sig and others, by magazine model) | The magazine resets the trigger so no racking is needed and signals the chamber cartridge, which emits a short laser burst at trigger break | Red | Support red. |
| Mantis Blackbeard / BlackbeardX | AR-15 rifles | Bolt carrier with built-in laser and auto trigger reset, reported at up to 10 resets per second; the laser pulse lasts 60 ms (owner measurement) | Red (owner's unit). One review described a green Class 3R laser, so check the unit's label. | Rapid strings mean detection and debounce must handle high fire rates. |

Design consequences:

- Pistol and rifle are both in scope, so profiles are per gun, with separate zeros and typical distances. Magazine size comes from the pack, with the profile as a fallback.
- The detector ships with a red profile (section 8) and is designed so a green profile can be added for two-player color mode (untested until a green laser is available).
- The Blackbeard pulse is 60 ms (owner measurement). The DryFireMag pulse is about 45 ms (42 to 50): 5 frames, sometimes part of a sixth, on each of 7 shots in a quarter-speed (120 fps) phone video, switching on and off cleanly with no fade (owner's clip, 2026-12-28).
- Because the trigger resets without racking, shots can come fast. The game must not assume one shot per second.
- The Laser Ammo cartridges are listed as Class 1. Check the Blackbeard unit's label for its class and show the right laser safety text for each device.

## 5. Safety and legal

- A light safety notice at the start of every session, over the start menu: "Dry fire only. Unload the firearm and keep all live ammunition out of the room. Use a laser trainer only. You are responsible for safe handling of your firearm and equipment." One button, I understand, closes it; no tick boxes. Safety is the user's responsibility and depends on their own hardware. The same text is in How to play, and the home page keeps a one-line reminder.
- Laser safety note: do not aim at people, pets or mirror-like surfaces; keep the laser class in mind: the Laser Ammo cartridges are listed as Class 1, and the Blackbeard unit's label should be checked for its class.
- Dry-fire note: check the firearm manufacturer's guidance (some rimfire guns need snap caps).
- Camera privacy: frames are processed on device and never uploaded. State this in the UI.
- IP: original characters, art, audio and name. Avoid any resemblance to Area 51 assets or trademarks.

## 6. Gameplay spec (MVP)

### 6.1 Core loop

1. A scene shows a themed environment (original sci-fi/industrial setting).
2. Enemies appear at spawn points with a short telegraph, then attack, either with a telegraphed hit after a delay or with a projectile the player can shoot down, as set per enemy in JSON. If the player does not stop the attack in time, the player loses health.
3. The player shoots enemies. Hits are determined from the laser strike position after zero offset is applied.
4. The magazine holds a limited number of rounds. When empty (or low), the player must reload.
5. Scoring rewards accuracy, speed and combos; misses and no-shoot targets cost points or health.
6. A level ends when waves are cleared or health reaches zero. End screen shows score, accuracy, average reaction time and best shot group.

### 6.2 Game entities

- **Enemy:** hit zones (body, weak point for bonus), health points, attack timer, animation states (spawn, idle, attack, hit, die).
- **No-shoot target (friendly/civilian):** shooting it costs score and health. Optional per level.
- **Pickup:** shoot to collect health, weapons, grenades or shield/armor (see 6.7).
- **Cover/obstacles:** optional, block some hit zones.

* **Boss:** optional per level in JSON. A large actor with a health pool and weak points defined as hit zones.

### 6.3 Magazine and ammo rules

- Magazine capacity (range 1-30) and reload time are part of the level: a level's `rules.player` sets them, else the pack's `rules.json`, else the engine defaults (15 rounds, 0.6 s). They are not player settings, and gun profiles carry no magazine size. The editor sets them in the level's settings.
- Each detected strike outside a reload spot consumes one round if the magazine is not empty.
- At zero rounds, strikes do nothing except trigger an EMPTY indicator and click sound; the laser still fires physically, so the game must ignore it.
- Option: allow tactical reload (shooting the reload spot with rounds remaining). Default on.

### 6.4 Reload system

Design principle: reload is a pluggable input source. The game consumes a single event, RELOAD\_REQUESTED, and does not care where it came from.

**Phase 1 - On-screen reload spot (MVP)**

- One persistent HUD target per player, labeled RELOAD, tucked into the corner so it covers little of the picture: 9% of screen height and 8.5% of screen width (half the post-zero shootable-control size in 10.1, since the player aims for it deliberately; size and corner are fixed). The grenade button, when the pack has grenades, is the same size in the bottom-left corner. In two-player color mode, player 1 (red) defaults to the bottom-left corner and player 2 (green) to the bottom-right, and each spot responds only to its own laser color. In split-screen mode the spots sit in the bottom corner of each player's half, and a strike counts for the player who owns that half. In one-player mode a single spot sits bottom-right.
- A strike inside the spot starts a reload animation and sound (from the level or pack rules, default 0.6 s). Enemies keep attacking during reload, so reload timing matters.
- Strikes in the reload spot never count as misses and never consume ammo.
- The spot pulses when the magazine is empty or low.
- The spot's rectangle is excluded from game hit-testing.
- **Status bar (proposal):** a pack with `hud: status_bar` in its manifest draws the HUD as a paneled bar under the picture instead (grenades, health, arms, a face, armor, ammo: grenades bottom left and ammo bottom right, as with the spots), and the picture shrinks to leave room for it. The bar is 0.09 of the picture's height, the same as the spots, so on a 16:9 screen the picture keeps 92% of the width (it was 0.16, and 86%, before 2026-12-30). Its ammo panel is the reload spot and its grenade panel the grenade button, so the picture has no spots in it; the rest of the bar does nothing when shot. Score, timers, messages and EMPTY stay over the picture.

**Phase 2 - Physical reload card (dropped)**

Not planned: the on-screen reload spot (and the status bar's ammo panel) stays the only reload. The idea is kept below for reference.

- A printed card (provided as a downloadable PDF with a high-contrast border and ID pattern) placed anywhere in the camera's view but outside the game screen, for example beside the TV. This mirrors the off-screen reload used by many arcade light-gun games.
- Setup step: the app finds the card in the camera frame (automatic border detection, with manual corner drag as fallback) and stores its region in camera coordinates.
- A laser strike inside that region raises RELOAD\_REQUESTED. Because it lies outside the screen mapping, the detector reports raw camera coordinates and the reload module hit-tests them.
- The card region is re-verified at session start; warn if it moved.

**Later ideas:** audio cue (mic detects a click or clap), tap on phone, keyboard/gamepad button, trigger device events.

### 6.5 Scoring and stats

- Base points per hit, bonus for weak points, time bonus for fast kills, combo multiplier for consecutive hits, penalties for misses, no-shoot hits and damage taken.
- Per-session stats: shots, hits, accuracy, reaction time per target, split times, group spread at calibration, reloads and average reload time.
- Local storage only in MVP. High scores stay on the device, and two-player scores are kept per player (see 6.7.1).

### 6.5.1 Score scheme (proposed starting values)

All numbers are defaults for Normal difficulty. Each can be overridden in a pack's score rules block, per level and per difficulty, so creators can tune them. Playtests will adjust them.

**Points per kill**

- Each actor type has a base value in JSON. Suggested defaults: grunt 100, fast or flying enemy 150, heavy enemy 250, boss 2,000.
- Zone multiplier on the killing shot: body x1, weak point x2.
- Speed bonus: base x 0.5 x (1 - kill time / attack delay), only if the enemy dies before it attacks. Kill time runs from when the enemy becomes shootable.
- Shooting down a projectile: 50 points.
- Grenade: each enemy killed scores 75% of its base value with no zone multiplier. A grenade adds one combo step, not one per enemy.
- Collecting a pickup: 100 points.

**Combo multiplier**

- Counts consecutive hits: x1 for 0-4, x1.5 at 5, x2 at 10, x3 at 20, x4 at 40 (cap).
- Applies to kill points, speed bonus and projectile points.
- Resets on a miss (a strike that hits nothing), a friendly hit, or taking damage. Strikes on a reload spot or menu button, and shots at an empty magazine, do not reset it.

**Penalties**

- Shooting a friendly target: -500 points, damage to the player and a combo reset.
- Misses cost no points directly. They lower accuracy and reset the combo.
- Score never goes below 0.

**End-of-level bonuses**

- Accuracy bonus: 5,000 x accuracy squared, where accuracy = hits / shots fired. Strikes on reload spots and menu buttons, and shots at an empty magazine, are not counted as shots fired. Examples: 50% gives 1,250; 85% gives about 3,613; 95% gives about 4,513.
- Time bonus: rail levels have a fixed length, so speed is rewarded per kill (speed bonus above). Scenes flagged hold-until-clear in JSON also give a clear-time bonus: 1,000 x (1 - clear time / par time), floor 0.
- Flawless bonus: 2,000 if no damage was taken in the level.
- Health bonus: 10 points per remaining health point (up to 1,000 with a 100-point health bar).
- Friendlies saved: 250 per friendly target left alive.

**Difficulty**

- Easy x0.75, Normal x1.0, Hard x1.5, applied to all points and bonuses.

**Checkpoints and restarts**

- The start of every scene is a checkpoint, and a level can add its own checkpoint events within a scene. Going down plays again from the last one: normally the start of the scene where it happened. A survival run ends instead.
- What was placed in the world and dealt with before the checkpoint stays dealt with.
- A quota missed at the end of the level goes back to the level's last checkpoint event, or its start, since the start of the last scene cannot make up targets missed before it.
- Restarting from a checkpoint restores the score saved at that checkpoint, so replaying a section cannot farm points.
- Each restart cuts the level's end-of-level bonuses by 25%, down to 0.

**Ranks and high scores**

- Each level has a par score in JSON. Rank S at 100% of par or more, A at 80%, B at 60%, C at 40%, D below.
- Local high scores are kept per pack, string, difficulty and player. Both two-player modes keep separate scores per player.

**Worked example**

A grunt (base 100) is killed with a weak-point shot 0.6 s after it becomes shootable, with a 1.5 s attack delay, at a combo of 10. Kill points: 100 x 2 = 200. Speed bonus: 100 x 0.5 x (1 - 0.6 / 1.5) = 30. Total 230, times the x2 combo = 460 points.

### 6.6 Modes

- **Arcade Campaign (MVP):** 3 short levels to prove the loop.
- **Zero Check / Range mode (MVP):** a static target for checking zero any time, plus a freeplay shot-group display. It is opened from the Calibration menu and from the re-zero prompts.
- **Later:** endless survival waves, timed drills (draw and shoot, dot-torture style), alternating-turn two-player.

### 6.7 Rail-shooter design decisions

Decisions made so far and what each means for the build.

- **Look and performance:** 2D layered scenes with a camera path and depth-scaled sprites, with optional video backgrounds. Rendering sits behind an interface so a 3D renderer can be added later. Priority is smooth frames and spare CPU for laser tracking, so detection runs in a worker and the renderer has a quality setting that degrades gracefully.
- **Level flow:** levels are grouped into strings (campaigns). A string can be linear, branching, or a mix, defined in JSON.
- **Players:** one or two players, in one of two modes (see 6.7.1). Players share one camera and one screen mapping.
- **Enemy attacks:** set per enemy in JSON: a telegraphed attack that hits after a delay, a projectile the player can shoot down, or both.
- **Failure model:** a health bar with checkpoints defined in the level JSON. In one-player mode a failed player restarts from the last checkpoint; in two-player see 6.7.2.
- **Content:** hosted level packs plus user-supplied packs. First hosted pack uses free/CC0 assets and AI-generated assets, with a license and attribution entry for every asset.
- **Originality:** gameplay mechanics may follow arcade rail shooters, but art, audio, names and characters are original or properly licensed; nothing imitates Area 51's assets.

* **Two-player health:** each player has a separate health bar in both two-player modes.
* **Scoring:** local high scores only, stored on the device. No online leaderboards in the plan for now.
* **Frame rate:** adaptive. The game targets 60 fps but lowers its frame rate or render quality whenever laser tracking needs the headroom. Detection always has priority over rendering.

- **Friendly targets:** optional, switched on per level in JSON (civilians or hostages that cost score and health if shot).
- **Pickups:** health, weapons, grenades and shield/armor. The physical gun never changes, so a weapon pickup changes the game's response to each strike: a mix of hit area (such as shotgun spread), damage and ammo effects, defined per weapon in JSON. A grenade is used by shooting the grenade icon on the HUD to arm it, then shooting where it should land. Shooting the icon again puts it away, but not within half a second of arming or putting it away: one laser shot can be seen twice, which put the grenade straight away again. The armed icon is steady, not blinking, since it is where the laser just hit.
- **Difficulty:** Easy, Normal and Hard presets scale enemy timers and damage.

* **Bosses:** optional, switched on per level in JSON, with weak points defined as hit zones.

- **Menus:** every menu works both by shooting on-screen buttons and by touch or keyboard on the phone or computer.
- **Animation format:** sprite sheets (PNG plus JSON) plus simple particle effects in v1. Alpha video clips and skeletal animation are later options, so the actor schema keeps the animation source type as a field.
- **Pack size:** hosted packs aim for about 50 MB, counting the pack's own files and the core items it uses (what the game loads and a shared zip holds), not the whole core library. The pack validator, and the editor as you type, warn when a pack goes over.

* **Audio:** packs carry sound effects and music. Music is a Standard MIDI File, played by the game's own General MIDI synth (oscillator patches per instrument family and a drum kit worked out in code, no samples), so a song is a few tens of kilobytes and a pack needs nothing but its own files. Each level names its song; it loops through the level, pauses with the game (also when the page is hidden) and stops at the end. Songs sit about 10 dB under the sound effects. Music can be turned off on the level picker (Options), kept per device. Voice lines are for later.
* **Two-player reload:** both two-player modes have two reload spots, one per player, each in its own screen corner.
* **Hosting:** not decided yet. The app and hosted packs are static files, so any static host works.

### 6.7.1 Two-player modes

There are two modes. A pack can declare which ones it supports, and the player picks the mode when starting a game.

**Color mode (red and green lasers)**

- One player uses a red laser and the other a green laser. The detector attributes each strike by hue, so both can fire at the same time.
- Each player has their own magazine, reload spot, health bar, score, combo and zero profile.
- Designed in from the start but not testable until a green laser is available. It is offered only when both colors have a working profile.

**Split-screen mode (matching lasers, for example two red)**

- The screen is split into a left half and a right half, one per player. A strike is attributed to a player by where it lands, so matching lasers work. Each player has their own magazine, reload spot, health bar, score, combo and zero.
- Each player's reload spot sits in the bottom corner of their own half. A pickup goes to the player who shoots it.
- Zero: each player fires the 5-shot zero at a target in their own half, from their own standing position. A strike in a half uses that half's owner's zero, so no zero is shared or averaged.
- Always available, and the two-player mode that works with the two lasers owned now. Zones are exactly the left half and the right half.

Attribution at the divider: there is no neutral strip. The zones are exactly the left half (x below 0.5, player 1) and the right half (x 0.5 and above, player 2). A strike belongs to the player whose half it lands in, judged on the raw strike before correction. That player's zero is then applied and the corrected point is kept inside the same half. Most aiming error is vertical, so horizontal error across the divider stays small. The level itself is one shared scene (see the scene rules below).

**Scene rules in split-screen mode**

- Both players see one shared scene with one camera path.
- An enemy belongs to the half that currently contains its center point, and that can change as it moves. Damage goes to the player who owns the enemy at the moment its attack lands, and kill points go to the player who owns it at the moment it dies. Strikes are still attributed by where they land, so each strike uses the zero of that half's player.
- Enemies can cross the divider. Ownership switches the moment an enemy's center crosses the exact middle of the screen.
- A boss or other large actor can be marked shared. Either player can hit it, and score is credited per player.
- Friendly targets and pickups follow the same rule: they belong to the half that currently contains them.
- Levels declare which player modes they support. A level meant for split-screen places spawns in both halves. Decided: no automatic mirroring; events marked for two players only (`players: 2`) add extras by hand, and `players: 1` leaves an event out of a two-player game. The level schema's `mirror_spawns` flag is unused. Each player gets their own pickups: a pickup on one half has a two-player copy on the other, and one across the middle is for one player only with a two-player one on each half (the pack check warns, `pickup/no-two-player`).

### 6.7.2 When a player is down (two-player)

This applies to both two-player modes. Values marked (proposal) are starting choices.

- A player at zero health is down. They wait; they do not restart yet.
- The surviving player can shoot the whole play area. In split-screen the screen is no longer divided: every strike counts for the survivor and uses the survivor's zero, whichever half it lands in. In color mode the survivor already shoots anywhere, and only the partner's controls become inactive.
- Every enemy now targets the survivor. Damage lands on the survivor and kill points go to the survivor, including enemies in the downed player's half.
- The downed player's HUD shows DOWN and a waiting message, and their grenade and reload buttons are hidden. The survivor's HUD is unchanged, and a banner tells them they can shoot the whole screen.
- If the survivor clears the current wave (a hold until clear), reaches a checkpoint event, or moves on to a new scene, the downed player returns with full health and a full magazine, and the normal zones return.
- If the survivor also reaches zero health, both players are down and the level restarts from the last checkpoint with full health.
- The downed player keeps the score they earned and takes no other penalty.
- Open: whether a downed player can be revived earlier, for example by a pickup.

### 6.8 Level, pack and modding system

The game is a data-driven engine. Everything a creator changes lives in JSON plus asset files, so a future visual editor reads and writes the same files.

**Terms**

- **Pack:** a folder or zip holding a manifest, assets, actor definitions, levels and strings.
- **Core library:** the game's own assets and actors, kept once and usable by every pack (below).
- **String:** the campaign graph that links levels, linear or branching.
- **Level:** an ordered list of scenes.
- **Scene:** background layers, a camera path and a timeline of events.
- **Actor:** an enemy, civilian or pickup type with sprite, health, hit zones and behavior.

**Rules**

- Packs are data only in v1: no executable code. This keeps user packs safe to load and portable. Sandboxed scripting is a later decision.
- Every file carries a schema version and is validated on load, with readable error messages and a pack test mode.
- Positions use normalized scene units, so levels are resolution independent. Hit zones are shapes relative to the sprite, such as head and body.
- Branching uses a choice event (shoot one of several on-screen targets) or conditions such as score or health.
- The manifest holds pack id, name, version, author, schema version, content tags and a license and attribution entry per asset.
- Hosted packs are listed in a static index and cached offline. User packs are loaded from a file or URL and stored locally in the browser. They are not uploaded anywhere.

**The core library**

The game's own art and gameplay pieces are kept once, in the core library (`packs/core`), and every pack can use them: built-in packs, and custom packs made in the editor, without adding them again. Core is laid out like a pack: actors, sprite sheets and their pictures, background and texture images, 3D models, sounds, songs, pickups (`pickups.json`), weapons (`weapons.json`), sound effects (`assets/audio.json`) and particle effects (`assets/particles.json`), with a manifest whose assets list credits each file. It is never played on its own, and is not listed among the packs. Checked on its own, the validator knows it by its id (`core`): its manifest's strings list only fills the required field, so no string of levels is needed, and it has no pack size limit, as a pack's size counts only the core items that pack uses.

- A pack uses a core item by naming its id where it would name one of its own (an actor in a spawn event, a sheet in a barrier, a pickup, a sound) or a core file by its path (a background image). Loading a pack merges in the core items it names, and what those name in turn, with their credits (`withCore` in the schema package); the result is an ordinary pack, checked and played as before.
- The pack's own item of the same kind and id, or its own file at the same path, wins, for that pack only: a pack can change any core item by keeping its own copy. Relay Station keeps its own Freedoom barrel, shotgun and grenade this way, and Range Day its own steel plate.
- The play page fetches only the core files a pack uses (each once per visit; 3D models only for world levels while the 3D actors option is on: the player's choice for the pack, else the manifest's `actors_3d`, true unless given). A pack kept on the device (My packs) is kept with the core items it uses, so it opens offline.
- The editor offers every core item beside the pack's own (actors and pickups in the palette, sheets for barriers, images for backgrounds and textures, songs), and saves only the pack's own files. Filter chips over the palette show only what has the tag picked, one chip at a time (clicking a chip turns the others off; clicking it again shows everything): tags worked out from each actor or pickup (enemy, boss, don't shoot, target, object, pickup, barrier, exploder, flying, walking, attacks, projectiles, drops items, what a pickup gives, 3D) and any `tags` its own file adds (the valve's "switch"). The 3D models page has the same chips. With **3D models** ticked under the picture, a world level's spawns and pickups that have models are drawn as those models in the set, as the game draws them with 3D actors on; events still to come stay faint sprites. The box starts as the pack's `actors_3d` says (on unless it says otherwise), as the game's 3D actors option does; ticking or unticking it is remembered in the browser for that pack. Changing a core song's settings gives the pack its own copy. Download for sharing writes a zip with the core items the pack uses, which works on its own in any copy of the game.
- **Rules…** in the editor edits rules.json (or the open level's `rules`): player, score, combo steps, ranks, difficulty and match; and the pack's own weapons.json (weapons, and the grenade) and assets/particles.json (presets, with a preview). A core weapon or effect changed there becomes the pack's own copy. With these, New pack, Pack, Campaigns, Add file, and the actor and pickup dialog, a pack is made without editing JSON. Rules… also has a Sounds tab (a sound's file, volume and other takes, with a play button), and Pack… lists the pack's own files with their credits, to change or remove. In Campaigns…, when a campaign is a plain run of levels, ↑ and ↓ change its play order and the steps are linked again; in a campaign that branches they change only the game's numbered level list.
- **New pack…**, **Pack…** and **Campaigns…** in the editor make a pack (manifest, a campaign, and a first level), edit the manifest's own settings, and edit the campaigns (steps, ways on and their conditions, with conditioned ways kept before the plain one). New levels join a campaign, and renaming or deleting a level changes its campaigns to match. A level's about, modes and mirror_spawns are in its inspector. Saving a pack not opened from a folder asks for one (Chrome and Edge).
- **Add file…** in the editor adds a designer's own pictures, sounds and 3D models: each goes in its folder under `assets/`, is listed in the manifest's `assets` with the credit given (author, license, origin, source), and a sound gets an id in `assets/audio.json`. A file at a core path replaces core's for that pack only. Pictures with more than 0.5% strong red or green (the pack check's color rule) are flagged.
- **Actors and pickups…** (New actor) in the editor makes an actor and its sprite sheet: from a 3D model (each clip rendered at its chosen fps, a frame every 1/fps from its start to its end, by an orthographic front camera over the model's `view` under the built-in sheets' lights; the picture saved as `assets/sheets/<id>.png` with the model's credit, animations named as the clips) or from a picture of frames (a grid and each role's frames). Hit zones are drawn on the frame. It writes `assets/sheets/<id>-sheet.json` and `actors/<id>.json` (kind, sprite height and anchor, animations by role, health, points, zones, movement, a telegraph attack for enemies and bosses, and the model). The same dialog (**Actors…**, or **Edit…** beside a spawn's actor) edits an existing actor: it changes only the fields it shows and keeps the rest of the actor and sheet; a sheet listing its frames one by one is left as it is. Editing a core actor writes the pack's own copy, and only files that changed are written. Other actors that share the sheet are named before the change. The dialog also edits pose zones (crouch_zones, and pose_zones by role), a 3D model for a sheet made from a picture, and under More settings every other actor field: sounds, effects, the attack's type, projectile, warning sound, repeat and accuracy factors, movement speed, die_fall, explode, drops, difficulty, shared, depth_scale and tags. A pickup's effect is in it too.
- The same dialog makes or edits a pickup (its picker lists actors and pickups, and new ones; a pickup event's **Edit…** opens it): type, value or weapon, height, lifetime, points, collect sound, a 3D model, and its sprite as an animation of an existing sheet or a new sheet from a picture of frames or a model's clip. The entry goes in the pack's own `pickups.json` in place of one of the same id, keeping fields the dialog does not show; a core pickup becomes the pack's copy.
- `packages/art/core.py` moves art written into a pack folder into core: new items move, items the same as core's are taken out of the pack, and items that differ stay in the pack as its own (with `--update`, they replace core's).

**What the schema must cover**

- Scenes: background layers, camera path, timeline events (spawn, checkpoint, choice, friendly target, pickup, boss).
- Actors: sprite sheet animation, health, attack type (telegraph, projectile or both), hit zones, sound effects.
- Weapons and grenades: hit area, damage and ammo effects.
- Difficulty: how the Easy, Normal and Hard presets scale timers and damage.
- Strings: the level graph with linear and branching links and conditions.
- Manifest: pack metadata, sound effects list, and license and attribution per asset.

* Player modes: which of one-player, color and split-screen a level supports, split-screen spawn positions and the optional mirroring flag. Ownership follows an actor's position, not a fixed field.

Illustrative level sketch (the real schema is still to be designed):

```json
{
  "schema": 1,
  "id": "demo-level-1",
  "scenes": [{
    "background": [{"image": "far.png", "depth": 1.0}, {"image": "near.png", "depth": 0.4}],
    "camera": [{"t": 0, "x": 0.0, "y": 0.5, "zoom": 1.0}, {"t": 8, "x": 0.6, "y": 0.5, "zoom": 1.2}],
    "events": [
      {"t": 2.0, "spawn": "grunt", "at": [0.3, 0.6], "depth": 0.5},
      {"t": 5.0, "checkpoint": "cp1"},
      {"t": 8.0, "choice": {"left_door": "scene-2a", "right_door": "scene-2b"}}
    ]
  }],
  "actors": {
    "grunt": {"sprite": "grunt.png", "health": 2,
      "attack": {"type": "telegraph", "delay": 1.5, "damage": 10},
      "zones": [{"name": "head", "shape": "ellipse", "multiplier": 2}]}
  }
}
```

### 6.9 Two-player balance score

Events can be for one number of players only (`players`: 1 or 2, README "Two players"); extras for a split screen are placed by hand, not mirrored automatically, and the score counts them. It also warns about a pickup across the middle in the scene it appears in (either player could take it). Built: the editor's **Score balance** and `pnpm balance` (README, "Two players"). As built, a wait only a player could end is ended after 5 s, an enemy that crosses the divider counts for each half by its time there, idle gaps get 3 s added to each half before comparing, the score is the lowest of the three difficulties, and the feasibility check covers scenes that end on their own. Color mode's feasibility result waits for color mode. Also built: a score per scene, one player's layout scored the same way, targets for our levels (two players: 99 a level, 95 a scene; one player's layout 85), and `pnpm balance-layout`, which writes the pairing and two-player copies into the level JSON (README, "Balance score"). Damage potential is the expected damage (damage times chance to hit).

The level editor evaluates every level and gives it a two-player balance score from 0 to 100. The same analyzer runs in the pack validator, so it works on hand-written JSON before the visual editor exists, and hosted packs can show the score as a badge.

**How it works**

- The analyzer replays the level timeline without a player, for each difficulty preset, and follows every actor's path. It splits each metric between the two halves using the ownership rule in 6.7.1 (the half containing an actor's center). Time spent straddling the divider is counted by where the center is.
- For each metric it compares the two halves as a ratio: the smaller value divided by the larger, so 1.0 is perfectly even.
- The score is the weighted sum of those ratios, times 100.

**Metrics and starting weights (to be tuned in playtests)**

- Threat time: total seconds that live enemies spend in each half. Weight 20.
- Potential points: total base points of enemies, friendlies saved and pickups in each half. Weight 20.
- Damage potential: total damage of attacks that would land in each half if left alone. Weight 20.
- Peak load: the highest number of enemies alive in a half at once. Weight 15.
- Ammo and reload demand: rounds needed to clear each half's enemies compared with the magazine, giving the number of reloads and how many seconds each player spends reloading. Weight 10.
- Idle gaps: the longest stretch with no targets in a half (the ratio of the two halves' longest gaps). Weight 10.
- Pickup and friendly spread: how evenly they are shared. Weight 5.

**Output**

- The score with a band: 85 and above balanced, 70 to 84 slight skew, below 70 unbalanced.
- Per-metric breakdown and plain-language warnings, for example: the left half takes 64% of the damage in scene 3.
- A timeline chart of target density per half, so the creator sees where the load shifts.
- Suggestions: mirror a spawn, move a spawn toward the divider, or add a pickup to the quieter half.
- A feasibility check for each half: enough ammo supply and reload time to clear its enemies at the chosen difficulty.

**Mode notes**

- Split-screen mode uses the half-by-half comparison above.
- Color mode shares one playfield and either player can shoot anything, so the analyzer instead checks total workload against two players' combined ammo and reload capacity, and reports it as a feasibility result rather than a balance score.
- Shared bosses are split by where each part of the actor sits over time.

**Limits**

- It is a static estimate for equally skilled players and cannot judge how skill differs between two people. A handicap option (for example, extra health for one player) is a later idea.
- Authors cannot set the score by hand. The validator computes it from the level.

### 6.10 JSON schema outline (draft for review)

This is a field-level outline. After review it becomes the full schema, written as JSON Schema files the validator and the future editor both use.

**Pack layout**

```
my-pack/
  manifest.json
  rules.json
  weapons.json
  pickups.json
  actors/      one file per actor
  levels/      one file per level
  strings/     one file per campaign
  assets/      images, sheets, audio
```

**Conventions (all files)**

- Every file has a schema version (integer) and an id (lowercase letters, digits, hyphens and underscores, unique in the pack). Other files refer to things by id.
- Positions: x from 0 (left) to 1 (right) across the scene, y from 0 (top) to 1 (bottom). Depth from 0 (near) to 1 (far). Sizes are a fraction of scene height. Times are seconds from the start of the scene. Angles are degrees. Colors are hex.
- Player-facing text lives in text fields keyed by id so translation can be added later.
- Unknown fields are ignored with a warning, so newer packs still load on older engines where possible.
- Limits: caps on events per scene and on file sizes, and a warning above about 50 MB per pack.

**manifest.json**

- id, name, version, author, description, tags, preview image, minimum engine version.
- Supported player modes: one-player, color, split-screen.
- Entry strings (the campaigns a player can start).
- Asset list: for each file, its license, author, source and required attribution text.

**Assets**

- Images (PNG or WebP) for backgrounds and icons.
- Sprite sheets: image, frame rectangles or a grid, and named animations (frames, frames per second, loop).
- Sound effects: an id map to audio files with volume and optional variations. Particle effects: simple presets (hit sparks, smoke, explosion) with sprite, count, lifetime, speed and fade, referenced by actors, weapons and events.

**actors/\*.json** (enemy, friendly, boss, projectile)

- kind, sprite (sheet, anchor point, base height, depth scaling), and which animation plays in each state: spawn, idle, attack, hit, die, and moving (by direction: left, right, toward or away from the camera).
- health, base points, and whether the actor is shared between players (for bosses).
- Hit zones: name, shape (ellipse, rectangle or polygon), position and size relative to the sprite, damage multiplier, score multiplier.
- Attack: type (telegraph, projectile or both), delay, damage, telegraph sound, and for projectiles the projectile actor, speed, damage and health.
- Default movement and sounds (spawn, hit, die). Optional per-difficulty overrides.

**weapons.json and pickups.json**

- Weapon: id, name, icon, hit radius, damage multiplier, pellet count, ammo effect (magazine bonus or free rounds), and duration in seconds or rounds.
- Grenade: count, blast radius, damage, score multiplier, arming sound.
- Pickup: id, type (health, armor, weapon, grenade, score), value, weapon id if any, sprite, lifetime, points.

**rules.json** (pack defaults, overridable per level)

- Player: starting health, maximum armor, magazine size, reload time.
- Score rules: kill points, zone multipliers, speed bonus, combo steps, penalties, end-of-level bonuses, rank thresholds (the values in 6.5.1).
- Difficulty presets: Easy, Normal and Hard with timer, damage, score, accuracy and path speed multipliers.
- Split-screen: nothing to set in v1; zones are exactly the left and right halves.

**levels/\*.json**

- id, name, supported player modes, par time, par score, ordered list of scenes.
- Scene: background layers (image, depth, scroll rate), camera path (time, x, y, zoom, easing), duration or hold-until-clear (the camera pauses until the scene is cleared, with an optional maximum hold time), and a list of timed events.
- Event types: spawn (actor, position, depth, optional movement path), move, friendly, pickup, checkpoint, choice (targets with destinations, timeout, default; in two-player the first valid strike wins), hold, boss, sound, message banner, end scene.
- Movement path: points of time, x, y and depth with easing.
- Split-screen options: optional spawn mirroring flag.

**strings/\*.json** (campaigns)

- id, name, start node, and nodes. A node names a level and a list of next links with conditions.
- Conditions: score at least, health at least, a flag set earlier, or which choice target was shot.
- End nodes.

**Validation checks**

- All references resolve, every level is reachable, branches cannot loop forever without an exit, event times fall inside the scene, hit zones are valid shapes.
- Every asset has license and attribution fields; sizes and counts are within limits.
- The two-player balance score (6.9) is computed and reported.

**Decisions for the full schema**

- Choice events in two-player: the first valid strike on a choice target wins.
- Magazine size: the pack's setting wins. The gun profile's value is used only when the pack sets none.
- Hold-until-clear scenes: the camera pauses until every enemy in the scene is cleared. A scene may set an optional maximum hold time after which the camera moves on, so an idle player cannot stall the level (proposal). A hold until clear may also set a linger: when enemies are cleared but pickups are still on screen, the scene waits up to that many seconds for them to be taken before moving on. It is per hold, so a designer uses it where they want it.
- Animation in v1: sprite sheets plus simple particle effects defined in the pack, for example hit sparks and explosions.

### 6.11 Full JSON schema (v1 draft)

This section defines every field. Formal JSON Schema files are generated from it. Notation: req means required; everything else is optional with the default shown. Values marked (proposal) are starting values to tune in playtests.

Changes from the outline in 6.10: friendly targets and bosses are not separate event types; they are spawn events of actors whose kind is friendly or boss. Sprite sheets, audio and particles each live in their own file under assets/.

#### 6.11.1 Common types

| Type | Definition |
| --- | --- |
| id | String, 1 to 48 characters: lowercase letters, digits, hyphen, underscore. Unique within its kind in the pack. The editor turns capitals lowercase and any other character (a space, say) into an underscore as it is typed. |
| ref | An id that must resolve to an object defined in the pack. |
| vec2 | \[x, y\]. Scene positions use 0 to 1; values from -0.5 to 1.5 are allowed for off-screen spawns. |
| depth | Number 0 (near) to 1 (far). Default 0.5. |
| time | Seconds, number 0 or more. |
| easing | linear, ease-in, ease-out or ease-in-out. Default linear. |
| color | String #RRGGBB or #RRGGBBAA. |
| file | Path relative to the pack folder. No parent folders. Extensions: png, webp, jpg, ogg, mp3, wav, json. |
| text | String of up to 120 characters. Keyed translation is a later addition. |

Every file starts with schema (integer, req, value 1). Every object file also has id (id, req).

#### 6.11.2 manifest.json

| Field | Type | Notes |
| --- | --- | --- |
| schema, id | int, id | req |
| name | string | req, up to 60 characters |
| version | string | req, semantic version such as 1.0.0 |
| author | string | req |
| description | string | up to 500 characters |
| tags | list of string | for example sci-fi, cops |
| engine\_min | string | req, minimum engine version |
| modes | list of one, color, split | req, at least one |
| strings | list of ref | req, at least one entry campaign |
| preview | file | image shown in the pack browser. Also optional: changes (string, up to 500 characters, shown on the update screen) (proposal) |
| hud | overlay or status\_bar, default overlay | how the HUD is drawn: over the picture, or as a status bar under it whose ammo and grenade panels are the buttons (see 6.4) |
| status\_bar | {panels, colors, face} | optional: how the status bar looks. panels: up to 8, left to right, each {type (ammo, grenade, health, armor, arms, face, score, timer), width (against the others, default 1), label}; colors: digits, digits\_low, label, plate, well, accent; face: {sheet} with animations healthy and any of hurt, low, pain, grin, dead. See the README |
| assets | list of AssetEntry | req |

AssetEntry fields: file (req), license (req, an SPDX identifier such as CC0-1.0, or custom), author (req), source (URL), attribution (text to show in credits), origin (human, ai or unknown; default unknown). Every image and audio file in assets/ must have an entry. AI-generated assets are marked origin ai and the credits screen shows it.

#### 6.11.3 Asset files

**Sprite sheet (assets/sheets/\*.json)**

- image (file, req).
- Frames: either grid {cols, rows, frame\_w, frame\_h} in pixels, or frames, a list of {x, y, w, h}.
- animations: map from animation name to {frames (list of int, req), fps (default 12), loop (default false)}.

**Audio (assets/audio.json)**

- sfx: map from id to {file (req), volume (0 to 1, default 1), variations (list of file; one is picked at random)}.
- music: map from id to {file (req, .mid), volume (0 to 1, default 1), start (s, default 0: where play starts and loops back to, to skip an intro), title, author}. A level plays one with its music field.

**Particles (assets/particles.json)**

- presets: map from id to {image or sheet (one req), count (int), lifetime (time), speed \[min, max\], angle \[min, max\] in degrees, gravity (number, default 0), scale \[start, end\], fade (bool, default true), additive (bool, default false)}.

#### 6.11.4 actors/\*.json

| Field | Type | Notes |
| --- | --- | --- |
| kind | enemy, friendly, boss, target, projectile, object | req; a target is shot for score and never attacks (paper and steel in practical shooting): every hit scores points × the zone's score\_mult, and it counts toward clearing the scene. An object is a thing in the scene that can be shot (an explosive barrel): it never attacks or escapes, does not count toward clearing the scene, and scores its points when destroyed, not as a kill |
| name | string |  |
| sprite | {sheet (ref, req), anchor (vec2, default \[0.5, 1\]), height (number, req, fraction of scene height at depth 0.5), depth\_scale (default 1; 0 means no size change with depth)} | req |
| animations | map of idle (req), spawn, attack, hit, die, crouch, rise, sink, move, move_left, move_right, move_toward, move_away, flee to animation names in the sheet. While an actor moves along a path it shows the animation for its direction, else move, else idle. Behind cover, rise plays as it stands up to shoot and sink as it crouches back down | req |
| health | int, 1 or more | req; for a projectile, the hits needed to shoot it down |
| points | int, default 0 | base score |
| shared | bool, default false | bosses and large actors hit by either player in split-screen |
| zones | list of Zone | req, at least one |
| attack | Attack | req for enemy and boss; not used by friendly or target |
| movement | {type (none, walk, run, fly, custom; default none), speed (number)} | default behavior; event paths override it |
| sounds | {spawn, hit, die, escape} sfx refs |  |
| die\_fall | {pause (s, default 0.35), speed (picture heights per second, default 1.6)} | optional: when killed it stops, hangs for pause, then drops off the picture (birds, clays). A scene waits for it to fall away |
| effects | {hit, die} particle refs |  |
| explode | {radius (req, in the actor's own sprite heights on screen), radius\_m (meters), damage (req), delay (s, default 0.15), score\_mult (default 1), effect (particle ref), sfx (sfx ref)} | optional: it explodes when it dies, shot or caught in another blast. The blast comes from the middle of its first zone. In a 3D world level it hurts every actor whose body is within radius\_m meters all round, nearer and farther as well as to the sides (without radius\_m, radius converted at depth 0.5). In a flat level it hurts every actor whose box is within radius on screen and within 0.2 of its depth. Walls, props (columns, crates, a lift's walls) and blocking barriers stop it: an actor is spared when every line from the blast to its body (its nearest point, middle and top) is stopped, so one half behind a low crate is still caught over the top. In a flat level a blocking barrier in front of an actor, covering its middle, shields it from a blast in front of the barrier. Shooting a friendly that way is the usual penalty. Another actor that explodes goes off in turn. What it kills scores points × score\_mult, labeled blast. The player is not hurt |
| difficulty | map of easy, normal, hard to {health\_mult, delay\_mult, damage\_mult, accuracy\_mult, speed\_mult} | optional per-actor overrides; speed\_mult multiplies how fast it goes along its path, over the rules' own |

Zone: name (string), shape (ellipse, rect or polygon), box \[center x, center y, width, height\] relative to the sprite for ellipse and rect, points (list of vec2) for polygon, damage\_mult (default 1), score\_mult (default 1), weak (bool, default false), points\_down (int; points down for a hit here, for time-plus match scoring). Zones are tested in order; the first hit counts.

Attack: type (telegraph, projectile or both; req), delay (time, req, seconds from becoming shootable until the attack lands), damage (number, req), telegraph\_sfx (ref), repeat (time; if set, the attack repeats at this interval), projectile ({actor (ref, req), speed (number, req, in depth units per second toward the viewer)}, req when type is projectile or both), accuracy (0 to 1, default 1; the chance an attack or its projectile hits the player), moving\_accuracy (0 to 1, default 0.5; accuracy is multiplied by this when the actor attacks while moving along a path), crouch\_accuracy (default 1.2; the multiplier when it attacks from a crouched stop). Difficulty presets and an actor's difficulty overrides may set accuracy\_mult; the chance is capped at 1.

Projectile actors use kind projectile with health and points (default 50 (proposal)) for shooting one down. The damage on impact comes from the attack that fired the projectile.

#### 6.11.5 weapons.json, pickups.json

**Weapon** (list under weapons): id, name, icon (file), hit\_radius (fraction of scene height, default 0.02), damage\_mult (default 1), pellets (int, default 1), pellet\_spread (default 0), magazine\_bonus (int, default 0), free\_rounds (int, default 0), duration\_seconds or duration\_rounds (at least one req), fire\_sfx, hit\_effect, blast ({radius (share of the picture height, flat levels), radius\_m (meters all round, world levels; without it, radius at depth 0.5), damage, score\_mult (default 1), effect, sfx}: a launcher, each round bursting where it lands 0.12 s after the shot (in a world level, on the first actor, prop, barrier or wall in its way, else the ground) and hurting every actor in reach besides what the round itself does, stopped by walls, props and barriers as an actor's explode is; a round that lands on a pickup, a switch or a choice does not burst). This is the mix of hit area, damage and ammo effects.

**Grenade** (single object under grenade): max\_carried (int, default 3 (proposal)), radius (number: share of the picture height, flat levels), radius\_m (meters all round, world levels; without it, radius at depth 0.5), damage (number), score\_mult (default 0.75), arm\_sfx, explode\_sfx, effect. It bursts where the shot lands, as a launcher round does, and walls, props and barriers stop its blast the same way. A grenade, round or exploding actor still on its fuse when the scene ends goes off in the scene it was thrown in: at once with a cut, a fade or in a flat level, or on the camera's way to the next station in a world level.

**Pickup** (list under pickups): id, type (health, armor, weapon, grenade or score; req), value (health or armor amount, grenade count or score points), weapon (ref, req when type is weapon), sprite ({sheet, animation}), height (size on screen as a share of the picture height, default 0.08), lifetime (time, default 8 (proposal)), points (int, default 100), armor\_max (armor only: the most armor the player can hold once they take it, when more than the rules' armor\_max; it lasts until that armor is used up, and lighter armor never takes any away), collect\_sfx, effect.

#### 6.11.6 rules.json

Pack defaults. A level may include a partial rules object that overrides them.

| Group | Fields and defaults |
| --- | --- |
| player | health 100, armor\_max 50, magazine 15 (range 1 to 30), reload\_time 0.6 |
| score | speed\_bonus\_factor 0.5, projectile\_points 50, grenade\_kill\_factor 0.75, pickup\_points 100, friendly\_penalty 500, accuracy\_bonus 5000, accuracy\_power 2, clear\_time\_bonus 1000, flawless\_bonus 2000, health\_bonus\_per\_point 10, friendlies\_saved 250, restart\_bonus\_cut 0.25 |
| combo\_steps | list of {at, mult}: {0, 1}, {5, 1.5}, {10, 2}, {20, 3}, {40, 4} |
| ranks | S 1.0, A 0.8, B 0.6, C 0.4 of par score |
| difficulty | easy, normal, hard, each {timer\_mult, damage\_mult, score\_mult, accuracy\_mult, speed\_mult}. Defaults (proposal): easy {1.25, 0.75, 0.75, 0.75, 1}, normal {1, 1, 1, 1, 1}, hard {0.8, 1.25, 1.5, 1.2, 1}. speed\_mult multiplies how fast every actor goes along its path (its dwells shorten with it); the pack check asks a shooting flyer's stops to allow for it |
| match | {style (hit\_factor or time\_plus, default hit\_factor), start\_delay (\[min, max\] seconds, default \[1, 4\]), miss\_penalty (int, default 10), no\_shoot\_penalty (int, default 10), down\_seconds (default 1)} | optional; practical match scoring: start beep, stage clock to the last shot, misses and no-shoots as penalties, a score sheet (see the README) |
| split | none in v1 (zones are exactly the left and right halves) |

The score fields are the values from 6.5.1. timer\_mult scales attack delays and similar timers; a value above 1 gives players more time.

#### 6.11.7 levels/\*.json

| Field | Type | Notes |
| --- | --- | --- |
| name | string | req |
| about | {author, description (up to 500 characters), credits (up to 1000)} | optional: who made the level and what it is; the start card shows the description and author under the level picker. Licenses for art and sound stay in the manifest's assets |
| modes | list of one, color, split | default: the manifest modes |
| music | id | optional: a song from assets/audio.json music, looped through the level |
| par\_time | time | for hold-until-clear scenes |
| par\_score | int | if missing, the analyzer estimates it |
| quota | int | optional: targets that must be killed to pass the level. The HUD shows a tally of hits and escapes along the bottom; short of it at the end, the player is down (back to the last checkpoint, or the start). It may not be more than the targets that spawn |
| mirror\_spawns | bool, default false | in split-screen, mirror each spawn into the other half (x becomes 1 minus x) |
| rules | partial rules | optional overrides |
| loadout | {weapon (ref), grenades (int), weapon\_rounds (int), weapon\_time (time)} | what the player starts the level with; the weapon's limits replace its own (0: no limit of that kind) |
| scenes | list of Scene | req, at least one, played in order unless a choice or end\_scene event jumps |
| world | object | optional; makes a 3D world level: kit (canyon, hangar or street), seed, speed (m/s, default 6), turn\_rate (deg/s, default 90), eye (m, default 1.7), fov (deg, default 55), props (type, at [x, z] m, heading, scale; props are cover: they stop shots at what is behind them and hide the part of a sprite behind them; an enemy standing still behind one stays down out of sight and rises to shoot), walls (the level's own walls instead of the kit's: lines of [x, z] points along each wall's foot, closed or not, the solid side on the right going from point to point), and for the base kit floors (carpet, sludge pits, catwalks) and lights (areas whose ceiling panels, wall strips and room light flicker or glow by themselves; they only ever dim from their steady brightness and change at most about twice a second, so nothing flashes, and the laser detector does not take them for shots). Each scene then needs a station: at [x, z] m, heading (deg clockwise from north), pitch, eye, via (points on the way there from the scene before in the list), speed, arrive_from (scene id → via and speed: the way there from that scene, for forks and rejoins; the ways follow the scene links, and the set is built along all of them). Its background may be empty. See the README. |

**Scene**

- id (req), name.
- background: list of Layer, req. Layer: image (file, req), depth (default 1), scroll (parallax factor 0 to 1, default derived from depth).
- camera: list of CameraKey, req. CameraKey: t (time, req), x, y (position), zoom (default 1), easing.
- duration (time). Omit it when the scene ends by an end\_scene event or a hold.
- shots (int): rounds for this scene only, with no reloading. The magazine is set to this when the scene starts (and back to full after it); once they are spent, everything with an escape time escapes.
- events: list of Event, req.

**Event types** (every event has t and type):

| Type | Fields |
| --- | --- |
| spawn | actor (ref, req), at (vec2, req), depth, path (list of PathPoint), tag (id, so a later move event can target it), mirror (bool, overrides the level setting), placed (bool, world levels, any kind but a projectile: it stands in the world from the start of the level, laid out from its scene's station, and can be seen, shot and caught in blasts before the camera gets there, wherever the camera sees it past the walls, buildings and lift cars, instead of appearing at its time. Until its time comes it stands at the start of its path and does nothing: an enemy holds its fire, stays down behind cover and does not escape, and a hold until clear does not wait for it. Then it acts as if it had just appeared there: its path, attack delay and escape run from then. One killed before its time scores as the fastest kill. The pack check errs on a placed projectile and warns about placed in a flat level), escape (seconds after it appears: if not killed by then it escapes (a flyer flies up and away, anything else runs off sideways out of the nearer side of the picture), is no longer shootable and counts as escaped) |
| move | target (a tag, req), path (list of PathPoint, req) |
| pickup | pickup (ref, req), at, depth, lifetime |
| checkpoint | id (req); the players restart at the latest checkpoint when all of them are down. Every scene's start is one already, so this is for a point within a scene |
| choice | targets (list of {id, at, depth, sprite {sheet, animation}, goto, sets\_flag}), timeout (time), default (a target id used on timeout) |
| hold | until (clear or time; default clear), time (when until is time), max\_hold (time, optional; the camera and scene clock move on after this; while a hold is active the scene clock is paused), linger (time, optional, until clear only: once the enemies are cleared, wait up to this long more while pickups are still on screen, ending as soon as the last is taken or goes) |
| sound | sfx (ref, req), volume |
| message | text (req), duration (default 2), position (top, center or bottom), at ([x, y] screen point 0 to 1 for the middle of the text; overrides position), blink (blinks per second, default 0 = steady), font (sans, serif, mono, condensed or rounded), bold (default true), size (percent of screen height, default 5.5), color and outline (#rrggbb, default white on black; strong red or green warns, since the laser detector may read it) |
| effect | particle (ref, req), at, depth |
| end\_scene | goto (a scene id, next or end; default next) |

PathPoint: t (time from the event, req), x, y, depth, easing.

Choice rules: goto names a scene in the same level. In two-player the first valid strike on a target wins. sets\_flag stores a flag that string conditions can read.

#### 6.11.8 strings/\*.json

- name (req), start (a node id, req), nodes (list of Node, req).
- Node: id (req), level (ref, req), next (list of Link), end (bool, default false; the campaign finishes after this node).
- Link: to (node id, req), when (Condition), label (text).
- The first link whose condition is true is taken. A link with no when is the default and goes last.
- Condition: one of score\_at\_least (int), health\_at\_least (percent), flag (flag id), choice ({id, target}), or a combination all or any (list of conditions).
- In two-player (proposal): score\_at\_least uses the players' combined score, and health\_at\_least uses the lowest player's health.

#### 6.11.9 Limits (proposal)

| Item | Warn | Error |
| --- | --- | --- |
| Pack size (its own files and the core items it uses) | 50 MB | 200 MB |
| Image | 4 MB or 4096 pixels on a side | 16 MB |
| Audio file | 1 MB | 5 MB |
| JSON file | 1 MB | 5 MB |
| Events per scene | 1,000 | 2,000 |
| Scenes per level | 30 | 50 |
| Levels per pack | 60 | 100 |
| Nodes per string | 100 | 200 |

#### 6.11.10 Validation messages

Each message has severity (error or warning), file, path (a JSON pointer such as /scenes/0/events/3/actor), code and a plain-language text. Errors block loading the pack; warnings do not. The pack test mode lists them grouped by file.

#### 6.11.11 Example pack fragments

manifest.json:

```json
{
  "schema": 1,
  "id": "demo-pack",
  "name": "Demo Pack",
  "version": "0.1.0",
  "author": "Example Author",
  "engine_min": "0.1.0",
  "modes": ["one", "color", "split"],
  "strings": ["demo-campaign"],
  "assets": [
    {"file": "assets/images/hangar-far.png", "license": "CC0-1.0", "author": "Example", "origin": "human"},
    {"file": "assets/sheets/grunt.png", "license": "custom", "author": "Example", "origin": "ai", "attribution": "Generated for this pack"}
  ]
}
```

actors/grunt.json:

```json
{
  "schema": 1,
  "id": "grunt",
  "kind": "enemy",
  "sprite": {"sheet": "grunt-sheet", "height": 0.3},
  "animations": {"spawn": "spawn", "idle": "idle", "attack": "attack", "hit": "hit", "die": "die"},
  "health": 2,
  "points": 100,
  "zones": [
    {"name": "head", "shape": "ellipse", "box": [0.5, 0.15, 0.3, 0.25], "damage_mult": 2, "score_mult": 2, "weak": true},
    {"name": "body", "shape": "rect", "box": [0.5, 0.6, 0.6, 0.7]}
  ],
  "attack": {"type": "telegraph", "delay": 1.5, "damage": 10, "telegraph_sfx": "grunt-aim"},
  "effects": {"hit": "spark", "die": "burst"}
}
```

A scene from levels/level-1.json:

```json
{
  "id": "hangar",
  "background": [{"image": "assets/images/hangar-far.png", "depth": 1.0}],
  "camera": [
    {"t": 0, "x": 0.0, "y": 0.5},
    {"t": 8, "x": 0.6, "y": 0.5, "zoom": 1.2, "easing": "ease-in-out"}
  ],
  "events": [
    {"t": 2.0, "type": "spawn", "actor": "grunt", "at": [0.3, 0.6], "depth": 0.5},
    {"t": 5.0, "type": "checkpoint", "id": "cp1"},
    {"t": 8.0, "type": "choice", "timeout": 6, "default": "left", "targets": [
      {"id": "left", "at": [0.25, 0.5], "sprite": {"sheet": "door-sheet", "animation": "idle"}, "goto": "scene-2a"},
      {"id": "right", "at": [0.75, 0.5], "sprite": {"sheet": "door-sheet", "animation": "idle"}, "goto": "scene-2b"}
    ]}
  ]
}
```

strings/demo-campaign.json:

```json
{
  "schema": 1,
  "id": "demo-campaign",
  "name": "Demo Campaign",
  "start": "n1",
  "nodes": [
    {"id": "n1", "level": "level-1", "next": [
      {"to": "n2", "when": {"score_at_least": 3000}},
      {"to": "n3"}
    ]},
    {"id": "n2", "level": "level-2a", "end": true},
    {"id": "n3", "level": "level-2b", "end": true}
  ]
}
```

#### 6.11.12 Deferred past v1

- Scripting or custom logic in packs (sandboxed, if ever).
- Translations and keyed text.
- Video backgrounds, alpha video actors and skeletal animation.
- Per-player difficulty and handicaps.
- Voice lines.

### 6.12 Sample pack: Hangar Demo

A complete tiny pack on paper: one level with two scenes, two enemies, one projectile the drone fires, and one pickup. It tests the schema before any engine exists, becomes the first hosted demo, and serves as the validator's first test fixture. Art and audio files are placeholders. (Its actors, pickups, sheets and sounds have since moved to the core library, 6.8; the layout below is the pack as first designed.)

**Pack layout**

```
hangar-demo/
  manifest.json
  rules.json
  pickups.json
  actors/      grunt.json, drone.json, bolt.json
  levels/      level-1.json
  strings/     hangar-campaign.json
  assets/
    audio.json, particles.json
    images/    preview.png, hangar-far.png, hangar-near.png, dock-far.png, spark.png
    sheets/    grunt-sheet.json, drone-sheet.json, bolt-sheet.json, pack-sheet.json, and their PNG files
    audio/     grunt-aim.ogg, hit.ogg, drone-hum.ogg, explosion.ogg, pickup.ogg
```

**manifest.json**

```json
{
  "schema": 1,
  "id": "hangar-demo",
  "name": "Hangar Demo",
  "version": "0.1.0",
  "author": "Example Author",
  "description": "A tiny pack: one level, two enemies, one pickup.",
  "tags": ["sci-fi", "demo"],
  "engine_min": "0.1.0",
  "modes": ["one", "color", "split"],
  "strings": ["hangar-campaign"],
  "preview": "assets/images/preview.png",
  "assets": [
    {"file": "assets/images/hangar-far.png", "license": "CC0-1.0", "author": "Example", "origin": "human"},
    {"file": "assets/sheets/grunt.png", "license": "custom", "author": "Example", "origin": "ai", "attribution": "Generated for this pack"},
    {"file": "assets/audio/hit.ogg", "license": "CC0-1.0", "author": "Example", "origin": "human"}
  ]
}
```

The real file has one entry for every image and audio file listed in the layout (14 in total). JSON description files are the pack author's work and need no entry.

**rules.json** (everything else uses the defaults in 6.11.6)

```json
{
  "schema": 1,
  "id": "rules",
  "player": {"health": 100, "magazine": 10, "reload_time": 0.6}
}
```

**assets/audio.json**

```json
{
  "schema": 1,
  "id": "audio",
  "sfx": {
    "grunt-aim": {"file": "assets/audio/grunt-aim.ogg"},
    "hit": {"file": "assets/audio/hit.ogg", "volume": 0.8},
    "drone-hum": {"file": "assets/audio/drone-hum.ogg"},
    "explosion": {"file": "assets/audio/explosion.ogg"},
    "pickup": {"file": "assets/audio/pickup.ogg"}
  }
}
```

**assets/particles.json**

```json
{
  "schema": 1,
  "id": "particles",
  "presets": {
    "spark": {"image": "assets/images/spark.png", "count": 6, "lifetime": 0.3, "speed": [0.3, 0.8], "angle": [0, 360], "gravity": 0.5, "scale": [1, 0.2], "additive": true},
    "burst": {"image": "assets/images/spark.png", "count": 14, "lifetime": 0.6, "speed": [0.2, 1.0], "angle": [0, 360], "gravity": 0.3, "scale": [1.5, 0.3], "additive": true}
  }
}
```

**Sprite sheets** (assets/sheets/\*.json)

```json
{
  "schema": 1,
  "id": "grunt-sheet",
  "image": "assets/sheets/grunt.png",
  "grid": {"cols": 5, "rows": 4, "frame_w": 128, "frame_h": 192},
  "animations": {
    "spawn": {"frames": [0, 1, 2, 3], "fps": 10},
    "idle": {"frames": [4, 5, 6, 7], "fps": 8, "loop": true},
    "attack": {"frames": [8, 9, 10, 11], "fps": 10},
    "hit": {"frames": [12, 13], "fps": 12},
    "die": {"frames": [14, 15, 16, 17, 18], "fps": 10}
  }
}
```

The other three sheets follow the same pattern:

| Sheet id | Image | Grid | Animations (frame numbers) |
| --- | --- | --- | --- |
| drone-sheet | assets/sheets/drone.png | 4 columns, 3 rows, 160 by 120 | idle 0-3 (loop), spawn 4-6, attack 7-8, hit 9, die 10-11 |
| bolt-sheet | assets/sheets/bolt.png | 4 columns, 1 row, 64 by 64 | idle 0-1 (loop), die 2-3 |
| pack-sheet | assets/sheets/health-pack.png | 4 columns, 1 row, 64 by 64 | idle 0-3 (loop) |

**actors/grunt.json** is the example in 6.11.11.

**actors/drone.json**

```json
{
  "schema": 1,
  "id": "drone",
  "kind": "enemy",
  "sprite": {"sheet": "drone-sheet", "height": 0.18},
  "animations": {"idle": "idle", "spawn": "spawn", "attack": "attack", "hit": "hit", "die": "die"},
  "health": 3,
  "points": 150,
  "zones": [
    {"name": "core", "shape": "ellipse", "box": [0.5, 0.5, 0.35, 0.35], "damage_mult": 2, "score_mult": 2, "weak": true},
    {"name": "hull", "shape": "ellipse", "box": [0.5, 0.5, 0.9, 0.6]}
  ],
  "movement": {"type": "fly", "speed": 0.15},
  "attack": {"type": "projectile", "delay": 2.0, "damage": 8, "repeat": 3, "projectile": {"actor": "bolt", "speed": 0.5}},
  "sounds": {"spawn": "drone-hum", "hit": "hit", "die": "explosion"},
  "effects": {"hit": "spark", "die": "burst"}
}
```

**actors/bolt.json**

```json
{
  "schema": 1,
  "id": "bolt",
  "kind": "projectile",
  "sprite": {"sheet": "bolt-sheet", "height": 0.06},
  "animations": {"idle": "idle", "die": "die"},
  "health": 1,
  "points": 50,
  "zones": [{"name": "core", "shape": "ellipse", "box": [0.5, 0.5, 1, 1]}],
  "effects": {"die": "spark"}
}
```

**pickups.json**

```json
{
  "schema": 1,
  "id": "pickups",
  "pickups": [
    {"id": "health-pack", "type": "health", "value": 25, "sprite": {"sheet": "pack-sheet", "animation": "idle"}, "lifetime": 8, "collect_sfx": "pickup"}
  ]
}
```

**levels/level-1.json**

Spawns are authored in both halves, so mirror\_spawns stays off. The drones fly across the divider, which tests the ownership rule. Scene 1 puts its pickup on the right and scene 2 on the left, so the level as a whole is even.

```json
{
  "schema": 1,
  "id": "level-1",
  "name": "Hangar",
  "modes": ["one", "color", "split"],
  "par_time": 25,
  "scenes": [
    {
      "id": "hangar",
      "background": [
        {"image": "assets/images/hangar-far.png", "depth": 1.0},
        {"image": "assets/images/hangar-near.png", "depth": 0.4, "scroll": 0.6}
      ],
      "camera": [
        {"t": 0, "x": 0.5, "y": 0.5},
        {"t": 12, "x": 0.5, "y": 0.5, "zoom": 1.1, "easing": "ease-in-out"}
      ],
      "events": [
        {"t": 2.0, "type": "spawn", "actor": "grunt", "at": [0.2, 0.65]},
        {"t": 3.0, "type": "spawn", "actor": "grunt", "at": [0.8, 0.65]},
        {"t": 5.0, "type": "spawn", "actor": "drone", "at": [0.1, 0.3], "depth": 0.4, "tag": "d1",
         "path": [{"t": 0, "x": 0.1, "y": 0.3}, {"t": 6, "x": 0.9, "y": 0.3}]},
        {"t": 6.0, "type": "pickup", "pickup": "health-pack", "at": [0.85, 0.75]},
        {"t": 8.0, "type": "message", "text": "Hold the line", "duration": 2, "position": "top"},
        {"t": 9.0, "type": "checkpoint", "id": "cp1"},
        {"t": 12.0, "type": "hold", "until": "clear", "max_hold": 30},
        {"t": 13.0, "type": "end_scene", "goto": "next"}
      ]
    },
    {
      "id": "dock",
      "background": [{"image": "assets/images/dock-far.png", "depth": 1.0}],
      "camera": [{"t": 0, "x": 0.5, "y": 0.5}, {"t": 8, "x": 0.5, "y": 0.5}],
      "events": [
        {"t": 1.0, "type": "spawn", "actor": "grunt", "at": [0.15, 0.7]},
        {"t": 1.5, "type": "spawn", "actor": "grunt", "at": [0.85, 0.7]},
        {"t": 3.0, "type": "spawn", "actor": "drone", "at": [0.9, 0.3], "depth": 0.4, "tag": "d2",
         "path": [{"t": 0, "x": 0.9, "y": 0.3}, {"t": 6, "x": 0.1, "y": 0.3}]},
        {"t": 5.0, "type": "spawn", "actor": "grunt", "at": [0.35, 0.65]},
        {"t": 5.5, "type": "spawn", "actor": "grunt", "at": [0.65, 0.65]},
        {"t": 6.0, "type": "pickup", "pickup": "health-pack", "at": [0.15, 0.75]},
        {"t": 7.0, "type": "hold", "until": "clear", "max_hold": 30},
        {"t": 8.0, "type": "end_scene", "goto": "end"}
      ]
    }
  ]
}
```

**strings/hangar-campaign.json**

```json
{
  "schema": 1,
  "id": "hangar-campaign",
  "name": "Hangar Campaign",
  "start": "n1",
  "nodes": [{"id": "n1", "level": "level-1", "end": true}]
}
```

**What this pack exercises**

- Manifest with license, author and origin on every media file, including one AI-generated asset.
- Sprite sheets, particles and sound effects referenced by id.
- Telegraphed attacks (grunt), projectile attacks with a shoot-down projectile (drone and bolt), weak-point zones and score multipliers.
- Timed spawns, movement paths that cross the split-screen divider, a pickup, a message, a checkpoint, and hold-until-clear with a maximum hold time.
- Scene jumps with end\_scene, and a one-node campaign.
- All three player modes (one-player, color, split-screen), with spawns authored in both halves.

**Not covered yet:** weapons and grenades, friendly targets, bosses, choice events, branching strings, difficulty overrides.

**Expected validator result**

- No errors. Warnings should be limited to placeholder assets and a note that the drone paths cross the divider (informational).
- Balance score (6.9): expected to be high, because both halves get matching grunts, the drone's time is split between the halves, and the pickups alternate sides. This is an expectation, not a computed value; the analyzer does not exist yet.
- Scene 1 on its own would show a small pickup skew toward the right half, which the level as a whole evens out.

**Broken variants for validator tests**

- A spawn referring to an actor id that does not exist.
- An event time outside the scene, or a path with a time that goes backward.
- A media file with no license entry in the manifest.
- A drone attack of type projectile with no projectile block.
- A hold with no way to clear (no enemies) and no max\_hold.
- A scene jump to a scene id that does not exist.
- A pack over the size limit.

### 6.13 Tutorial level

**Done:** the Basic Training pack is the tutorial.

**Decided**

- The tutorial runs only when the player chooses it: from Help, or by picking the built-in Training pack in the Play pack picker. It is not part of the first-run flow.
- It is built as a normal pack level in the JSON format, inside a Training pack that ships with the app. Creators can write their own tutorials with the same tools.
- Normal rules apply: damage, restarts, score and high scores work as in any other level.

**Proposed (not yet confirmed)**

- Content: aim and fire, the reload spot, grenades (arm, then shoot where it should land), pickups, friendly targets, and health and armor. Choices get a short hint at the end. The two-player modes get a separate guide later.
- Length: about two to three minutes and six to eight steps. Steps show text prompts only (no voice, since sound is effects only) and use placeholder assets.
- Success test: a new user finishes it unaided in about five minutes.
- Help gets a Tutorial entry. The six-topic grid in wireframe 13 is full, so merge Zeroing tips into Camera and lighting as Tips and add Tutorial.

**Schema additions for guided steps (proposal).** These are generic, so any pack can use them.

- step event: text (up to 120 characters), wait\_for ({kind, tag, count}, where kind is shoot\_target, kill, reload, arm\_grenade, throw\_grenade, collect\_pickup or shots; tag names the target actor or pickup, and count is for shots), highlight (a tag to outline on screen), hint (text), hint\_after (time, default 8 seconds) and attack\_paused (bool, default false; enemies in the step do not attack until it is done). The scene clock pauses until wait\_for is met.
- grant event: grenades (int), refill (bool, refills the magazine) and health (number), to supply what a step needs.
- Manifest: an optional tutorial field naming a campaign string, which pack details show as a Tutorial button.

**Still to design:** the look of a step prompt (the text banner, the highlighted target and the hint), which is now designed in wireframe 16 (see 10.2). The two-player version of the prompt is still to design.

## 7. Calibration and zeroing

There are two separate problems and the spec keeps them separate.

1. **Screen mapping:** converting a position in the camera image into a position on the screen.
2. **Zeroing (point-of-impact offset):** correcting for the difference between where the shooter aims and where the laser lands.

### 7.1 Screen mapping (camera to screen)

Purpose: handle camera placement, angle and perspective.

- The app displays known markers (bright squares) on the four corners plus the center, one at a time or in a short sequence, and detects them in the camera image.
- It computes a homography (a perspective transform) from camera pixels to normalized screen coordinates, using all five points and reporting the residual error. If the residual is too high or detection fails, fall back to the user dragging four corner handles over the live camera view.
- Mapping is stored per camera profile and re-verified quickly at each session start (flash the corners; compare).
- When the phone may have moved since the corners were found (the motion sensor reads a jolt past 2.5 m/s² or a turn past 90°/s, or the phone turns to portrait), the next game starts by finding the corners again, with a note to keep the camera still. If they are not found, the player can try again or play on with the old ones.
- Quality gate: the screen must fill a minimum fraction of the camera frame and be reasonably square to it. Show guidance such as move the camera closer or reduce the angle.
- Later: radial lens-distortion correction for wide-angle webcams.

Because zeroing depends on a working mapping, mapping runs automatically right before the zeroing step and takes a few seconds. From the user's perspective the first real interaction is still the 5-shot zero.

### 7.2 Zeroing flow (first interaction and menu setting)

Entry points: before the first play of every session (pressing Start turns the camera back on if one was set up on this device, then opens the zero screen; without a camera, play is by touch or mouse with no zero; a Skip bar along the bottom, shootable, keeps the current zero; later plays in the session start straight away); any time from Menu > Calibration; and prompted when the app detects a likely shift (new distance, camera moved, new profile).

Steps:

1. Instructions: stand where you will play, unload and make safe, load the laser device, aim carefully with your normal sights.
2. A large, simple target (crosshair on a bullseye) appears in the center of the screen. Its center is the intended aim point.
3. The user fires 5 shots. After each detected strike the app plays a soft beep and shows a small marker; a counter shows 1 of 5, 2 of 5, and so on. (ShootOFF uses a quiet beep per shot and a louder confirming beep on the fifth.)
4. After shot 5, the app computes the offset and shows the group: strike markers, group center, and extreme spread, plus the correction vector. Its buttons are shot through the zero just found, not the one it would replace, which may be far out.
5. Verification (optional but recommended): one or more confirmation shots. The aim marker (corrected) should land on the target center. A green check appears if within tolerance.
6. Save to the active gun/laser profile and return.

Quality handling:

- If the group is too large relative to the target (setting; default flags a spread larger than the target's outer ring), show a warning and offer retry or accept.
- Outlier handling: flag any shot much farther from the group center than the others (for example more than twice the median distance) and offer to replace that shot instead of restarting.
- Shots that are not detected clearly (low confidence) are not counted and the user is told to fire again.
- Cancel is always allowed; the previous profile stays active until a new one is accepted.

### 7.3 Offset math

All offsets are stored in physical units (millimeters on the screen plane), not pixels, so resolution or window size changes do not break zero. This requires the user to enter screen size (diagonal and aspect ratio, or width) during setup, which the game also needs for realistic target scaling.

- For shot i, strike position s\_i (mm on screen) and target center c (mm). Error e\_i = s\_i - c.
- Offset o = mean of e\_i (or trimmed mean after outlier handling), as (o\_x, o\_y).
- At play time, the effective aim point for a detected strike s is a = s - o.
- Store group statistics (extreme spread, standard deviation) for display and for diagnosing a poor setup.

### 7.4 What the offset has to absorb

The single 5-shot offset, measured at one distance, captures all of these together:

- Height of the sights above the bore, and any sideways offset between sights and laser.
- Laser alignment error inside the cartridge or device (the laser not exactly on the bore axis).
- Cant (rotating the gun about the bore).
- Small residual errors from camera mapping and lens distortion.
- Systematic latency or pixel-centroid bias in the detector.

Important limitation: part of the error is a fixed linear offset (sight height) and part is angular (laser misalignment), and the angular part grows with distance. So a zero measured at one distance is only exact at that distance.

- **v1:** store the shooter-to-screen distance entered during zeroing. If the user later reports a different distance (or a distance change over about 20% is detected), prompt to re-zero.
- **v2 (optional):** two-distance zero (5 shots at each of two distances) to solve the fixed and angular components separately: offset(d) = L + theta \* d per axis, so the app can adjust automatically when distance changes.
- **Advanced manual tab:** optional fields for sight height over bore and sideways offset, plus nudge buttons (move zero up/down/left/right by a set amount), for fine tuning after the automatic zero.

Pistol versus rifle: a rifle's sight line usually sits higher above the bore than a pistol's, and rifle zero distances tend to be longer, so the sight-height part of the offset differs. Keep a separate profile and zero for each gun. The Blackbeard's laser is built into the bolt carrier, so measure its alignment to the bore instead of assuming it.

### 7.4.1 Profiles

Separate profiles for each gun/laser combination, each with its own zero, plus a shared camera profile (device, resolution, exposure, mapping) and a display profile (screen size, distance). Profiles can be cloned and renamed.

Two-player: each player runs their own 5-shot zero with their own laser, one after the other. Each zero is stored in that player's gun profile. In split-screen mode each player zeroes at a target in their own half and each half uses its owner's zero (see 6.7.1).

### 7.5 Estimating screen size and camera distance

Goal: avoid typing numbers where possible, without running a heavy model.

**Recommended approach: geometry, no depth model**

- **Screen size:** the user enters the diagonal and aspect ratio, or picks from a list. If they do not know it, a printed reference card of known size (the same card planned for reloading, or a credit card) is held flat against the screen during setup. The app finds it in the camera image and converts pixels to millimeters at the screen plane, which gives the screen's real width and height.
- **Camera distance:** once the four screen corners are found for the mapping in 7.1 and the real screen size is known, solve the pose of a known rectangle (the perspective-n-point problem, available in OpenCV.js) to get the camera's distance and angle to the screen. It needs the camera's focal length, taken from the camera's field of view if known or calibrated once by entering one tape-measured distance.
- **Shooter distance:** the camera sits near the shooter, so camera distance approximates shooter distance. The user can adjust it, and the re-zero prompt in 7.4 uses it.

**Why not a depth map model**

- Monocular depth models such as Depth Anything V2 Small (about 25 million parameters, Apache-2.0 license, ONNX builds that run in the browser on WebGPU or WASM, with a mobile 4-bit build listed at about 19 MB) output relative depth, not meters. Metric variants exist, but they are typically much coarser than the geometry above, and a bright, flat, glowing screen may be a hard case for them.
- The geometry route reuses detection we already build, costs almost no CPU and should be more accurate.
- If a model is ever wanted, for example to suggest camera placement, keep it optional and load it only in the setup wizard so it never competes with laser tracking.

Open item: verify the focal length handling on a Pixel 8 in M1.

## 8. Shot detection pipeline

Starting recipe adapted from the publicly documented ShootOFF approach, modernized for the browser.

1. **Capture:** getUserMedia with the highest practical frame rate (request 60 fps where available, accept 30). Use requestVideoFrameCallback for frame timestamps. After Find corners, the screen shows white and the camera's exposure comes down until white reads about 80 of 255 (95th percentile of luminance inside the corners at most 95), as ShootOFF does: on a light screen a laser dot adds little to a bright pixel and phone cameras squash bright tones, so the dot is lost. On the TV, mid gray found no hits at automatic, 8 and 4 ms exposure but 2 of 3 at 2 ms, where the dark game scene still found all of them (2026-12-23). Manual exposure is used where the camera has it, so the exposure stays fixed through dark game scenes; otherwise exposure compensation. With manual exposure the ISO comes down first, and the exposure only down to 8.3 ms (one cycle at 120 Hz): a DLP projector paints its colors one after another, and shorter exposures catch it part way, as colored bands that change every frame (2026-12-29: bands at 4, 2 and 1 ms, and at the 0.1 ms the darkening first reached on a projector, losing hits). A screen still too bright at the lowest ISO and 8.3 ms is left there. A kept exposure put back on a camera that has just started is read back and set again: one phone kept ISO 16 but stayed at its own 25 ms. The detector reads each frame's visible area: a phone that crops its 4:3 sensor to 16:9 sends frames whose visible picture starts part way down, and reading from the top of the frame put every shot 120 rows low (2026-12-29). Spots up to 200 px count as shots (60 px dropped projector hits whose glow made the spot larger at thresholds under about 90). The exposure is kept for the next session. Darkening always ends within about 12 s: a camera that has not answered an exposure change within 2 s (some Android phones never do) or a step past the time limit ends it where it is, and the corners found stand; a camera that does not report its exposure starts from 33 ms (one frame at 30 fps). Before that, Find corners zooms the camera so the picture fills its view (a margin of 4%, at most 3x, only when it gains at least 1.15x) and finds the corners again at the new zoom: on a TV the dot is only 1 to 3 camera pixels, and zoom makes it bigger. A phone zooms about the middle of its view, so the setup tells the player to aim the phone at the middle of the TV when that would allow much more zoom. The detector runs at the camera's full width, up to 1920 pixels, so 1080p gives the dot more pixels too.
2. **Pre-process:** crop to the mapped screen region, downscale to a working resolution (for example 640 by 360, user-adjustable), convert to luminance and keep the channel for the active laser color (red for both supported lasers).
3. **Background model:** moving average of recent frames (about one third of a second, as in ShootOFF) to find pixels suddenly brighter than their recent history.
4. **Candidate extraction:** threshold, cluster bright pixels into connected components. The threshold is set automatically: after Find corners, and with the setup's Set automatically button, the detector watches the still screen at its lowest threshold (18, red rise) for 2 seconds while the player holds fire, and sets the threshold to 1.3 times the loudest flicker it saw, leaving out the single loudest spot, between 18 and 120. Hits on a TV at a few meters rise 140 to 240; mirroring and room light can add flicker up to 80 or more (the first TV session, 2026-12-22).
5. **Filtering:** keep small, dense, roughly circular clusters; reject large bright regions (game flashes, reflections). Require the cluster to be new compared with the previous frame, and compare surrounding pixels to the previous frame, as ShootOFF does.
6. **Game-aware masking:** the game tells the detector which screen rectangles contain very bright or red content this frame (explosions, muzzle flashes, red UI). The detector uses a stricter threshold there: 2.5 times the threshold, at most a rise of 200. (It was 4 times, but in 3D levels the enemies themselves count as changing content, a drone always and a soldier while firing, so laser shots on them were thrown away: on Canyon Run they did no damage, 2026-12-30. Real shots in that day's play log rose 35 to 204, the false strikes left 19 to 22.) Every strike, in play, on menus and while zeroing, needs 1.6 times the threshold: shots are strong, and the faint false strikes left after the fixes (2026-12-30 play logs: peaks of 19 to 22 at threshold 18, 25 to 39 at threshold 25, against 35 and up for real shots) otherwise land as misses, press buttons or count as zero shots. Until the mask has 0.45 s of the game's picture (a level just started), everywhere counts as changing: a scene appearing reads as strikes, and Canyon Run's barrel blew up as the level began (2026-12-30). **Echoes:** about 130 to 200 ms after a shot the game draws its hit effect there (a burst, the points, an explosion), and the camera sees it as a weaker strike at the same place (34 to 45% of the shot's rise on Canyon Run). A strike within 400 ms and 0.05 picture heights of a shot, under 35% of its rise, is dropped; a real second shot is about as strong as the first. (It was 60%, but in the follow-up drill, 2026-12-30, every strike dropped as an echo was a real follow-up, 180 to 320 ms after the first and 26 to 59% of it, weak because it landed on the target's hit flash.) **A hit dims the target:** for 0.08 s it is drawn at 60% brightness, in sprites and 3D models. It used to brighten 2.5 times, which raised the camera's green along with its red right where the follow-up shot lands, so 9 of that drill's 51 shots were lost on flashing targets (as echoes, as faint, as masked). A brown target brightened also raised red minus green by itself: the echo above. **The health bar:** a strike on the health bar over the picture is ignored unless something shootable is there: going from cyan to gold as health runs low, the bar itself read as a strike (Canyon Run play video, 2026-12-30). **Bright targets lose shots:** the laser dot on a drone's glowing eye rose only 25 to 39, under the floor, so a target's lit parts count against detection like any light area. So everything that can be shot is drawn without glare, in sprites and 3D models alike: a color whose brightest channel is over 160 (of 255) is scaled down, all three channels together so its hue stays, to at most 190, which leaves the dot about 100 to rise in the camera (the play video's brightest content read about 190 there). The sparks where a shot lands are drawn at half strength and mostly gray, as red and green rising together cancel in the detector: an amber spark read as a strike of its own (an echo) and lay where the follow-up shot goes. The game also avoids full-screen white flashes. **Where the player shoots is kept dark:** on a TV the laser dot shows against dark areas but is lost against light ones (M0, 2026-12-23: 13 of 15 hits found on dark screens, 1 of 9 on gray and white, in a dark room), and players cannot be asked to turn their TV down. So levels keep large bright areas out of the play area, and targets, buttons and the zero target use dark fills with light outlines and text rather than light fills.
7. **Sub-pixel centroid:** brightness-weighted centroid of the cluster.
8. **Transform:** apply the mapping homography, then the zero offset, to get game coordinates.
9. **Debounce and confidence:** minimum time between strikes of the same laser color (configurable; default 80 ms, longer than the Blackbeard's 60 ms pulse and the DryFireMag's 45 ms), confidence score based on size, brightness and roundness. Low confidence shots are dropped or flagged in debug mode.
10. **Optional audio gate:** microphone listens for the dry-fire click; a laser candidate with a click within a short window gets higher confidence. Entirely optional and off by default.

Processing runs in a Web Worker using OffscreenCanvas (or WebGL/WebGPU for the heavy pixel math) so the game loop stays smooth. The OpenCV.js library is an option if hand-written code proves too slow or inaccurate, at the cost of download size.

Color classification: the detector records the hue of each accepted strike, so other laser colors can be added later. Strikes with an ambiguous color are dropped or flagged in debug mode. In color mode the hue attributes each strike to a player (red or green); this is designed in but cannot be tested until a green laser is available. In split-screen mode strikes are attributed by which half they land in (see 6.7.1).

### 8.1 Camera setup wizard

Drawn from ShootOFF's camera tips and general laser-detection experience:

- Live preview with an overlay showing what the detector sees (bright pixels highlighted).
- Check that the camera is square to the screen and the whole screen is visible.
- Ask the user to dim lights and remove bright sources or reflections from the camera view; show a warning if the frame has too many bright pixels at rest.
- Exposure: lock or lower exposure when the browser exposes it; otherwise guide the user to lower screen/room brightness.
- Test fire: the user fires a few laser flashes and the wizard confirms detection count, confidence and detected frame rate.
- Report a setup health score (frame rate, brightness, mapping error, detection success).

### 8.2 Debug tools

- Overlay of raw detection candidates, thresholds and the mapped screen quad.
- CPU time per frame and effective camera frame rate.
- Session log export (strike coordinates, confidence, timestamps) for tuning and bug reports.

### 8.3 Pulse timing and exposure

Based on the owner's measurements: the Blackbeard laser pulse lasts 60 ms, the DryFireMag's about 45 ms (42 to 50, from a 120 fps slow-motion clip).

- **Catching a pulse:** both pulses are longer than one frame at 30 fps (33 ms), so at least one frame always sees the pulse, even at 30 fps with a short exposure: 60 ms spans one or two frames at 30 fps and three or four at 60 fps (17 ms); 45 ms spans one or two at 30 fps and two or three at 60 fps.
- **One pulse, one strike:** the detector counts a strike when the spot first appears and ignores later frames of the same spot until a frame without it is seen. Whether the strike position uses the first lit frame (fastest) or an average over the pulse frames (steadier) is decided after M0.
- **Maximum fire rate:** the Blackbeard resets up to 10 times per second (reported), a 100 ms cycle, so with a 60 ms pulse the dark gap between pulses is about 40 ms. A dark frame fits in that gap only if the frame period plus the exposure time is at most the gap. At 30 fps that means an exposure of about 6 ms or less. At 60 fps it allows up to about 23 ms. So the camera needs a short exposure, the setup wizard checks it and warns, and a camera stuck on a long exposure will merge fast strings at 30 fps.
- **Debounce:** the minimum time between strikes of the same color must be longer than the pulse. The default is 80 ms, longer than both pulses (60 and 45 ms) and below the Blackbeard's 100 ms cycle at maximum rate. The DryFireMag resets on each trigger pull, so its rate is the shooter's (the clip had shots about 1.6 s apart), far slower than the Blackbeard's.
- **Latency:** because the pulse is long, a strike can be reported on its first lit frame without waiting. Event times use the video frame timestamp.
- **M0 test:** record both lasers at 30 and 60 fps and several exposures, and count detections at maximum fire rate.

## 9. System architecture

- **Delivery:** static site over HTTPS, installable as a PWA, works offline after first load.
- **Rendering/game:** a WebGL-based 2D renderer (a 2D engine such as PixiJS is the leading candidate, plain Canvas 2D the fallback) with layered scenes, depth-scaled sprites and sprite sheet animation. Quality and frame rate adapt so detection is never starved.
- **Modules:**
  - Camera: device selection, resolution/fps/exposure constraints, preview.
  - Detector (worker): pipeline in section 8.
  - Mapping: homography solve, residual check, persistence.
  - Zeroing: calibration state machine and offset math.
  - Input hub: normalizes shot events (strike with screen coordinates and confidence) plus other events (RELOAD\_REQUESTED, trigger click).
  - Reload sources: on-screen spot (Phase 1), card region (Phase 2).
  - Game core: entities, waves, scoring, health and armor, ammo, pickups, checkpoints, one or two players.
  - Audio: Web Audio for sound effects and feedback beeps.
  - Storage: IndexedDB for profiles, settings, local high scores, session stats and user-loaded packs.
  - UI shell: menu, settings, wizards, debug panel.
- **Event contract (internal):** Strike { t, camXY, screenMM, gameXY, confidence }. All timing uses the video frame timestamp, not the processing time, so latency is measurable.
- **Browser support targets:** Chrome on Android and desktop Chrome/Edge first. Firefox and Safari later; camera constraints for exposure and frame rate vary by browser and must be feature-detected through getCapabilities, with graceful fallbacks.

Content modules: a level loader and validator (JSON schema), a layered 2D renderer behind a renderer interface, a pack manager (hosted index plus user packs), an actor and animation system (sprite sheets) and a sound effects manager.

### 9.1 Local data storage (no cookies)

- **What is stored:** gun, camera and display profiles (including zeros and screen mapping), settings, local high scores, session stats and user-loaded packs. All of it stays on the device.
- **How:** IndexedDB for profiles, scores and packs; small settings may use localStorage. The app does not use cookies. Cookies are sent to a server with every request (there is no server in the MVP), are limited to about 4 KB each, and cannot hold pack files.
- **Keeping it:** after the first successful zero, ask the browser for persistent storage so profiles are not cleared when space runs low, and check the storage quota before saving large user packs.
- **Backup:** not planned for profiles or settings (a zero belongs to a physical setup, and the session starts with a zero anyway). An export of stats is a possible later addition.
- **Browser caveat:** some browsers, Safari in particular, can clear a site's stored data after a period of non-use. Verify when Safari support is added, and rely on export for safety.
- **Camera permission:** remembered by the browser, not by the app.
- **Offline:** a service worker (built from `packages/app/src/sw.js`) keeps the app itself, so the installed app opens with no network. A new version installs in the background and takes over the next time the app opens, or at once with the start menu's Update ready: restart button, which shows when one is waiting. The other pages (home, editor, laser test) show a banner at the top instead, "A new version is ready: tap to update": a page kept open, such as the laser test page on a phone, otherwise stays on its old version until every page of the app is closed. The app checks for a new version each time it opens or comes back to the front. The installed app runs in a normal window (manifest `display: standalone`), so Android's bars and Back stay usable in the menus; play itself goes full screen. Built-in packs are not kept and need a connection. A pack the player loads from a zip or folder is kept in IndexedDB (My packs): it is listed with the built-in packs, opens offline, and has Remove (pressed twice). Loading a pack with the same name replaces it.
- **Privacy and consent:** the laser camera's picture, play logs, saved packs and scores never leave the device, and there are no advertising cookies or accounts. Page visits are counted with GoatCounter (dfltool.goatcounter.com), which sets no cookies and stores no personal data: it records the page, referrer, browser, screen size and country, not the IP address. If accounts or any cookie is ever added, revisit the consent rules for your audience (for example the EU and UK). Check the requirements before launch; this spec is not legal advice.

### 9.2 Technical decisions (proposed)

Proposals for the build. Items marked undecided need your input; items marked verify are tested in the milestone named.

| Area | Proposal | Notes |
| --- | --- | --- |
| Language and build | TypeScript in strict mode, Vite, ES modules, pnpm workspaces |  |
| Packages | engine (game), detector (worker), schema (JSON Schema, validator, balance analyzer, command-line checker), app (shell and screens), sample pack, and the editor later | The schema package is shared by the app, the checker and the editor |
| Renderer | Decided: build the same test scene in PixiJS (WebGL) and in plain Canvas 2D during M2, measure frame cost on the Pixel 8, and pick one. Both sit behind a renderer interface for layered 2D scenes, sprite sheets and particles | Decision point at the end of M2 |
| UI shell | Menus as DOM overlays with Preact, so touch, keyboard and screen readers work. The input hub hit-tests shot strikes against element rectangles, including the 25% vertical hit-area extension from 10.1 |  |
| Detection | Own code in a Web Worker. Frames come from MediaStreamTrackProcessor where available, otherwise requestVideoFrameCallback. Typed-array pixel work first, WebGL only if needed. No OpenCV.js in the MVP | Verify support and cost on the Pixel 8 in M0 |
| Screen mapping math | A small homography (direct linear transform) and planar pose solver in TypeScript. OpenCV.js only if lens correction is added later, because it is a large download |  |
| Camera control | Ask for manual exposure with applyConstraints (exposureMode manual, exposureTime) when getCapabilities lists it, otherwise guide the user | Chrome on Android supported manual exposure from about version 101 according to [WebRTC Hacks](https://webrtchacks.com/?p=3807), depending on device and driver. Verify on the Pixel 8 in M0 |
| Timing | Fixed 60 Hz game logic step with adaptive rendering. Strike times come from video frame timestamps |  |
| Audio | Web Audio API with decoded sound effect buffers |  |
| Validation | JSON Schema (2020-12) files as the single source. Ajv validates packs. TypeScript types are generated from the schemas |  |
| Storage | IndexedDB behind a small wrapper, localStorage for tiny settings, a persistent storage request, and JSON export and import (see 9.1) |  |
| Packs | Hosted packs are static folders with an index.json built by CI (metadata, size, modes, balance score). User packs load from a zip with a small unzip library and are stored in IndexedDB |  |
| PWA | Web app manifest, a service worker caching the app shell and installed packs, fullscreen with landscape lock, and the Screen Wake Lock API |  |
| Hosting | Decided: GitHub Pages, served over HTTPS as camera access requires. Per [GitHub's limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), a published site can be up to 1 GB with a soft bandwidth limit of 100 GB per month. That fits roughly 15 to 20 packs of 50 MB and about 2,000 full pack downloads a month. If hosted packs outgrow that, move them to a CDN or another host, since the app reads the pack index from a URL | Pages is not meant for running a business, so check GitHub's terms if the project is ever monetized |
| Testing | Vitest for the math and rules (homography, zero, scoring, balance). Recorded laser videos replayed through the detector offline. Synthetic frames with fake laser dots. Playwright for screen flows | The recorded videos come from the M0 filming |
| CI | GitHub Actions: lint, type check, tests, sample pack validation, build and deploy to Pages |  |
| Browser targets | Chrome on Android and desktop Chrome or Edge first; Firefox and Safari later |  |
| Budgets | App shell under 500 KB of gzipped JavaScript (proposal) and the main menu in about 3 seconds on the Pixel 8 |  |
| Telemetry | None |  |
| Licensing | Code license and asset license rules for hosted packs | Decide later |

**Decisions needed from you:** none right now. The code license is deferred.

## 10. UI and menu structure

- **Start:** Play (one or two players, choose pack and string), Level Packs (hosted packs and your own), Calibration, Settings, Help/Setup guide. Play stays locked, marked Needs calibration, until a zero has been accepted. Level Packs, Profiles, Help and Settings work without calibration.
- **First run flow:** the safety notice (shown at every session, see 5), choose hardware profile (Android phone + HDMI, or Computer + webcam), enter screen size and shooter distance, camera selection and setup wizard, automatic screen mapping, 5-shot zeroing, and verification. The tutorial is not part of first run; the player chooses it from Help or Play.
- **Calibration menu:** Re-zero (5 shots), Screen mapping, Camera setup, Manual nudge, Zero check, Profiles. Reset sits inside Profiles, away from the main actions.
- **Settings:** tactical reload on/off, detection sensitivity, detection resolution, debounce time, audio gate, units (inches or mm), difficulty preset (Easy, Normal, Hard).
- **HUD:** per player: health bar, armor, ammo count, score, combo, grenade icon and reload spot. No shot markers are shown during play. In two-player the elements are compacted and spread to the screen edges (see the two-player HUD wireframe).
- **Full screen:** the start menu has a Full screen button (Exit full screen while full screen). Laser setup, the zero screen and play go full screen by themselves, and returning to the menu keeps full screen. On the laser test page, Start camera makes the page full screen, and each test screen is full screen on its own on top of it.
- **Pause/safety:** a pause control reachable without shooting (keyboard or touch on the phone). Leaving full screen during play (on Android: swipe from the top, then Back) pauses the game, so Quit is one tap away.

### 10.1 Shootable controls and number fields

Every menu control must work when shot with a laser, both before and after the zero is set. Touch and keyboard stay available at all times (see 6.7). All sizes are proportions of the screen, so they scale with the display. They are starting values to tune once the detector works.

- **Before the zero is accepted** (first-run steps 1 to 5) the laser has no correction, so controls are at their largest: buttons at least 21% of screen height tall and 25% of screen width wide (76 by 160 px on the 640 by 360 wireframe screens).
- **After the zero is accepted** buttons are at least 18% of screen height and 17% of screen width (64 by 108 px in the wireframes). The in-game grenade and reload spots are the exception: half that size, in the bottom corners (see 6.4). Letter keys on the initials screen may be as narrow as about 6% of screen width (41 px in the wireframes), with the full height.
- **Vertical error dominates**, because sight height over the bore is mostly a vertical offset. So controls are tall rather than wide, and the hit area of each control extends about 25% of its height above and below its drawn shape. Hit areas never cover a neighbor's drawn shape. Where two hit areas overlap, the nearer center wins.
- Stacked controls have vertical gaps of at least 4% of screen height.
- Checkbox rows are full-width bars at least 15% of screen height, so the whole row is the target.
- **Number entries** (screen size, distance and every other whole-number setting) have large up and down arrow buttons at least as tall as a button. Each press changes the value by one whole number. Typing a value stays available with touch or keyboard. Settings avoid decimals by choosing units that allow whole steps.

### 10.2 Screen designs (wireframes)

Sixteen wireframe canvases define the screens. Sizes below refer to the 640 by 360 wireframe screens; real sizes are proportions of the display (see 10.1).

**First-run flow** ([wireframe 1](https://claude.ai/artifact/JM1cTxeR1pjtAQVokWabqz))

- Six steps: safety notice, setup (hardware, screen size, distance, gun), camera check, screen mapping, zero (5 shots), and the zero result with verify.
- The safety notice appears at the start of every session, with a single I understand button and no tick boxes (see 5). After it, a Set up later button on the setup screen skips the rest of setup and opens the main menu with Play locked until a zero is accepted. Level packs, Profiles, Help and Settings stay usable, and Calibration is the next step.
- Number entries use large up and down arrows that change the value by one whole number.
- Steps before the zero is accepted use the largest buttons (76 by 160 px). The camera preview shows on the phone only and is hidden during play.
- The zero result shows the group, the offset and the saved profile, with Accept, Retry, Replace shot and Verify.

**Menus** ([wireframe 2](https://claude.ai/artifact/ATK66i8jKKCzZeu7JwiUgm))

- Main menu: Play, Level packs, Calibration, Settings, Help. Before a zero is accepted, Play is locked and marked Needs calibration, and Calibration is the main button.
- Play setup: 1 player, 2 players (color) or 2 players (split screen); Easy, Normal or Hard; a pack picker; Start. The pack picker shows a page of small pack cards at a time (as many as fit across, up to 4) between two tall left and right arrows that wrap around, with a page count under them: a laser cannot scroll. A pack tagged `tutorial` (Basic Training) comes first until a run of it has been played on this device, then moves to the end; the device remembers this even if the stats are cleared. Each card has one line under its name: how many levels, and the player's best score in the pack (or Not played yet). The pack's own screen shows an info panel for the lit level: its about text, its facts (scenes, targets, people not to shoot, a boss, magazine, reload time, par time, quota) and the player's best at the chosen difficulty, with how often and how recently it was played. The pack's screen fits on any landscape screen without scrolling, down to a phone held sideways with its browser bars (about 810 × 330): each group is one row with its name at the left, the level facts are one line (the about text is left out), and How to play takes the place of the campaign and level rows while it is open. On a short screen the level-complete card puts the score sheet at the left and its buttons at the right. (Play video, 2026-12-30: the menus needed scrolling at 809 × 331.)
- Calibration: Re-zero (5 shots), Screen mapping, Camera setup, Manual nudge, Zero check, Profiles. Reset sits inside Profiles, away from the main actions.
- Manual nudge: tall up and down arrows, left and right arrows, and a step size in millimeters.
- Settings are whole-number steppers: sensitivity and debounce (ms).
- Pause: Resume, Restart checkpoint, Settings, Quit to menu. It is opened by touch or keyboard, not by shooting.

**Single-player HUD** ([wireframe 3](https://claude.ai/artifact/TUjqcwPGiL3sTKH9iwgaPs)), approved for the beta

- Top: health and armor on the left, score and combo in the center, ammo (a row of rounds and a count) and any weapon timer on the right.
- Bottom corners: Grenade on the left and the RELOAD spot on the right, each 64 by 108 px, with tall hit areas. The middle stays clear for targets.
- Elements stay 24 px (about 4%) from every edge for TV overscan. No shot markers are shown during play.
- States designed: empty magazine (EMPTY banner and a pulsing reload spot), reloading (progress inside the reload spot), grenade armed (ARMED button and a blast-area preview), and low health (screen-edge frame and a large shootable health pickup).
- An attack is telegraphed by the enemy's telegraph sound and attack animation (and, behind a world prop, by it rising into view). No ring is drawn around it.

**Two-player HUD** ([wireframe 4](https://claude.ai/artifact/TCJkwgvTkoJSz5KK3qa3sT))

- Each player's HUD hugs their own side: health, armor and ammo in the top outer corner (health bar 130 px wide, ammo bars 8 px), score and combo at the top beside the center.
- Grenade stacks above reload on the outer bottom edge. These two buttons are 64 px tall and 80 px wide.
- Split screen: the zones are exactly the left and right halves, shown with a thin dashed center line. Color mode has no line, tags players as P1 red and P2 green, and each reload spot names its laser color.
- A downed player's HUD shows DOWN and a waiting message with their buttons hidden. The survivor sees a banner and can shoot the whole screen (6.7.2).

**Level pack browser** ([wireframe 5](https://claude.ai/artifact/YFXYV4dtEisorGa9GKhDTX))

- Pack list with Hosted and My packs tabs. Each card shows name, size, supported modes and the two-player balance band. Scroll arrows and a Sort and filter button sit beside the list.
- Pack details: preview image, author, version, modes, size, levels, campaign, balance score and credits (including a note when assets are AI-generated), with Play, Credits and Back.
- Add your own pack: choose a file or enter a link, by touch or keyboard only (a file picker cannot be shot). Every pack is checked before it is added.
- Check passed: a summary of errors, warnings and notes, and an Add pack button. Check failed: the errors with file and JSON path, no Add button, and Copy report.
- Sort by name, size (smallest first), newest or balance (best first).
- Filters: players supported (1 player, color, split screen), two-player balance (any, or balanced at 85 and above) and largest size in whole megabytes. Filters combine and Reset clears them.

**Level end and score** ([wireframe 6](https://claude.ai/artifact/6kemFBUUA3hCsL92nZEQWE))

- A table of kills and speed, accuracy bonus, clear-time bonus, flawless bonus, health bonus, friendlies saved, the restart cut and the total with the difficulty multiplier (6.5.1). A rank letter with the percent of par, shots, hits and best combo. Buttons: Next level, Retry, Menu.
- Two players: a P1 and a P2 column, a rank for each, and a lead note. Shared bonuses (clear time, friendlies saved) have their own rows and are added to both players in full (assumption to confirm).
- Next level follows the campaign graph; on a branch it goes to the branch the players chose.

**Down and checkpoint restart** ([wireframe 7](https://claude.ai/artifact/PAJb1usvB5ULVvKqZMGJhP))

- Shown when the player (one-player) or both players (two-player) reach zero health. It shows the last checkpoint and its time, the score returning to the checkpoint value, and the restart count with the 25% bonus cut. Buttons: Restart from checkpoint, Restart level, Quit to menu.
- There is always a checkpoint: at the least, the start of the scene. There are no lives or continues.
- Proposal: buttons ignore strikes for the first 1.5 seconds so shots fired while going down cannot trigger a choice.

**Re-zero prompt and zero check** ([wireframe 8](https://claude.ai/artifact/VF4LSXvuJpMWfJnv3sZfEb))

- A quick check at every session start flashes the screen corners for a few seconds and compares them with the saved mapping. A Skip button is available.
- Distance prompt: shown when the entered distance differs from the zero's distance by more than about 20%. It has an up and down stepper for the distance, Re-zero now and Keep current zero.
- Camera prompt: shown when the check fails. Buttons: Re-map screen and Keep going anyway. After re-mapping, the player should check the zero.
- Zero check mode: a static target where shots stay until cleared. It shows the shot count, group spread, offset from center and a within-tolerance status. Shot markers are shown here, unlike in play. Buttons: Clear shots, Re-zero, Back.

**Problem states** ([wireframe 9](https://claude.ai/artifact/9MG1bKtX3XvTyMpBqbHRDB))

- Camera blocked: asks the player to set the camera to Allow in the browser's site settings, with Try again and Back. States that video never leaves the device.
- Lost track of the screen: the game pauses on its own when the screen mapping is lost for more than 1 second, searches again, and resumes by itself when the screen is found. Buttons: Re-map screen and Quit to menu.
- Exposure too long: shown from the camera check with the measured exposure and the limit from 8.3 (6 ms or less at 30 fps), with tips and Check again or Continue anyway.
- Phone warm: a non-blocking notice during play when the game lowers its quality to keep tracking smooth (NFR-3).
- Not drawn: low light, camera in use by another app, no camera found.

**Gameplay extras** ([wireframe 10](https://claude.ai/artifact/KjcCHDHJ5N1r67Cokph3pP))

- Boss: a boss health bar with the boss's name sits under the score plate while a boss is alive. Weak points are hit zones; the art hints at them and the HUD does not mark them.
- Pickups: health, armor, weapon and grenade pickups are large shootable targets with a lifetime.
- Weapon: a timer pill with a countdown bar under the ammo count, and a brief banner.
- Friendly targets: they have their own sprite and animation style so they read differently from enemies. There is no friendly counter in the HUD. Hitting one shows the point penalty (500 points) and a screen-edge flash.
- Branching choice: doors, or other choice targets, are large shootable targets with a countdown banner. If time runs out the default is taken. In two-player the first valid strike wins.
- These are single-player layouts; two-player uses the compact HUD.

**High scores** ([wireframe 11](https://claude.ai/artifact/YHmBP77nAtpa8SC9eMDpFp))

- List: choose the pack, campaign and difficulty. A table shows rank, initials, score, rank letter, mode (1P, 2P color, 2P split) and date, with scroll arrows. Ten entries are kept for each pack, campaign and difficulty, on the device and in the backup.
- A per-player view is a filter by initials (assumption). Ties rank the earlier score higher (proposal).
- New high score: all 26 letters are on screen as two rows of keys. The player shoots one letter after another to fill three initials. Delete removes the last letter, Save turns on when all three are filled, and Skip leaves without saving. In two-player each player who makes the list enters initials in turn. Letter keys are narrower than other buttons (see 10.1).

**Profiles and backup** ([wireframe 12](https://claude.ai/artifact/63JG8FiJr7DvVs88RxYqme))

- Profiles home: Gun, Camera and Display profiles, Backup and restore, and Reset at the bottom-left, away from Back.
- Gun profiles: a list with the one in use and a New profile entry that starts with a 5-shot zero. Actions: Use this, Clone, Rename (touch or keyboard) and Delete. Camera and display lists look the same. A gun profile holds the laser, zero, zero distance and a magazine fallback; a camera profile holds the device, resolution, exposure and screen mapping; a display profile holds screen size and distance.
- Backup: not planned, apart from a possible stats export later (see 9.1).
- Reset: Clear high scores, Reset settings and Erase everything, each with a confirmation screen where Cancel is the big main button on top and the destructive action stands alone at the bottom.

**Help and credits** ([wireframe 13](https://claude.ai/artifact/5vtfMLiGFKm5oA9NMb5ydf))

- Help topics: Setup guide, Camera and lighting, Zeroing tips, Troubleshooting, Safety, and Credits and about. Help is reached from the main menu and from error screens.
- Setup guide: a diagram and three steps for the phone and TV, then the computer and webcam version, with Previous and Next. Troubleshooting for undetected shots has four steps and buttons that jump to Run camera check and Re-map screen.
- The Safety topic shows the safety notice again.
- Credits: pack credits from the manifest (file, author, license, notes, with AI-generated assets flagged) and app credits (name and version, author, libraries and licenses generated at build time, and a trademark note for DryFireMag and Mantis). The author name and library list are placeholders.

**Camera setup** ([wireframe 14](https://claude.ai/artifact/T5AXBbC6QN1Jc6E1Eks8VP))

- Opened from Calibration, Camera setup. The live view shows the mapped screen outline, detected spots, frame rate, exposure, brightness and mapping error, with buttons Camera, Exposure, Test fire, Corners and Done.
- Camera and mode: choose the camera and a mode (720p at 30 fps, 720p at 60 fps recommended, 1080p at 30 fps).
- Exposure: Auto or Manual with a whole-number millisecond stepper and the limits from 8.3 (6 ms or less at 30 fps, about 23 ms at 60 fps). A version for cameras without manual exposure lists tips.
- Test fire: a detection count, the confidence and the pulse length in frames.
- Corners fallback: drag four handles by touch, or pick a corner and nudge it with large arrows, with Reset corners and Done.

**My packs** ([wireframe 15](https://claude.ai/artifact/7uL5QHZfvMP1oTMZt3TqxM))

- The My packs tab lists packs added from a file or a link. Each shows its size, where it came from and a status: up to date, update available, or needs a newer app version. Scroll arrows and Add pack sit beside the list, and a line shows the space packs use and the space free (from the browser's storage estimate).
- Pack actions: Play, Update, Credits and Delete, with the details (size, version, how it was added, last check, balance band).
- Update: only for packs added from a link, which the app remembers. The screen shows the installed and new versions, the size change and an optional changes text from the manifest. The old version is replaced only after the new one passes the pack check, and high scores stay.
- Delete: a confirmation where Cancel is the big main button and Delete stands alone. A tick box also deletes the pack's high scores; by default they are kept (proposal).
- Not enough space: shown when an add or an update will not fit, with Delete a pack and Cancel.
- All level pack views (browser, details, credits, My packs) work by touch or keyboard, so they are available without calibration.

**Tutorial step prompts** ([wireframe 16](https://claude.ai/artifact/ATdDakLuMryaRwedMxNhpV))

- A prompt panel under the score shows the step number (for example step 2 of 7), one sentence and progress dots.
- The thing to act on gets a thick solid outline with a label, and the outline follows a moving target. It is solid so it is not confused with the dashed pickup style. HUD controls such as reload and grenade are outlined the same way.
- After the hint delay (8 seconds by default) a hint line appears in the panel.
- Completion shows a short confirmation and the next step's name. Prompts are text only, with no voice. Quit is in the pause menu.
- This is the single-player layout; the two-player version needs a smaller panel.

**Not designed yet:** Pack search and the two-player tutorial prompt. All other planned screens are designed.

## 11. Requirements list

Functional (selection):

- FR-1 Detect laser strikes from the camera and report screen coordinates with confidence.
- FR-2 Automatic screen mapping with manual fallback.
- FR-3 5-shot zeroing flow as first-run step and menu item; persistent per-profile offset in physical units.
- FR-4 On-screen reload spot per player in a fixed size and corner, with tunable timing; RELOAD\_REQUESTED abstraction for later sources.
- FR-5 Arcade campaign (3 levels), zero check mode, scoring and stats.
- FR-6 Profiles for gun/laser, camera and display.
- FR-7 Setup wizard and debug overlay.
- FR-8 Safety notice at the start of every session, and a privacy statement.

* FR-9 Load and validate JSON levels, strings and packs, with readable errors.
* FR-10 Two-player color mode (red and green lasers) and split-screen mode (matching lasers, one half each), with separate magazine, reload, health, score and zero per player.
* FR-11 Health, armor, checkpoints, pickups (health, weapons, grenades, shield/armor), optional friendly targets and bosses.
* FR-12 Hosted packs plus user-loaded packs, stored locally; Easy, Normal and Hard presets.

- FR-13 Level analyzer: compute a two-player balance score and per-metric breakdown from level JSON, in the editor and in the pack validator (see 6.9).

Non-functional (proposed targets, to be validated):

- NFR-1 End-to-end latency from laser flash to on-screen hit feedback of about 150 ms or less on target hardware, measured with video timestamps.
- Lag compensation (built, off by default): with the laser, a strike is judged against the frame drawn the measured (or hand-set) screen-to-game delay before it arrived, up to 500 ms: positions and cover from then, and what is still alive or there from now (`Game.strike(x, y, player, ago)`; `Game.keepPast` sets how much is kept). `Game.peek` says what a strike would land on without shooting, for the laser log's comparison.
- NFR-2 Detection rate of 95% or better and fewer than 1 false detection per 5 minutes of play in a controlled test room.
- NFR-3 Game targets 60 fps on a Pixel 8 while detection runs, and adapts frame rate or render quality so detection is never starved.
- NFR-4 Zeroing completes in under 2 minutes for a new user.
- NFR-5 All processing local; no network needed after load.

* NFR-6 Hosted packs aim for about 50 MB or less.

## 12. Test plan

- **Hardware matrix:** a Pixel 8 or newer as the primary Android phone (a second Android phone if available), two webcams (one budget, one high-end), displays: glossy TV, matte TV or monitor, projector. Lasers: DryFireMag (red) and Mantis Blackbeard (red).
- **Conditions:** dim and moderately lit room, different shooter distances, camera angles.
- **Measurements:** detection rate, false positives, positional accuracy (known target points), latency, CPU/thermal behavior over a 20-minute session.
- **Zero repeatability:** repeat the 5-shot zero several times and compare offsets; verify that corrected shots land within tolerance.
- **Usability:** have a new user complete first run unaided and time it.

* **Two-player attribution:** test split-screen mode with two red lasers, including strikes near the divider; test color mode once a green laser is available (alone, in alternation and at the same time).
* **Adaptive performance:** run a full level with detection on and confirm the game lowers quality before detection misses strikes.

## 13. Roadmap (proposed order)

| Milestone | Scope |
| --- | --- |
| M0 - Detection prototype | Webcam page that finds a laser flash and shows camera and screen coordinates, with debug overlay. Measure the DryFireMag pulse length (the Blackbeard's is 60 ms) and the brightness of both lasers at 30 and 60 fps on a Pixel 8. Decide whether the browser pipeline is accurate enough. |
| M1 - Mapping and zeroing | Corner-marker mapping, homography, residual check, 5-shot zero flow, verification, per-profile storage. |
| M2 - Game core | JSON level loader and validator, layered 2D renderer (PixiJS compared with plain Canvas 2D), one level, enemies, health, ammo, on-screen reload spot, scoring, HUD (single player first). |
| M3 - Android phone path | Mirrored-display workflow, PWA, wake lock, camera constraints, performance tuning, HDMI setup guide. |
| M4 - Campaign and polish | Three levels, checkpoints, pickups, bosses, two-player, difficulty presets, zero check mode, stats, sound effects, setup wizard hardening. |
| ~~M5 - Reload card~~ | Dropped: the on-screen reload spot stays the only reload (6.4). |
| M6 - Beta | Pack loading from a hosted index and user files, test matrix, bug fixes, documentation, feedback loop. |
| Later | Two-distance zero, lens correction, trigger/audio gate, extra modes, visual level editor with the two-player balance score, music and voice, other animation formats, larger hosted pack library. |

Ideas not yet scheduled, such as a level built on Freedoom's open graphics and sounds, are kept in [todo.md](todo.md).

### 13.1 M0 prototype plan

**Question M0 answers:** can a browser camera pipeline find laser strikes on a screen accurately and fast enough, on the Pixel 8 and on a desktop webcam? Everything else in the spec depends on this.

**What gets built:** one static test page, served over HTTPS, with no game, no zeroing and no polished screens:

- Camera picker, with a readout of the resolution, frame rate and exposure capabilities the browser reports.
- Exposure controls (manual exposure mode and time) when the camera offers them.
- Live preview with a detection overlay and a readout of frame interval, jitter and processing time per frame.
- A simple screen mapping with four draggable corner handles (automatic corner flashing comes in M1).
- A strike log: time, camera position, screen position and confidence for every detection, exportable as JSON.
- A fixed set of target dots on the screen for accuracy tests, and a content mode that plays bright and red-heavy test content for false-positive tests.
- Video clip recording so every test can be replayed offline later. These clips become the test fixtures.

**Setup:** Pixel 8 on a tripod with Chrome, a TV or monitor driven by a USB-C to HDMI adapter showing the page (Profile A), and later a USB webcam on a computer (Profile B). Dim room. Every test follows the safety checklist: firearm unloaded, no live ammunition in the room, laser trainer only.

**Equipment checklist for Profile A**

- A USB-C to HDMI adapter or cable that supports DisplayPort Alt Mode (not a charge-only cable, and not a DisplayLink dock). Pixel 8 and newer gained DisplayPort output mirroring in 2024, and the Google Store has sold a 6 ft Cable Matters USB-C to HDMI cable (4K at 60 Hz) for Pixel phones. Check current price and stock.
- A long HDMI cable, about 15 ft or more, if the phone sits at the shooting position: the adapter plugs into the phone and the HDMI cable runs to the display.
- A TV or monitor with an HDMI input. A matte screen is better for glare; a matte screen protector is an option for a glossy TV.
- A phone tripod or clamp that holds the Pixel in landscape with the camera facing the screen.
- For the 20-minute load test (E8): a USB-C hub with DisplayPort Alt Mode and power passthrough, so the phone can charge while it outputs video. Charging adds heat, so run the test both ways if possible.
- A gun rest or sandbag for the repeatability test (E5), and a second phone that can film at a high frame rate for the optional latency test (E7).
- For Profile B: a computer and a USB webcam, preferably one that offers 60 fps at 720p.

**Tests that need no HDMI setup:** the laser pulse length (E2) can be measured now by filming a laser flash on any laptop or monitor with the Pixel's own camera in slow motion and counting frames.

**Experiments**

| # | Experiment | Procedure | Measures |
| --- | --- | --- | --- |
| E1 | Camera capabilities | Open the page on the Pixel 8 and the webcam | Maximum frame rate at 720p and 1080p, whether manual exposure works, exposure range, which lenses appear |
| E2 | Pulse capture | Fire each laser at the screen from the normal distance at 30 and 60 fps, with automatic exposure and with short manual exposures | Pulse length in frames, DryFireMag pulse length in ms (the Blackbeard is 60 ms), spot size and peak brightness |
| E3 | Detection rate | 100 single shots per laser at a fixed distance, on mid-gray and on bright game-like content | Detection rate and missed shots |
| E4 | Fast strings | Blackbeard at its maximum fire rate in strings of ten, at 30 and 60 fps and several exposures | How many strikes are separated correctly (tests 8.3) |
| E5 | Position repeatability | Rest the gun on a support aimed at a target dot and fire ten shots without moving, for nine dots across the screen | Spread of detected positions per dot and across the screen (detector noise and mapping error) |
| E6 | False positives | Five minutes of game-like content with red elements and flashes, no laser | False detections per five minutes |
| E7 | Latency | Film the laser flash and the on-screen marker together with a second phone at high frame rate and count frames between them (optional) | Flash-to-marker delay |
| E8 | Sustained load | Run detection for 20 minutes at 720p and 30 fps and at 60 fps | Processing time per frame, dropped frames, whether frame rate falls over time as the phone warms |
| E9 | Webcam path | Repeat E1 to E6 on a desktop webcam | Same as above |
| E10 | Screen surface | Repeat E3 on a glossy and a matte screen, if both are available | Glare and detection differences |

**Success thresholds (proposals, from the requirements in section 11)**

- Detection rate 95% or better for single shots at 30 fps with each laser in a dim room.
- Fewer than one false detection per five minutes of game-like content.
- Position repeatability (E5) of about 3 mm standard deviation or better on a 55-inch screen at 10 ft.
- Blackbeard strings at maximum fire rate: 90% or more of strikes separated at 60 fps with a short exposure. The 30 fps result is recorded either way.
- Flash-to-marker delay of 150 ms or less.
- Detector time of 8 ms or less per frame on the Pixel 8 at 720p, with no sustained frame rate drop over 20 minutes.

**Decision after M0**

- If single-shot detection, repeatability and false positives pass at 30 fps, move to M1.
- If they only pass at 60 fps, or only with manual exposure, those become setup requirements and the setup wizard enforces them.
- If neither works, the fallbacks to evaluate are a lower-noise resolution, the microphone click as a confirming signal, or a small native companion app for the camera (a last resort that changes the project's scope).

**Outputs that feed back into the spec:** the DryFireMag pulse length, the real debounce default, the exposure limits for the setup wizard, detector settings, the confirmed frame rate and resolution to request, and the recorded test clips.

**Steps**

1. Build the capture and diagnostics page with a first detector.
2. Run E1 to E4 on the Pixel 8 and share the logs and clips.
3. Run E5 to E8, then the webcam path (E9) and the screen surface test (E10).
4. Write up the results, tune the detector, and update the spec numbers.

## 14. Open questions

1. Both owned lasers are red. The Blackbeard pulse is 60 ms; the DryFireMag pulse still needs to be measured (M0).
2. ~~Display: TV, monitor, or projector? Glossy versus matte changes the glare risk.~~ Decided: a TV to start.
3. ~~Pistols (DryFireMag) and rifles (Blackbeard) are both in scope: ship both in the MVP, or one first?~~ Decided: both, the DryFireMag and the Blackbeard lasers.
4. Which 2D renderer: PixiJS or plain Canvas 2D? A short comparison during M2 would settle it.
5. Should the camera phone also be the device running the game (as assumed here), or do you want the option of a separate controller device?
6. Hosting and distribution: free static hosting versus a branded site; any plan to monetize?
7. ~~Do you want the physical reload card on day one if the on-screen spot proves awkward in practice?~~ Decided: no reload card.
8. ~~Should the Help screen link back to the safety checklist for anyone who wants to read it again?~~ Decided: How to play repeats the safety notice.

Added in v0.2:

- Full JSON schema design: scenes, actors, weapons, strings, branching conditions and manifest.
- How will CC0 and AI-generated assets in hosted packs be vetted and attributed, and what rules apply to user-supplied packs?
- Two-player edge cases: both players firing in the same frame, and a strike with an ambiguous color.
- Hosting is GitHub Pages for now. What is the plan if hosted packs outgrow the 1 GB site limit, and is monetization planned, given Pages is not meant for running a business?

* Color mode needs a green laser to test and none is owned yet. Which green laser or cartridge could be used, and how will its pulse behavior be measured? For split-screen mode, should the engine mirror one-player spawns into the second half automatically, or do level authors place spawns for both halves?
* Screen size and distance: confirm the approach in 7.5 (entered size or reference card, distance from corner geometry) and the focal length handling on a Pixel 8 in M1.

- Balance score: confirm the metric weights and band thresholds with playtests, and decide whether to add handicap options for players of different skill.

* The tutorial is Basic Training (6.13). Decided: a pack tagged `tutorial` is listed first until it has been played on the device, then last (kept per device). Pack search still needs a decision.
* Should the split-screen divider line stay visible during play (the wireframe shows a thin dashed line), or not be drawn at all?

## 15. Sources reviewed

- Dry Fire Online - https://www.dryfireonline.com/index.php
- Interactive Gun Range setup page - https://interactivegunrange.com/setup/
- iMarksman shop - https://shop.imarksman.com/
- Dry Fire Ninja - https://dryfire.ninja/ (app at https://app.dryfire.ninja/ not opened)
- LASR - https://www.lasrapp.com/ (site returned an error; used The Truth About Guns and Athlon Outdoors coverage)
- ShootOFF wiki: Getting Started, How Shot Detection Works, Point of Impact Adjustment - https://github.com/phrack/ShootOFF/wiki/Getting-Started
- Virtual-Shot - https://virtual-shot.com/
- Mantis - search excerpts only (see list below); no Mantis page opened in full
- App Store listings for LaserHIT, iDryfire and DryFireOnline (secondary)

Added after the Pixel and laser details were confirmed (search excerpts, pages not opened in full):

- Pixel 8 DisplayPort: [Android Authority, June 2024](https://www.androidauthority.com/google-pixel-8-displayport-support-june-feature-drop-3450476) and [9to5Google on the Pixel USB-C to HDMI cable](https://9to5google.com/2024/09/24/pixel-usb-c-hdmi-cable/)
- DryFireMag laser: [Laser Ammo Smart DryFireMag user guide](https://www.laserammo.com/product/files/User%20Guide%20Laser%20Ammo%20Smart%20DryFireMag-%20Rev%20Feb%2024.pdf) and [Recoil review](https://www.recoilweb.com/maximize-your-dry-fire-results-smart-dryfiremag-mantisx-185157.html)
- Mantis Blackbeard and Laser Academy: [Task & Purpose review](https://taskandpurpose.com/gear/mantis-blackbeard-review), [Pew Pew Tactical review](https://www.pewpewtactical.com/mantis-blackbeardx-review.md) and [MantisX FAQ](https://mantisx.com/pages/faq)

* Depth estimation (search excerpts): [Depth Anything V2 repository](https://github.com/DepthAnything/Depth-Anything-V2) and the [onnx-community browser build of the Small model](https://huggingface.co/onnx-community/depth-anything-v2-small)
