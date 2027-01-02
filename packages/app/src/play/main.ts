/**
 * Play test page: loads a hosted pack, validates it, and plays its campaign with the engine, drawn in
 * Canvas 2D. Laser strikes come from the camera (laser-ui.ts); clicks and taps also shoot.
 */
import { formatMessages, packRoot, resolveRules, validatePack, type Campaign, type Level, type Pack, type Sheet } from '@dfl/schema';
import { ASPECT, bannerFont, ease, Game, GRENADE_SPOT, layerTransform, messageOn, messageY, nextNode, parallax, RELOAD_SPOT, spriteBox, spotsFor, SURVIVAL_RANKS, zonesFor, type Difficulty, type Outgoing, type Sprite, type Transition, type View, type Cam3, type CoverPoly } from '@dfl/engine';

import { clipCover, coverOver } from '../world/cover.ts';
import { WorldView } from '../world/view.ts';
import { loadModel } from '../world/actors.ts';
import { capImage } from '../glare.ts';
import { decodeImages, fetchIndex, fetchPack, fileUrl, orderPacks, withCoreFetched, isAudio, listSaved, loadPlaytest, loadSaved, readFolder, removeSaved, savePack, unzip, type IndexEntry, type PackFiles, type Playtest, type SavedPack } from '../packio.ts';
import { BAR, barButton, barLayout, barPicture, drawStatusBar, panelPoint } from './statusbar.ts';
import { checkShot, cornersBeforePlay, delayText, drawScreen, initLaser, laser, mask, masked, resumeCamera, screen, startCheck, zeroBeforePlay, zeroShot } from './laser-ui.ts';
import { masterOut, synth } from './foley.ts';
import { readMidi, type Song } from './midi.ts';
import { MusicPlayer } from './music.ts';
import { drawStats, FrameStats } from './fps.ts';
import { keepAwake, pageHost } from './wake.ts';
import { addRun, byLevel, clearRuns, loadRuns, solo, totals, versusBest, type Run } from './stats.ts';
import { levelCount, levelFacts, levelRecord, packLine } from './levelinfo.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;

let index: IndexEntry[] = [];
/** Set when the built-in pack list could not be fetched (no network): the player's own packs still show. */
let offline = false;
/** Set when the editor opened this page to play-test a level from a scene (play.html?playtest). */
let playtest: Playtest | null = null;
let pack: Pack | null = null;
/** The open pack's files, and where it was fetched from (null for one loaded from a file or the device). */
let packFiles: PackFiles = new Map();
let packEntry: IndexEntry | null = null;
/** 3D model files fetched for the open pack, by path. */
const modelBytes = new Map<string, Uint8Array>();
const images = new Map<string, ImageBitmap>();
/**
 * Frames of what can be shot, and effect images, with their highlights pressed down (glare.ts): made the
 * first time each is drawn (a whole pack's sheets at once would take seconds), cleared with the pack.
 */
const glareFree = new Map<string, HTMLCanvasElement>();
function noGlare(img: ImageBitmap, key: string, rect?: { x: number; y: number; w: number; h: number }, desaturate = 0) {
  let c = glareFree.get(key);
  if (!c) glareFree.set(key, (c = capImage(img, desaturate, rect)));
  return c;
}
const audioBytes = new Map<string, ArrayBuffer>();
const sounds = new Map<string, AudioBuffer>();
/** The pack's MIDI songs by path, read when first played. */
const musicBytes = new Map<string, Uint8Array>();
const songs = new Map<string, Song | null>();
/** Plays the level's song (level music) through the same limiter as the sounds. */
let music: MusicPlayer | null = null;
/** Music level before each song's own volume: about 10 dB under the sound effects. */
const MUSIC_LEVEL = 0.35;
/** Whether music plays: a choice kept on this device. */
const MUSIC_KEY = 'dfl-music';
/** Actors with 3D models drawn live in world levels (a test): on or off. */
const LIVE3D_KEY = 'dfl-live3d';
// 3D models for the actors in world levels: the player's choice for this pack, else their choice from before
// it was kept per pack (off stays off), else the pack's own default (on unless it says otherwise).
/** Shows the 3D actors option's state (for the pack now open). */
let draw3d = () => {};
const live3dKey = () => `${LIVE3D_KEY}:${pack?.manifest.id ?? ''}`;
const live3d = () => {
  const own = store().getItem(live3dKey());
  if (own) return own === 'on';
  if (store().getItem(LIVE3D_KEY) === 'off') return false;
  return pack?.manifest.actors_3d ?? true;
};
const musicOn = () => store().getItem(MUSIC_KEY) !== 'off';
let audio: AudioContext | null = null;
/** Where every sound goes: the limiter in front of the speakers. */
let out: AudioNode | null = null;

let game: Game | null = null;
/** The 3D set of the level being played, when it is a world level. */
let world: WorldView | null = null;
/** The frame rate counter: F shows it, and play.html?fps starts with it shown. */
const stats = new FrameStats();
let showFps = new URLSearchParams(location.search).has('fps');
let campaign: Campaign | null = null;
let nodeId = '';
let paused = false;
let showZones = false;
/** The test version of the page (play.html?dev, or a play-test from the editor): hit zones, keys, pack messages. */
const dev = new URLSearchParams(location.search).has('dev') || new URLSearchParams(location.search).has('playtest');
/** Choices on the start menu. */
const PLAYERS_KEY = 'dfl-players';
const opts = { difficulty: 'normal' as Difficulty, campaign: '', node: '', fullScreen: true, zones: false, players: (store().getItem(PLAYERS_KEY) === '2' ? 2 : 1) as 1 | 2 };

// ---------- Loading ----------

async function loadIndex() {
  if (new URLSearchParams(location.search).has('playtest')) {
    playtest = await loadPlaytest();
    if (!playtest) throw new Error('No play-test found: open it from the level editor.');
    showMenu('pack');
    $('back').hidden = true;
    await loadFiles(new Map(playtest.files), playtest.label);
    return;
  }
  try {
    const all = await fetchIndex();
    index = orderPacks(all, tutorialPlayed(all));
  } catch {
    index = [];
    offline = true;
  }
  await packTiles();
}

/** The first menu: a big tile for each pack, with its name and preview picture. */
async function packTiles() {
  const box = $('packTiles');
  for (const i of box.querySelectorAll<HTMLImageElement>('.own img')) URL.revokeObjectURL(i.src);
  box.replaceChildren(
    ...index.map((p) => {
      const b = document.createElement('button');
      b.className = 'tile';
      b.innerHTML = '<img alt=""><b></b><p class="rec"></p>';
      b.querySelector('b')!.textContent = p.id;
      Object.assign(b.dataset, { pack: p.id, levels: String(levelCount(p.files)) });
      b.onclick = () => {
        showMenu('pack');
        loadPack(p.id).catch((e) => ($('pname').textContent = `Could not load ${p.id}: ${e}`));
      };
      return b;
    }),
    ...(await savedPacks()).map(savedTile),
    ...(offline ? [offlineTile()] : []),
    loadTile(),
  );
  packRecords();
  pagePacks();
  // Names and pictures from each pack's manifest, without loading the whole pack.
  await Promise.all(
    index.map(async (p, i) => {
      try {
        const m = (await (await fetch(`${p.path}manifest.json`)).json()) as { name?: string; preview?: string };
        const tile = box.children[i] as HTMLElement;
        if (m.name) tile.querySelector('b')!.textContent = m.name;
        if (m.preview && p.files.includes(m.preview)) tile.querySelector('img')!.src = `${p.path}${m.preview}`;
        else tile.querySelector('img')!.remove();
      } catch {
        /* the tile keeps its id */
      }
    }),
  );
}

/** Each pack card's line: its levels and the player's best, from the stats (again after each level played). */
function packRecords() {
  const runs = solo(loadRuns(store()));
  for (const t of $('packTiles').querySelectorAll<HTMLElement>('[data-pack], [data-levels]')) {
    const p = t.querySelector('p.rec');
    if (p) p.textContent = packLine(t.dataset.levels ? +t.dataset.levels : null, runs, t.dataset.pack ?? null, markText);
  }
}

/** Which page of pack cards shows, and how many fit across (spec 10.1: big arrows, no scrolling). */
let packPage = 0;
function pagePacks() {
  const box = $('packTiles');
  if (!box.clientWidth) return; // not showing: laid out when it is
  const tiles = [...box.children] as HTMLElement[];
  const per = Math.max(1, Math.min(4, Math.floor(box.clientWidth / 300) || 1));
  const pages = Math.max(1, Math.ceil(tiles.length / per));
  packPage = ((packPage % pages) + pages) % pages;
  box.style.setProperty('--per', String(per));
  tiles.forEach((t, i) => (t.hidden = Math.floor(i / per) !== packPage));
  $<HTMLButtonElement>('pPrev').disabled = $<HTMLButtonElement>('pNext').disabled = pages < 2;
  $('pPage').textContent = pages > 1 ? `${packPage + 1} of ${pages}` : '';
}
// The arrows wrap around, so either one reaches every page.
$('pPrev').onclick = () => {
  packPage--;
  pagePacks();
};
$('pNext').onclick = () => {
  packPage++;
  pagePacks();
};
addEventListener('resize', pagePacks);

/** The player's own packs kept on this device, or none where the browser offers no storage. */
async function savedPacks(): Promise<SavedPack[]> {
  try {
    return await listSaved();
  } catch {
    return [];
  }
}

const sizeText = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`);

/** A tile for a pack the player loaded before: Open, or Remove (pressed twice, so a stray shot cannot remove it). */
function savedTile(s: SavedPack): HTMLElement {
  const t = document.createElement('div');
  t.className = 'tile own';
  t.innerHTML = '<img alt=""><b></b><p class="rec"></p><p></p><div class="choices"><button class="big">Open</button><button class="big">Remove</button></div>';
  const img = t.querySelector('img')!;
  if (s.preview) img.src = URL.createObjectURL(new Blob([s.preview as BlobPart]));
  else img.remove();
  t.querySelector('b')!.textContent = s.key;
  if (s.id) t.dataset.pack = s.id;
  if (s.levels) t.dataset.levels = String(s.levels);
  t.querySelector('p:not(.rec)')!.textContent = `On this device: version ${s.version}, ${sizeText(s.bytes)}`;
  const [openB, removeB] = t.querySelectorAll('button');
  openB!.onclick = () => {
    showMenu('pack');
    $('pname').textContent = `Loading ${s.key}…`;
    $('pdesc').textContent = '';
    $<HTMLButtonElement>('go').disabled = true;
    loadSaved(s.key)
      .then((f) => (f ? loadFiles(f, s.key) : Promise.reject(new Error('it is no longer on this device'))))
      .catch((e) => ($('pname').textContent = `Could not open ${s.key}: ${e instanceof Error ? e.message : String(e)}`));
  };
  removeB!.onclick = () => {
    if (removeB!.textContent === 'Remove') {
      removeB!.textContent = 'Press again to remove';
      setTimeout(() => (removeB!.textContent = 'Remove'), 4000);
      return;
    }
    void removeSaved(s.key).then(packTiles);
  };
  return t;
}

/** Shown in place of the built-in packs when they could not be fetched. */
function offlineTile(): HTMLElement {
  const t = document.createElement('div');
  t.className = 'tile load';
  t.innerHTML = '<b>No connection</b><p>The built-in packs need a connection. Your own packs on this device, and a pack loaded from a zip, still work.</p>';
  return t;
}

/** The last tile: Load pack, for a pack of the player's own, as a zip or a folder on this computer (or a zip dropped on the page). */
function loadTile(): HTMLElement {
  const t = document.createElement('div');
  t.className = 'tile load';
  t.innerHTML = '<b>Load pack</b><p>Your own pack from this device: a zip of it, or its folder. You can also drop a zip here. It is kept here, so it opens again without the file, also offline.</p><div class="choices"><button class="big">Zip file…</button><button class="big">Folder…</button></div>';
  const [zipB, dirB] = t.querySelectorAll('button');
  zipB!.onclick = () => $('zipInput').click();
  dirB!.onclick = () => $('dirInput').click();
  return t;
}

/** Opens a pack the player picked, in the pack menu like a hosted one. */
async function loadOwn(read: () => Promise<{ files: PackFiles; name: string }>) {
  showMenu('pack');
  $('pname').textContent = 'Loading…';
  $('pdesc').textContent = '';
  $('msgs').hidden = true;
  $<HTMLImageElement>('pimg').hidden = true;
  $<HTMLButtonElement>('go').disabled = true;
  try {
    const { files, name } = await read();
    const root = packRoot(files);
    if (!root.has('manifest.json')) throw new Error('it has no manifest.json. Pick the pack folder itself, or a zip of it');
    if (!(await loadFiles(root, name))) return;
    const m = pack!.manifest;
    try {
      // With the core items it uses, so it opens offline too.
      await savePack(packFiles, m);
      $('pdesc').textContent += ' Kept on this device: it is in the pack list from now on, also offline.';
      void packTiles();
    } catch {
      $('pdesc').textContent += ' This browser could not keep it, so load it again next time.';
    }
  } catch (e) {
    $('pname').textContent = `Could not load the pack: ${e instanceof Error ? e.message : String(e)}`;
  }
}

const loadZip = (f: File) => loadOwn(async () => ({ files: await unzip(new Uint8Array(await f.arrayBuffer())), name: f.name.replace(/\.zip$/i, '') }));
$<HTMLInputElement>('zipInput').onchange = (e) => {
  const i = e.target as HTMLInputElement;
  const f = i.files?.[0];
  i.value = '';
  if (f) void loadZip(f);
};
$<HTMLInputElement>('dirInput').onchange = (e) => {
  const i = e.target as HTMLInputElement;
  const l = [...(i.files ?? [])];
  i.value = '';
  if (l.length) void loadOwn(async () => {
    const { files, folder } = await readFolder(l);
    return { files, name: folder };
  });
};
// A zip dropped anywhere on the pack menu.
$('mPacks').addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
$('mPacks').addEventListener('drop', (e) => {
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  e.preventDefault();
  void loadZip(f);
});

/** Which start menu shows: the packs, or the chosen pack's options. */
function showMenu(which: 'packs' | 'pack' | 'stats' | 'clear') {
  $('mPacks').hidden = which !== 'packs';
  $('mPack').hidden = which !== 'pack';
  $('mStats').hidden = which !== 'stats';
  $('mClear').hidden = which !== 'clear';
  if (which === 'packs') {
    packRecords();
    pagePacks();
  }
}

/** A row of big buttons, one lit: for choices that would otherwise be drop-downs. */
function choiceRow(box: HTMLElement, items: [string, string][], get: () => string, set: (v: string) => void) {
  const draw = () => {
    box.replaceChildren(
      ...items.map(([v, label]) => {
        const b = document.createElement('button');
        b.className = `big${get() === v ? ' on' : ''}`;
        b.textContent = label;
        b.onclick = () => {
          set(v);
          draw();
        };
        return b;
      }),
    );
  };
  draw();
}

/** The players picked on the start card, where the pack plays split screen (spec 6.7.1); one otherwise. */
function chosenPlayers(): 1 | 2 {
  return opts.players === 2 && pack?.manifest.modes.includes('split') ? 2 : 1;
}

/**
 * Players for a level: two where they were picked and the level plays split screen. A match stage is one
 * shooter's, and color mode (red and green lasers) waits for a green laser profile (spec 6.7.1), so neither
 * is offered.
 */
function playersFor(level: Level): 1 | 2 {
  if (chosenPlayers() < 2 || !(level.modes ?? pack!.manifest.modes).includes('split')) return 1;
  return resolveRules(pack!.rules, level).match ? 1 : 2;
}

/** The Players option: one, or two on a split screen; shown for packs that play split screen. */
function playerButtons() {
  const b = $('playersBtn');
  b.hidden = !pack?.manifest.modes.includes('split') || !!playtest;
  b.textContent = opts.players === 2 ? 'Players: 2, split screen' : 'Players: 1';
  b.classList.toggle('on', opts.players === 2);
  b.onclick = () => {
    opts.players = opts.players === 2 ? 1 : 2;
    store().setItem(PLAYERS_KEY, String(opts.players));
    playerButtons();
    levelButtons();
  };
}

function optionButtons() {
  choiceRow($('diffTiles'), [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], () => opts.difficulty, (v) => {
    opts.difficulty = v as Difficulty;
    levelAbout();
  });
  const toggle = (id: string, label: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = $(id);
    const draw = () => {
      b.textContent = `${label}: ${get() ? 'on' : 'off'}`;
      b.classList.toggle('on', get());
    };
    b.onclick = () => {
      set(!get());
      draw();
    };
    draw();
    return draw;
  };
  toggle('fsBtn', 'Full screen', () => opts.fullScreen, (v) => (opts.fullScreen = v));
  toggle('musicBtn', 'Music', musicOn, (v) => store().setItem(MUSIC_KEY, v ? 'on' : 'off'));
  toggle('zonesBtn', 'Hit zones', () => opts.zones, (v) => (opts.zones = v));
  draw3d = toggle('live3dBtn', '3D actors', live3d, (v) => {
    store().setItem(live3dKey(), v ? 'on' : 'off');
    if (!world) return;
    if (v) void liveModels(world);
    else world.actors.dispose();
  });
  $('helpBtn').onclick = () => {
    $('help').hidden = !$('help').hidden;
    $('helpBtn').classList.toggle('on', !$('help').hidden);
  };
  $('back').onclick = () => showMenu('packs');
  for (const e of document.querySelectorAll<HTMLElement>('.dev')) e.hidden = !dev;
}
optionButtons();

async function loadPack(id: string) {
  const entry = index.find((p) => p.id === id)!;
  $('pname').textContent = `Loading ${id}…`;
  $<HTMLButtonElement>('go').disabled = true;
  const files = await fetchPack(entry, { models: false });
  await loadFiles(files, id);
  packEntry = entry;
}

/** Validates and opens a pack in the pack menu; false when it has errors and cannot be played. */
async function loadFiles(own: PackFiles, id: string): Promise<boolean> {
  $<HTMLButtonElement>('go').disabled = true;
  // The core library items it uses (its own win); 3D models come later, with the 3D actors option.
  const files = await withCoreFetched(own, { models: false });
  // 3D models are fetched only for the 3D actors option, when a world level needs them: not checked here.
  const r = validatePack(files, { models: false });
  const msgs = $('msgs');
  // The pack check is for pack makers: shown on the test page, or when the pack does not load.
  msgs.hidden = !r.messages.length || (!dev && !!r.pack);
  msgs.textContent = r.messages.length ? `Pack check: ${r.ok ? 'loads' : 'does not load'}\n${formatMessages(r.messages)}` : '';
  if (!r.pack) {
    $('pname').textContent = `${id} has errors`;
    return false;
  }
  pack = r.pack;
  packFiles = files;
  packEntry = null;
  modelBytes.clear();
  // The 3D actors option shows for packs with models.
  $('live3dBtn').hidden = ![...pack.actors.values(), ...(pack.pickups?.pickups ?? [])].some((a) => a.model);
  draw3d();
  images.clear();
  glareFree.clear();
  audioBytes.clear();
  sounds.clear();
  musicBytes.clear();
  songs.clear();
  // Images that fail to decode are drawn as nothing rather than stopping the whole pack.
  const dec = await decodeImages(files);
  for (const [f, b] of dec.images) images.set(f, b);
  const broken = dec.broken;
  for (const [f, b] of files) if (isAudio(f)) audioBytes.set(f, b.slice().buffer);
  for (const [f, b] of files) if (/\.mid$/i.test(f)) musicBytes.set(f, b);
  if (broken.length) {
    msgs.hidden = false;
    msgs.textContent += `${msgs.textContent ? '\n' : ''}This browser could not decode: ${broken.join(', ')}`;
  }
  const m = pack.manifest;
  $('pname').textContent = playtest ? 'Play-test' : m.name;
  $('pdesc').textContent = playtest ? `${id}. Changes in the editor need a new play-test from there.` : `${m.description ?? ''} Version ${m.version} by ${m.author}.`;
  const img = $<HTMLImageElement>('pimg');
  if (m.preview && files.has(m.preview)) {
    // From the bytes already fetched and checked, not a second request.
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.src = URL.createObjectURL(new Blob([files.get(m.preview)! as BlobPart]));
    img.hidden = false;
  } else img.hidden = true;
  // A pack with more than one campaign (such as a second art style) lets the player pick.
  opts.campaign = m.strings[0]!;
  campButtons();
  playerButtons();
  $('campGroup').hidden = playtest !== null || m.strings.length < 2;
  opts.node = '';
  levelButtons();
  $<HTMLButtonElement>('go').disabled = false;
  return true;
}

/** A button per campaign of the pack; picking one starts it from its first level again. */
function campButtons() {
  choiceRow($('campTiles'), pack!.manifest.strings.map((sid) => [sid, pack!.strings.get(sid)?.name ?? sid]), () => opts.campaign, (v) => {
    opts.campaign = v;
    opts.node = '';
    levelButtons();
  });
}

/** A button per level of the chosen campaign, in its order: the campaign starts at the one lit (its start unless picked). */
function levelButtons() {
  if (!pack || playtest) return void ($('lvlGroup').hidden = true);
  const c = chosenCampaign();
  if (!c.nodes.some((n) => n.id === opts.node)) opts.node = c.start;
  choiceRow($('lvlTiles'), c.nodes.map((n, i) => [n.id, `${i + 1}. ${pack!.levels.get(n.level)?.name ?? n.level}`]), () => opts.node, (v) => {
    opts.node = v;
    levelAbout();
  });
  $('lvlGroup').hidden = c.nodes.length < 2;
  levelAbout();
  // Where the buttons are, in the help.
  const bar = statusBar();
  const two = chosenPlayers() > 1;
  $('helpReload').innerHTML = two
    ? 'Two players: player 1 has the <b>left</b> half of the screen and player 2 the <b>right</b>, each with their own <b>RELOAD</b> in their bottom corner. When one is down, the other shoots the whole screen until the wave is cleared.'
    : bar ? 'Shoot the <b>AMMO</b> panel on the bar under the picture to reload.' : 'Shoot <b>RELOAD</b> in the bottom right corner to reload.';
  $('helpGrenade').textContent = two
    ? 'Grenades: shoot your grenade button, beside your RELOAD, to arm one, then shoot where it should land. It goes over cover.'
    : bar
      ? 'Grenades: shoot the GRENADE panel on the bar to arm one, then shoot where it should land. It goes over cover.'
      : 'Grenades: shoot the grenade button in the bottom left to arm one, then shoot where it should land. It goes over cover.';
}

/** The lit level's info: what it is and who made it, what is in it, and the player's best at this difficulty. */
function levelAbout() {
  if (!pack || playtest) return void ($('lvlInfo').hidden = true);
  const c = chosenCampaign();
  const level = pack.levels.get(c.nodes.find((n) => n.id === opts.node)?.level ?? '');
  if (!level) return void ($('lvlInfo').hidden = true);
  const a = level.about;
  $('lvlAbout').textContent = [a?.description, a?.author && `By ${a.author}.`].filter(Boolean).join(' ');
  const single = chosenPlayers() > 1 && playersFor(level) < 2 ? ' One player only: a match stage, or a level not made for split screen.' : '';
  $('lvlFacts').textContent = `${level.name}: ${levelFacts(pack, level, playersFor(level)).join(', ')}.${single}`;
  const rec = levelRecord(solo(loadRuns(store())), pack.manifest.id, level.id, opts.difficulty);
  const diff = DIFF[opts.difficulty] ?? opts.difficulty;
  $('lvlBest').textContent = rec
    ? `Your best on ${diff}: ${markText(rec.best)}, ${rec.best.shots ? Math.round((100 * rec.best.hits) / rec.best.shots) : 0}% hits. Played ${rec.plays === 1 ? 'once' : `${rec.plays} times`}, most recently ${ago(rec.last.at)}.`
    : `Not played on ${diff} yet.`;
  $('lvlInfo').hidden = false;
}

/** The campaign picked on the start card, or the pack's first. */
function chosenCampaign() {
  const sid = opts.campaign;
  return pack!.strings.get(pack!.strings.has(sid) ? sid : pack!.manifest.strings[0]!)!;
}

/**
 * Sound needs a real click, tap or key to start; a laser shot on a menu is not one. So the audio context
 * starts at the first real one (the laser setup needs a click anyway), and Start decodes the pack's sounds.
 */
function unlockAudio() {
  audio ??= new AudioContext();
  out ??= masterOut(audio);
  music ??= new MusicPlayer(audio, out, MUSIC_LEVEL);
  if (audio.state === 'suspended') audio.resume().catch(() => {});
}
addEventListener('pointerdown', unlockAudio, { capture: true });
addEventListener('keydown', unlockAudio, { capture: true });
// Laser play goes minutes without a touch: keep the screen from dimming and locking.
keepAwake(pageHost());

async function startAudio() {
  unlockAudio();
  await Promise.all(
    [...audioBytes].filter(([f]) => !sounds.has(f)).map(async ([f, b]) => {
      try {
        sounds.set(f, await audio!.decodeAudioData(b.slice(0)));
      } catch {
        /* a browser without this codec plays the game silently */
      }
    }),
  );
}

// ---------- Flow ----------

function startCampaign() {
  if (!pack) return;
  if (playtest) return startLevel();
  campaign = chosenCampaign();
  // From the level picked on the start card; the campaign carries on from there.
  nodeId = campaign.nodes.some((n) => n.id === opts.node) ? opts.node : campaign.start;
  startLevel();
}

function startLevel() {
  const level = playtest ? playtest.level : campaign!.nodes.find((n) => n.id === nodeId)!.level;
  const lv = pack!.levels.get(level);
  const players = lv ? playersFor(lv) : 1;
  // Two players have the HUD over the picture, each on their own side: a status bar is one player's.
  game = new Game(pack!, level, { difficulty: opts.difficulty, startScene: playtest?.scene, players, spots: statusBar(players) ? 'bar' : 'picture' });
  levelMusic(game.level);
  if (!game.level.world) {
    world?.dispose();
    world = null;
  } else if (world?.key !== WorldView.keyOf(game.level)) {
    world?.dispose();
    world = new WorldView(game.level, images);
    // On the page under the sprite canvas, which leaves the picture clear over it: no copy each frame.
    const c = world.canvas;
    c.style.cssText = 'position:fixed;inset:auto;pointer-events:none;visibility:hidden';
    cv.before(c);
    if (live3d()) void liveModels(world);
  }
  // What hides things placed in other scenes: the set's wall faces and buildings, from above.
  if (world) game.setOccluders([...world.plan.edges, ...world.plan.blocks.map((b) => [...b, b[0]!])]);
  particles = [];
  floaters = [];
  markers = [];
  hurtFlash = 0;
  hurtSide = [0, 0];
  partnerNote = null;
  grinUntil = 0;
  for (const id of ['start', 'down', 'done', 'paused']) $(id).hidden = true;
  paused = false;
  laser.resetBackground();
  mask.clear();
}

function toMenu() {
  game = null;
  music?.stop();
  for (const id of ['down', 'done', 'paused']) $(id).hidden = true;
  $('start').hidden = false;
  levelAbout();
}

/** Set once the zero screen has been shown this session, so later plays start straight away. */
let zeroOffered = false;
$('go').onclick = async () => {
  showZones = dev && opts.zones;
  if (opts.fullScreen) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  await startAudio();
  // The session's first play starts with the zero screen (spec 7.2), with the camera turned back on if it
  // was set up before. Without a camera, play is by touch or mouse and needs no zero.
  if (!zeroOffered && (await resumeCamera())) {
    zeroOffered = true;
    await zeroBeforePlay(chosenPlayers());
  }
  // The phone moved since its camera found the screen: find the corners again first.
  await cornersBeforePlay();
  startCampaign();
};
// The safety notice covers the menu at the start of every session (spec 10.2).
$('safeOk').onclick = () => ($('safety').hidden = true);
$('resume').onclick = async () => {
  if (opts.fullScreen && !document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  setPaused(false);
};
// The start menu's own Full screen button; it reads Exit full screen while the page is full screen.
$('fsGo').onclick = () => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
};
const fsLabel = () => ($('fsGo').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen');
document.addEventListener('fullscreenchange', fsLabel);
fsLabel();
$('fsGo').hidden = !document.fullscreenEnabled;
// Leaving full screen during play (on a phone: swipe from the top, then Back) pauses, so the player can quit.
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && game?.phase === 'playing' && !paused) setPaused(true);
});

// ---------- Updates: a new version installs in the background; Update ready restarts into it ----------

async function watchUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  const show = () => {
    // Only for an update: on the first install there is no controller yet and nothing to restart.
    if (reg.waiting && navigator.serviceWorker.controller) $('updBtn').hidden = false;
  };
  show();
  reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', show));
  // An app left open for a long time checks again whenever it comes back to the front.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reg.update().catch(() => {});
  });
  $('updBtn').onclick = () => {
    if (!reg.waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
    reg.waiting.postMessage('skipWaiting');
  };
}
void watchUpdates();
$('cont').onclick = () => {
  game?.restart();
  $('down').hidden = true;
};
for (const id of ['quit', 'quit2', 'quit3']) $(id).onclick = toMenu;
// After a level: back to the start card with this campaign and level lit, to pick another.
$('pickLevel').onclick = () => {
  if (campaign) {
    opts.campaign = [...pack!.strings].find(([, c]) => c === campaign)?.[0] ?? opts.campaign;
    campButtons();
    opts.node = nodeId;
  }
  levelButtons();
  toMenu();
  showMenu('pack');
};
$('next').onclick = async () => {
  await cornersBeforePlay();
  if (playtest) return startLevel();
  const g = game!;
  const n = nextNode(campaign!, nodeId, branchState(g));
  if (n) nodeId = n.id;
  else nodeId = campaign!.start;
  startLevel();
};

// Leaving the page (another app, the phone locked) pauses play, and the music with it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && game?.phase === 'playing' && !paused) setPaused(true);
});

function setPaused(p: boolean) {
  if (!game || game.phase !== 'playing') return;
  paused = p;
  $('paused').hidden = !p;
  if (p) music?.pause();
  else music?.resume();
}

/** Starts the level's song from the top (or stops the music when it has none, or music is off). */
function levelMusic(level: Level) {
  music?.stop();
  const m = level.music ? pack?.audio?.music?.[level.music] : undefined;
  if (!music || !m || !musicOn()) return;
  if (!songs.has(m.file)) {
    let s: Song | null = null;
    try {
      const b = musicBytes.get(m.file);
      if (b) s = readMidi(b);
    } catch {
      /* a broken file plays nothing */
    }
    songs.set(m.file, s);
  }
  const s = songs.get(m.file);
  if (s) music.play(s, m.volume, m.start);
}

addEventListener('keydown', (e) => {
  if (!game) return;
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') setPaused(!paused);
  else if ((e.key === 'h' || e.key === 'H') && dev) showZones = !showZones;
  else if (e.key === 'f' || e.key === 'F') showFps = !showFps;
  else if ((e.key === 'r' || e.key === 'R') && !paused) reloadKey(0);
  else if ((e.key === 'l' || e.key === 'L') && !paused && game.players.length > 1) reloadKey(1);
});

// ---------- Input: a click or tap is a strike ----------

/** Whether the pack draws its HUD as a status bar under the picture (manifest hud): one player's only. */
function statusBar(players = game ? game.players.length : chosenPlayers()) {
  return pack?.manifest.hud === 'status_bar' && players < 2;
}

/**
 * Whose strike it is, from where it landed (picture shares across, before any zero): with two players, the
 * half it is in, or the one still in when the other is down (spec 6.7.1, 6.7.2). Menus between levels go
 * by the half too, so each player shoots them through their own zero.
 */
function ownerOf(x: number): number {
  const g = game;
  if ((g ? g.players.length : chosenPlayers()) < 2) return 0;
  const live = g?.players.filter((p) => !p.down) ?? [];
  if (live.length === 1) return live[0]!.index;
  return x < 0.5 ? 0 : 1;
}

/** A player's half while both are in (split screen); null when one plays alone, who reaches the whole picture. */
function halfOf(player: number): [number, number] | null {
  const g = game;
  if (!g || g.players.length < 2 || g.players.some((p) => p.down)) return null;
  return player === 0 ? [0, 0.5] : [0.5, 1];
}

/** What a campaign branch reads: with two players, their combined score and the lowest health (spec 6.8, proposal). */
function branchState(g: Game) {
  const max = g.rules.player.health;
  const score = g.summaries.reduce((n, s) => n + s.total, 0);
  const health = Math.min(...g.players.map((p) => p.health));
  return { score, healthPct: (100 * health) / max, flags: g.flags, choices: g.choices };
}

/** The 16:9 picture inside the canvas, in CSS pixels; with a status bar, the bar is under it. */
function picture() {
  const W = innerWidth, H = innerHeight;
  if (statusBar()) return barPicture(W, H);
  const w = Math.min(W, H * ASPECT), h = w / ASPECT;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

cv.addEventListener('pointerdown', (e) => {
  // Clicks and taps zero and check only without the laser (testing on a computer): with the laser on, a tap
  // on the phone beside the gun would count as a shot (TV session, 2026-12-23).
  if ((screen === 'zero' || screen === 'check') && laser.running) return;
  if (screen === 'zero') {
    const p = picture();
    return zeroShot((e.clientX - p.x) / p.w, (e.clientY - p.y) / p.h);
  }
  if (screen === 'check') {
    const p = picture();
    return checkShot((e.clientX - p.x) / p.w, (e.clientY - p.y) / p.h);
  }
  if (!game || paused || game.phase !== 'playing') return;
  e.preventDefault();
  const p = picture();
  const x = (e.clientX - p.x) / p.w, y = (e.clientY - p.y) / p.h;
  if (x < 0 || x > 1 || y < 0 || y > (statusBar() ? 1 + BAR : 1)) return;
  shoot(x, y);
});

/** A strike at picture shares: on the status bar (below 1 down) it presses a panel, if that panel is a button. */
function shoot(x: number, y: number, player = ownerOf(x), ago = 0): string | undefined {
  const g = game;
  if (!g) return;
  if (statusBar() && y > 1) {
    const b = barButton(x, y, g.hud(), barLayout(pack!.manifest.status_bar));
    if (b === 'reload' || b === 'grenade') return g.press(b, x, y);
    return 'bar';
  }
  return g.strike(x, y, player, ago);
}

/**
 * The armor bar's layers, widths for a bar `hw` wide: up to the rules' cap in blue, and above it (heavy armor)
 * a paler layer over it from the same edge, so 100 armor of a 50 cap fills the bar twice over.
 */
function armorBars(armor: number, max: number, hw: number): [number, string][] {
  if (armor <= 0) return [];
  const out: [number, string][] = [[(hw * Math.min(armor, max)) / max, '#5ab0ff']];
  if (armor > max) out.push([(hw * Math.min(armor - max, max)) / max, '#c8e6ff']);
  return out;
}

/**
 * The health bar's corner, in picture shares, with its number and armor (drawn from 0.015 across and 0.025
 * down, about 0.18 wide and 0.05 tall). Whether a point (picture shares) is on a health bar over the picture: top left, and top right too with two
 * players, with its number, with nothing to shoot over it at that point. The bar going from cyan to gold as health runs low read as
 * a laser strike on it (Canyon Run play video, 2026-12-30).
 */
const HEALTH_ZONE = { w: 0.21, h: 0.075 };
function onHealthBar(x: number, y: number): boolean {
  const g = game;
  if (!g || statusBar() || !g.hud().showHealth || y > HEALTH_ZONE.h) return false;
  if (!(x <= HEALTH_ZONE.w || (g.players.length > 1 && x >= 1 - HEALTH_ZONE.w))) return false;
  // Something to shoot passing over it (a bird leaving at the top) can still be shot there.
  return !g.sprites().some((s) => s.kind !== 'barrier' && s.alpha > 0.3 && x >= s.box.left && x <= s.box.left + s.box.w && y >= s.box.top && y <= s.box.top + s.box.h);
}

/** The R key (L for player 2): the reload spot in the picture, or the status bar's reload (on its ammo panel when it has one). */
function reloadKey(player: number) {
  if (!statusBar()) {
    const R = spotsFor(player, game?.players.length ?? 1).reload;
    return shoot(R.left + R.w / 2, R.top + R.h / 2, player);
  }
  game?.press('reload', ...(panelPoint(barLayout(pack!.manifest.status_bar), 'ammo') ?? [0.5, 1 + BAR / 2]));
}

// ---------- Sound ----------

function play(file: string, volume = 1) {
  const b = sounds.get(file);
  if (!audio || !out || !b) return;
  const src = audio.createBufferSource();
  const g = audio.createGain();
  g.gain.value = volume;
  src.buffer = b;
  src.connect(g).connect(out);
  src.start();
}

function tone(name: string) {
  if (audio && out) synth(audio, out, name, game?.rules.player.reload_time ?? 0.8);
}

// ---------- Effects ----------

/**
 * A hit shows as the target dimming for a moment, not brightening: the follow-up shot lands right there, and a
 * target lit up 2.5 times raised the camera's green with its red, so the follow-up read weak and was dropped as an
 * echo or as faint (follow-up drill, 2026-12-30: 9 of 51 shots lost so, every one on a flashing target). A brown
 * target brightened also raised red minus green by itself, the echo the guard was made for.
 */
const HIT_DIM = 0.6;
/** Effects (sparks where a shot hit) at this share of their strength, and this far toward gray. */
const EFFECT_ALPHA = 0.5, EFFECT_GRAY = 0.7;
interface Particle { x: number; y: number; vx: number; vy: number; born: number; life: number; img: ImageBitmap | undefined; key: string; s0: number; s1: number; fade: boolean; additive: boolean; gravity: number }
let particles: Particle[] = [];
let floaters: { x: number; y: number; text: string; born: number; good: boolean }[] = [];
let markers: { x: number; y: number; born: number; hit: boolean }[] = [];
let blasts: { x: number; y: number; r: number; born: number }[] = [];
let hurtFlash = 0;
/** Two players: each half's own hurt flash, and the last player down or back in (for the banner). */
let hurtSide = [0, 0];
let partnerNote: { player: number; back: boolean; at: number } | null = null;
/** The status bar's face grins until then, after a pickup. */
let grinUntil = 0;
let clock = 0;

function handle(o: Outgoing) {
  switch (o.type) {
    case 'sound': {
      const s = pack!.audio?.sfx[o.sfx];
      if (s) {
        const vars = s.variations?.length ? [s.file, ...s.variations] : [s.file];
        play(vars[Math.floor(Math.random() * vars.length)]!, (o.volume ?? 1) * s.volume);
      }
      break;
    }
    case 'tone':
      tone(o.name);
      if (o.name === 'collect') grinUntil = clock + 1.2;
      break;
    case 'effect': {
      const p = pack!.particles?.presets[o.particle];
      if (!p) break;
      const img = p.image ? images.get(p.image) : undefined;
      for (let i = 0; i < p.count; i++) {
        const a = ((p.angle[0] + Math.random() * (p.angle[1] - p.angle[0])) * Math.PI) / 180;
        const sp = p.speed[0] + Math.random() * (p.speed[1] - p.speed[0]);
        particles.push({ x: o.x, y: o.y, vx: (Math.cos(a) * sp) / ASPECT, vy: -Math.sin(a) * sp, born: clock, life: p.lifetime, img, key: p.image ?? '', s0: p.scale[0], s1: p.scale[1], fade: p.fade, additive: p.additive, gravity: p.gravity });
      }
      break;
    }
    case 'points':
      floaters.push({ x: o.x, y: o.y, text: `${o.points > 0 ? '+' : ''}${o.points}${o.label ? ' ' + o.label : ''}`, born: clock, good: o.points >= 0 });
      break;
    case 'marker':
      if (o.result !== 'reload' && o.result !== 'ignored') markers.push({ x: o.x, y: o.y, born: clock, hit: o.result !== 'miss' && o.result !== 'cover' && o.result !== 'empty' });
      break;
    case 'damage':
      if (game && game.players.length > 1) hurtSide[o.player ?? 0] = 1;
      else hurtFlash = 1;
      break;
    case 'down':
    case 'back':
      partnerNote = { player: o.player, back: o.type === 'back', at: clock };
      break;
    case 'blast':
      blasts.push({ x: o.x, y: o.y, r: o.r, born: clock });
      break;
    case 'near_miss':
      floaters.push({ x: o.x, y: o.y, text: 'missed you', born: clock, good: false });
      break;
  }
}

// ---------- Drawing ----------

function frameRect(sheet: Sheet, n: number) {
  if (sheet.grid) {
    const g = sheet.grid;
    return { x: (n % g.cols) * g.frame_w, y: Math.floor(n / g.cols) * g.frame_h, w: g.frame_w, h: g.frame_h };
  }
  return sheet.frames![n]!;
}

function frameOf(sheet: Sheet, animation: string, time: number) {
  const a = sheet.animations[animation] ?? Object.values(sheet.animations)[0]!;
  let i = Math.floor(Math.max(0, time) * a.fps);
  i = a.loop ? i % a.frames.length : Math.min(i, a.frames.length - 1);
  return frameRect(sheet, a.frames[i]!);
}

function draw() {
  const dpr = devicePixelRatio || 1;
  if (cv.width !== Math.round(innerWidth * dpr) || cv.height !== Math.round(innerHeight * dpr)) {
    cv.width = Math.round(innerWidth * dpr);
    cv.height = Math.round(innerHeight * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, innerWidth, innerHeight);
  worldShown = false;
  const shown = drawScreen(ctx, picture());
  if (world) world.canvas.style.visibility = 'hidden';
  if (shown) return;
  const g = game;
  if (!g || !pack) return;
  const P = picture();
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  ctx.save();
  ctx.beginPath();
  // With a status bar, it is under the picture: markers on its buttons show too.
  ctx.rect(P.x, P.y, P.w, P.h * (statusBar() ? 1 + BAR : 1));
  ctx.clip();

  // A world level: its 3D set first, through the game's camera, on its own canvas under this one.
  const cam = g.cam3();
  showWorld(cam, P, dpr, world?.actors.models.size ? g.sprites() : undefined);
  const tr = g.transition();
  if (world && cam && tr) {
    // Traveling between stations, or fading through black to the next one: the set, and what the last
    // scene left in it (bodies, pickups), until the camera leaves them behind.
    const left = g.sprites().filter((s) => s.dist !== undefined);
    for (const s of left) drawSprite(s, X, Y, P.w, P.h, coverOver(cam, world.props, s.dist, s.box), true);
    if (tr.kind === 'fade') {
      const f = ease('ease-in-out', tr.progress);
      ctx.fillStyle = `rgba(0,0,0,${f < 0.5 ? f * 2 : (1 - f) * 2})`;
      ctx.fillRect(P.x, P.y, P.w, P.h);
    }
    drawHud(g, X, Y, P);
    ctx.restore();
    return;
  }
  // On the rails between scenes: the backgrounds of both, moving (the new scene has nothing in it yet).
  if (tr && tr.kind !== 'move') {
    drawTransition(g, tr, X, Y, P);
    drawHud(g, X, Y, P);
    ctx.restore();
    return;
  }

  // Background layers and sprites together, far to near, so a near layer (cover) hides sprites behind it.
  const view = g.view();
  type Item = { depth: number; draw: () => void };
  const items: Item[] = g.scene.background.map((l) => ({
    depth: l.depth,
    draw: () => {
      const img = images.get(l.image);
      if (!img) return;
      const t = layerTransform(view, l.scroll ?? parallax(l.depth));
      ctx.drawImage(img, X(0.5 - 0.5 * t.s + t.dx), Y(0.5 - 0.5 * t.s + t.dy), P.w * t.s, P.h * t.s);
    },
  }));
  // A layer is drawn before (behind) a sprite at the same depth; projectiles flying out are always in front.
  // In a world level, the props nearer than a sprite hide the part of it behind them.
  const cover = (s: Sprite) => (world ? coverOver(cam, world.props, s.dist, s.box) : null);
  const hold = g.hud().holdFire;
  for (const s of g.sprites()) items.push({ depth: s.depth - 1e-6, draw: () => drawSprite(s, X, Y, P.w, P.h, cover(s), hold) });
  items.sort((a, b) => b.depth - a.depth);
  for (const it of items) it.draw();

  // Particles.
  particles = particles.filter((p) => clock - p.born < p.life);
  for (const p of particles) {
    const age = clock - p.born, f = age / p.life;
    const x = p.x + p.vx * age, y = p.y + p.vy * age + 0.5 * p.gravity * age * age;
    const size = 0.04 * (p.s0 + (p.s1 - p.s0) * f) * P.h;
    // At half strength, grayed and without glare: they burst where a shot landed, which is where a follow-up
    // shot goes, and an amber spark read as a strike of its own (an echo) or hid the next one.
    ctx.globalAlpha = (p.fade ? 1 - f : 1) * EFFECT_ALPHA;
    ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
    if (p.img) ctx.drawImage(noGlare(p.img, `effect:${p.key}`, undefined, EFFECT_GRAY), X(x) - size / 2, Y(y) - size / 2, size, size);
    else {
      ctx.fillStyle = '#d8cfb8';
      ctx.fillRect(X(x) - size / 4, Y(y) - size / 4, size / 2, size / 2);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Grenade blasts: a flash and a ring out to the blast radius. Warm white, not red (the detector looks for red).
  blasts = blasts.filter((b) => clock - b.born < 0.5);
  for (const b of blasts) {
    const f = (clock - b.born) / 0.5, r = b.r * P.h * (0.4 + 0.6 * f);
    const grd = ctx.createRadialGradient(X(b.x), Y(b.y), 0, X(b.x), Y(b.y), r);
    grd.addColorStop(0, `rgba(255,250,225,${0.9 * (1 - f)})`);
    grd.addColorStop(0.6, `rgba(255,215,120,${0.5 * (1 - f)})`);
    grd.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(X(b.x), Y(b.y), r, 0, 7);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,240,200,${1 - f})`;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Strike markers and points.
  markers = markers.filter((m) => clock - m.born < 0.6);
  // Not red: these appear where the laser just was, and the detector would take a red one for the laser.
  for (const m of markers) {
    const f = (clock - m.born) / 0.6;
    ctx.globalAlpha = 1 - f;
    ctx.strokeStyle = m.hit ? '#fff' : '#a9c1d9';
    ctx.lineWidth = 2;
    const r = P.h * (0.012 + 0.02 * f);
    ctx.beginPath();
    if (m.hit) ctx.arc(X(m.x), Y(m.y), r, 0, 7);
    else {
      ctx.moveTo(X(m.x) - r, Y(m.y) - r);
      ctx.lineTo(X(m.x) + r, Y(m.y) + r);
      ctx.moveTo(X(m.x) + r, Y(m.y) - r);
      ctx.lineTo(X(m.x) - r, Y(m.y) + r);
    }
    ctx.stroke();
  }
  floaters = floaters.filter((f) => clock - f.born < 1);
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.round(P.h * 0.032)}px system-ui, sans-serif`;
  for (const f of floaters) {
    const a = clock - f.born;
    ctx.globalAlpha = 1 - a;
    ctx.fillStyle = f.good ? '#ffe38a' : '#a9c1d9';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, X(f.x), Y(f.y - 0.04 - a * 0.06));
    ctx.fillText(f.text, X(f.x), Y(f.y - 0.04 - a * 0.06));
  }
  ctx.globalAlpha = 1;

  if (hurtFlash > 0) {
    const grd = ctx.createRadialGradient(X(0.5), Y(0.5), P.h * 0.3, X(0.5), Y(0.5), P.w * 0.7);
    // The edges darken to a cold blue: never a red flash, which the detector would read as strikes.
    grd.addColorStop(0, 'rgba(10,20,40,0)');
    grd.addColorStop(1, `rgba(10,20,40,${0.7 * hurtFlash})`);
    ctx.fillStyle = grd;
    ctx.fillRect(P.x, P.y, P.w, P.h);
  }
  // Two players: only the hurt player's half darkens.
  hurtSide.forEach((v, i) => {
    if (v <= 0) return;
    const cx = X(i ? 0.75 : 0.25);
    const grd = ctx.createRadialGradient(cx, Y(0.5), P.h * 0.25, cx, Y(0.5), P.w * 0.4);
    grd.addColorStop(0, 'rgba(10,20,40,0)');
    grd.addColorStop(1, `rgba(10,20,40,${0.7 * v})`);
    ctx.fillStyle = grd;
    ctx.fillRect(X(i ? 0.5 : 0), P.y, P.w / 2, P.h);
  });
  drawHud(g, X, Y, P);
  ctx.restore();
}

/** A scene's background layers for a view, shifted across by ox (share of the picture width). */
function drawLayers(scene: Game['scene'], view: View, X: (x: number) => number, Y: (y: number) => number, P: { w: number; h: number }, ox = 0) {
  // Background layers and barriers (the scene's fixed parts), far to near.
  const parts: { depth: number; draw: () => void }[] = scene.background.map((l) => ({
    depth: l.depth,
    draw: () => {
      const img = images.get(l.image);
      if (!img) return;
      const t = layerTransform(view, l.scroll ?? parallax(l.depth));
      ctx.drawImage(img, X(0.5 - 0.5 * t.s + t.dx + ox), Y(0.5 - 0.5 * t.s + t.dy), P.w * t.s, P.h * t.s);
    },
  }));
  for (const b of scene.barriers) {
    const sheet = pack!.sheets.get(b.sprite.sheet);
    const img = sheet && images.get(sheet.image);
    if (!sheet || !img) continue;
    parts.push({
      depth: b.depth - 1e-6,
      draw: () => {
        const box = spriteBox(view, sheet, b.at[0], b.at[1], b.depth, b.height, [0.5, 1], 1);
        const fr = frameOf(sheet, b.sprite.animation, 0);
        ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, X(box.left + ox), Y(box.top), box.w * P.w, box.h * P.h);
      },
    });
  }
  for (const it of parts.sort((a, b) => b.depth - a.depth)) it.draw();
}

function drawTransition(g: Game, tr: Transition, X: (x: number) => number, Y: (y: number) => number, P: { x: number; y: number; w: number; h: number }) {
  const f = ease('ease-in-out', tr.progress);
  const view = g.view();
  if (tr.kind === 'fade') {
    if (f < 0.5) drawLayers(tr.from, tr.fromView, X, Y, P);
    else drawLayers(g.scene, view, X, Y, P);
    ctx.fillStyle = `rgba(0,0,0,${f < 0.5 ? f * 2 : (1 - f) * 2})`;
    ctx.fillRect(P.x, P.y, P.w, P.h);
  } else if (tr.kind === 'dolly') {
    // Rushing forward: the old view grows past the camera and fades as the new one comes up to size.
    drawLayers(g.scene, { ...view, zoom: view.zoom * (0.7 + 0.3 * f) }, X, Y, P);
    ctx.globalAlpha = 1 - f;
    drawLayers(tr.from, { ...tr.fromView, zoom: tr.fromView.zoom * (1 + 1.5 * f) }, X, Y, P);
    ctx.globalAlpha = 1;
  } else {
    // Turning: the old view slides out one side as the new one comes in from the other.
    const d = tr.kind === 'turn_left' ? 1 : -1;
    drawLayers(tr.from, tr.fromView, X, Y, P, d * f);
    drawLayers(g.scene, view, X, Y, P, -d * (1 - f));
  }
}

/**
 * Loads the 3D models of the pack's actors into a world, to draw them live: from the pack's own files, or
 * fetched from where the pack came from (the play page leaves them out when it opens a pack). Until a
 * model is in, and if it cannot be had, its actor is drawn as its sprite.
 */
async function liveModels(w: WorldView) {
  const p = pack!;
  // Actors stand on their sprite's anchor; a pickup's model is centered on its box, whichever way it was placed.
  const wanted: [string, string, readonly [number, number]][] = [
    ...[...p.actors].filter(([, a]) => a.model).map(([id, a]) => [id, a.model!, a.sprite.anchor] as [string, string, readonly [number, number]]),
    ...(p.pickups?.pickups ?? []).filter((k) => k.model).map((k) => [`pickup:${k.id}`, k.model!, [0.5, 0.5]] as [string, string, readonly [number, number]]),
  ];
  for (const [key, file, anchor] of wanted) {
    try {
      let bytes = packFiles.get(file) ?? modelBytes.get(file);
      const url = bytes ? null : await fileUrl(packEntry, file);
      if (url) {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer());
        modelBytes.set(file, bytes);
      }
      if (!bytes || world !== w || pack !== p) continue;
      w.actors.models.set(key, await loadModel(bytes, anchor));
    } catch (e) {
      console.warn(`3D model ${file}: ${(e as Error).message}`);
    }
  }
}

/** Whether the 3D set shows this frame, under the picture (the laser's content mask takes it in then). */
let worldShown = false;
/** Time spent on the 3D set this frame, ms. */
let worldMs = 0;
let worldAt = '';

/** Shows the world level's set under the picture through cam: clears the picture there, draws it if it moved. */
function showWorld(cam: Cam3 | null, P: ReturnType<typeof picture>, dpr: number, sprites?: readonly Sprite[]) {
  if (!world || !cam) return;
  const c = world.canvas;
  const at = `${P.x},${P.y},${P.w},${P.h}`;
  if (at !== worldAt) {
    worldAt = at;
    Object.assign(c.style, { left: `${P.x}px`, top: `${P.y}px`, width: `${P.w}px`, height: `${P.h}px` });
  }
  const t0 = performance.now(), n = world.draws;
  world.render(cam, P.w * dpr, P.h * dpr, laser.running && world.smallStale, clock, sprites);
  if (laser.running) world.small();
  worldMs += performance.now() - t0;
  if (world.draws !== n) stats.worldDrawn(world.info.calls, world.info.triangles);
  c.style.visibility = 'visible';
  ctx.clearRect(P.x, P.y, P.w, P.h);
  worldShown = true;
}

/** cover: where props hide the sprite (a world level), or null. */
function drawSprite(s: Sprite, X: (x: number) => number, Y: (y: number) => number, W: number, H: number, cover: CoverPoly[] | null = null, holdFire = false) {
  stats.sprites++;
  if (cover) stats.covered++;
  const sheet = pack!.sheets.get(s.sheet)!;
  const img = images.get(sheet.image);
  const fr = frameOf(sheet, s.animation, s.time);
  const bx = X(s.box.left), by = Y(s.box.top), bw = s.box.w * W, bh = s.box.h * H;
  ctx.save();
  if (s.clipBottom !== undefined) {
    // Down behind cover: nothing below where its feet were.
    ctx.beginPath();
    ctx.rect(bx - bw, by - bh, bw * 3, Y(s.clipBottom) - (by - bh));
    ctx.clip();
  }
  // While shots are ignored, a pickup is shown grayed and faint: it cannot be collected just now.
  const muted = holdFire && s.kind === 'pickup';
  ctx.globalAlpha = s.alpha * (muted ? 0.45 : 1);
  const look = muted ? 'grayscale(1) brightness(0.8)' : s.flash ? `brightness(${HIT_DIM})` : 'none';
  // Behind props: clipped to what shows. (Cutting it on a canvas of its own was slow: Chrome copies that
  // canvas whenever it is drawn on again in the same frame.)
  if (cover) clipCover(ctx, cover, X, Y, { x: bx - 1, y: by - 1, w: bw + 2, h: bh + 2 });
  ctx.filter = look;
  // Drawn live in the 3D set: only what goes over it (its threat ring, hit zones) is drawn here.
  if (img && !world?.actors.drawn.has(s.uid)) {
    // A barrier is never shot at; everything else is drawn without glare where the laser dot may land.
    if (s.kind === 'barrier') ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, bx, by, bw, bh);
    else ctx.drawImage(noGlare(img, `${sheet.image}#${fr.x},${fr.y},${fr.w},${fr.h}`, fr), bx, by, bw, bh);
  }
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.restore();
  if (s.kind === 'projectile') {
    // Gold, not orange: the detector reads strong red (and green) as laser strikes, and this ring moves where the player aims.
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(bx + bw / 2, by + bh / 2, Math.max(bw, bh) * 0.75, 0, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (showZones) {
    ctx.strokeStyle = '#6fe6ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, bh);
    const def = s.kind === 'barrier' ? undefined : pack!.actors.get(s.id);
    for (const z of (def ? zonesFor(def, s) : undefined) ?? []) {
      ctx.beginPath();
      if (z.shape === 'polygon') z.points!.forEach(([u, v], i) => (i ? ctx.lineTo(bx + u * bw, by + v * bh) : ctx.moveTo(bx + u * bw, by + v * bh)));
      else if (z.shape === 'rect') ctx.rect(bx + (z.box![0] - z.box![2] / 2) * bw, by + (z.box![1] - z.box![3] / 2) * bh, z.box![2] * bw, z.box![3] * bh);
      else ctx.ellipse(bx + z.box![0] * bw, by + z.box![1] * bh, (z.box![2] / 2) * bw, (z.box![3] / 2) * bh, 0, 0, 7);
      ctx.closePath();
      ctx.strokeStyle = z.weak ? '#ffd23f' : '#6fe6ff';
      ctx.stroke();
    }
  }
}

/** The status bar's face: the first animation of want the sheet has, as large as fits r, pixels kept sharp. */
function drawFace(sheetId: string, want: string[], r: { x: number; y: number; w: number; h: number }) {
  const sheet = pack!.sheets.get(sheetId);
  const img = sheet && images.get(sheet.image);
  const anim = sheet && want.find((a) => a in sheet.animations);
  if (!sheet || !img || !anim) return false;
  const fr = frameOf(sheet, anim, clock);
  const k = Math.min(r.w / fr.w, r.h / fr.h);
  // Whole multiples when it is pixel art smaller than the panel, so every pixel is the same size.
  const s = k >= 1 ? Math.floor(k) : k;
  const w = fr.w * s, hh = fr.h * s;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, Math.round(r.x + (r.w - w) / 2), Math.round(r.y + (r.h - hh) / 2), w, hh);
  ctx.restore();
  return true;
}

/** The boss bar's trail: the share it showed a moment ago, falling behind the bar to show the last hits. */
let bossTrail = 1;

/** A boss's health: its name over a wide bar, top center (under a timer when there is one). Amber, not red: the laser detector looks for red. */
function drawBossBar(b: { name: string; left: number }, X: (x: number) => number, Y: (y: number) => number, u: number, low: boolean) {
  bossTrail = Math.max(b.left, bossTrail - 0.01);
  const w = X(0.62) - X(0.38) + 18 * u, x = X(0.5) - w / 2, y = Y(0.02) + (low ? 7.5 : 1) * u, hh = 2.6 * u;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.font = `800 ${2.4 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#000';
  ctx.fillText(b.name.toUpperCase(), X(0.5) + 2, y + 2.9 * u + 2);
  ctx.fillStyle = '#ffe9b0';
  ctx.fillText(b.name.toUpperCase(), X(0.5), y + 2.9 * u);
  const by = y + 3.5 * u;
  ctx.fillStyle = '#000b';
  ctx.fillRect(x - 0.4 * u, by - 0.4 * u, w + 0.8 * u, hh + 0.8 * u);
  ctx.fillStyle = '#3a3226';
  ctx.fillRect(x, by, w, hh);
  ctx.fillStyle = '#fff1c8';
  ctx.fillRect(x, by, w * bossTrail, hh);
  ctx.fillStyle = '#f0a630';
  ctx.fillRect(x, by, w * b.left, hh);
  // Quarter marks.
  ctx.fillStyle = '#0008';
  for (const q of [0.25, 0.5, 0.75]) ctx.fillRect(x + w * q - 1, by, 2, hh);
  ctx.restore();
}

function drawHud(g: Game, X: (x: number) => number, Y: (y: number) => number, P: { x: number; y: number; w: number; h: number }) {
  if (g.players.length > 1) return drawHud2(g, X, Y, P);
  const h = g.hud();
  const u = P.h / 100; // 1% of picture height
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const bar = statusBar();
  if (bar) {
    const sb = pack!.manifest.status_bar;
    drawStatusBar(ctx, h, P, {
      armorMax: g.rules.player.armor_max,
      clock,
      dpr: devicePixelRatio || 1,
      hurt: hurtFlash,
      grin: clock < grinUntil,
      down: g.phase === 'down',
      layout: barLayout(sb),
      colors: sb?.colors,
      face: sb?.face ? (want, r) => drawFace(sb.face!.sheet, want, r) : undefined,
    });
  }

  // Health and armor, top left; a level with a quota has the tally instead (nothing there shoots back).
  const hw = 26 * u;
  if (h.tally) drawTally(h.tally, X, Y, u);
  if (h.showHealth && !bar) {
  ctx.fillStyle = '#000a';
  ctx.fillRect(X(0.015), Y(0.025), hw + 0.8 * u, 3.6 * u);
  // Cyan, then gold when low: no strong red or green on screen (the detector looks for them).
  ctx.fillStyle = h.health / h.healthMax > 0.3 ? '#6fe6ff' : '#ffd060';
  ctx.fillRect(X(0.015) + 0.4 * u, Y(0.025) + 0.4 * u, (hw * h.health) / h.healthMax, 2.8 * u);
  for (const [w, color] of armorBars(h.armor, g.rules.player.armor_max, hw)) {
    ctx.fillStyle = color;
    ctx.fillRect(X(0.015) + 0.4 * u, Y(0.025) + 4 * u, w, 1.2 * u);
  }
  ctx.font = `600 ${2.4 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(`${Math.round(h.health)}`, X(0.015) + hw + 2 * u, Y(0.025) + 0.5 * u);
  }

  // Score and combo, top right.
  ctx.textAlign = 'right';
  ctx.font = `800 ${5 * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#000';
  ctx.fillText(h.score.toLocaleString(), X(0.985) + 2, Y(0.02) + 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(h.score.toLocaleString(), X(0.985), Y(0.02));
  drawTimers(h, X, Y, u);
  ctx.textAlign = 'right';
  if (h.boss) drawBossBar(h.boss, X, Y, u, h.timeLeft !== null || h.stageTime !== null);
  else bossTrail = 1;
  // No combo on a match stage: every hit scores the same.
  if (h.combo > 0 && h.stageTime === null && !h.standby) {
    ctx.font = `700 ${2.6 * u}px system-ui, sans-serif`;
    ctx.fillStyle = h.comboMult > 1 ? '#ffd23f' : '#cfd6df';
    ctx.fillText(`combo ${h.combo}${h.comboMult > 1 ? `  x${h.comboMult}` : ''}`, X(0.985), Y(0.02) + 6 * u);
  }

  // The status bar has the rounds, the weapon and both buttons; over the picture, only what goes with them.
  if (bar) {
    if (h.grenadeArmed) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${2.8 * u}px system-ui, sans-serif`;
      ctx.fillStyle = '#ffd23f';
      ctx.fillText('Shoot where it should land', X(0.5), Y(0.86));
    }
    drawEmptyAndMessages(g, h, X, Y, u);
    return;
  }
  // Rounds, bottom left; right of the grenade button when there is one.
  const rw = 1.4 * u, rh = 4.2 * u, gap = 0.6 * u;
  const rx = h.grenadeMax ? GRENADE_SPOT.left + GRENADE_SPOT.w + 0.012 : 0.015;
  // Grayed while shots are ignored (between scenes, before the beep), so the player can see the gun is not live.
  for (let i = 0; i < h.magazine; i++) {
    ctx.fillStyle = i < h.ammo ? (h.holdFire ? '#8a8f96' : '#e8b04a') : h.holdFire ? '#ffffff14' : '#ffffff22';
    ctx.fillRect(X(rx) + i * (rw + gap), Y(0.99) - rh, rw, rh);
  }
  // The weapon in hand: its name over a bar of what is left (time or rounds), above the rounds.
  if (h.weapon) {
    const wx = X(rx), wy = Y(0.99) - rh - 4.6 * u, bw = 18 * u;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = `800 ${2.6 * u}px system-ui, sans-serif`;
    ctx.fillStyle = h.holdFire ? '#8a8f96' : '#6fe6ff';
    ctx.fillText(h.weapon.name.toUpperCase() + (h.weapon.free ? `  +${h.weapon.free} free` : ''), wx, wy);
    ctx.fillStyle = '#000a';
    ctx.fillRect(wx, wy + 0.4 * u, bw, 1.2 * u);
    ctx.fillStyle = h.holdFire ? '#8a8f96' : '#6fe6ff';
    ctx.fillRect(wx, wy + 0.4 * u, bw * h.weapon.left, 1.2 * u);
    ctx.textBaseline = 'top';
  }

  // Grenade button, bottom left (spec 6.4): shoot it to arm, then shoot where the grenade should land.
  if (h.grenadeMax) drawGrenadeSpot(h, GRENADE_SPOT, X, Y, P, 0.5);

  // A scene with its own shots has no reloading: no reload spot, and no EMPTY (what is left flies off).
  if (h.shotsOnly) return drawEmptyAndMessages(g, h, X, Y, u);
  // Reload spot, bottom right (spec 6.4).
  drawReloadSpot(h, RELOAD_SPOT, X, Y, P);

  drawEmptyAndMessages(g, h, X, Y, u);
}

type Hud = ReturnType<Game['hud']>;
type Box = { left: number; top: number; w: number; h: number };

/** The stage clock of a match, or a scene timer, top center. */
function drawTimers(h: Hud, X: (x: number) => number, Y: (y: number) => number, u: number) {
  if (h.stageTime !== null) {
    // Match stage clock, top center, like a shot timer; any scene timer goes under it.
    ctx.textAlign = 'center';
    ctx.font = `800 ${4.4 * u}px ui-monospace, monospace`;
    ctx.fillStyle = '#000';
    ctx.fillText(h.stageTime.toFixed(2), X(0.5) + 2, Y(0.02) + 2);
    ctx.fillStyle = '#fff';
    ctx.fillText(h.stageTime.toFixed(2), X(0.5), Y(0.02));
    if (h.timeLeft !== null) {
      ctx.font = `600 ${2.4 * u}px system-ui, sans-serif`;
      ctx.fillStyle = h.timeLeft < 5 ? '#ffe38a' : '#cfd6df';
      ctx.fillText(`${h.timeLeft.toFixed(0)} s left`, X(0.5), Y(0.02) + 5.4 * u);
    }
    ctx.textAlign = 'right';
  } else if (h.timeLeft !== null) {
    // Scene timer, top center. Not red: the laser detector looks for red.
    const low = h.timeLeft < 5;
    ctx.textAlign = 'center';
    ctx.font = `800 ${4.4 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#000';
    ctx.fillText(h.timeLeft.toFixed(1), X(0.5) + 2, Y(0.02) + 2);
    ctx.fillStyle = low && Math.floor(clock * 4) % 2 ? '#ffe38a' : '#fff';
    ctx.fillText(h.timeLeft.toFixed(1), X(0.5), Y(0.02));
    ctx.textAlign = 'right';
  }
}

/** Grenade button (spec 6.4): shoot it to arm, then shoot where the grenade should land; the hint goes at textX across. */
function drawGrenadeSpot(h: Hud, G: Box, X: (x: number) => number, Y: (y: number) => number, P: { w: number; h: number }, textX: number) {
  const u = P.h / 100;
  // Steady when armed, not blinking: the button is where the laser just hit, and a blinking yellow there read as
  // new strikes on it, which put the grenade away again (2026-12-29).
  const on = h.grenadeArmed;
  ctx.fillStyle = on ? 'rgba(70,60,20,0.75)' : 'rgba(20,24,30,0.55)';
  ctx.fillRect(X(G.left), Y(G.top), G.w * P.w, G.h * P.h);
  ctx.strokeStyle = on ? '#ffd23f' : h.grenades ? '#ffffff66' : '#ffffff22';
  ctx.lineWidth = Math.max(2, 0.5 * u);
  ctx.strokeRect(X(G.left), Y(G.top), G.w * P.w, G.h * P.h);
  // A little grenade, then the count.
  const cx = X(G.left + G.w * 0.3), cy = Y(G.top + G.h * 0.55), r = 1.5 * u;
  ctx.globalAlpha = h.grenades || on ? 1 : 0.35;
  ctx.fillStyle = '#56643a';
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.85, r, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(cx - 0.3 * u, cy - r - 0.7 * u, 0.6 * u, 0.8 * u);
  ctx.fillRect(cx + 0.2 * u, cy - r - 0.5 * u, 0.9 * u, 0.35 * u);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.font = `800 ${(on ? 1.6 : 2.4) * u}px system-ui, sans-serif`;
  ctx.fillText(on ? 'ARMED' : `x${h.grenades}`, X(G.left + G.w * 0.68), Y(G.top + G.h * 0.55));
  ctx.globalAlpha = 1;
  if (on) {
    ctx.font = `700 ${2.8 * u}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('Shoot where it should land', X(textX), Y(0.74));
  }
}

/** Reload spot: pulses when low or empty, and fills while reloading. */
function drawReloadSpot(h: Hud, R: Box, X: (x: number) => number, Y: (y: number) => number, P: { w: number; h: number }) {
  const u = P.h / 100;
  const pulse = h.low || h.ammo === 0 ? 0.5 + 0.5 * Math.sin(clock * 10) : 0;
  ctx.fillStyle = `rgba(20,24,30,${0.55 + 0.25 * pulse})`;
  ctx.fillRect(X(R.left), Y(R.top), R.w * P.w, R.h * P.h);
  if (h.reloading) {
    ctx.fillStyle = '#e8b04a55';
    ctx.fillRect(X(R.left), Y(R.top), R.w * P.w * h.reloadProgress, R.h * P.h);
  }
  ctx.strokeStyle = h.ammo === 0 ? `rgba(255,208,96,${0.6 + 0.4 * pulse})` : h.low ? '#e8b04a' : '#ffffff66';
  ctx.lineWidth = Math.max(2, 0.5 * u);
  ctx.strokeRect(X(R.left), Y(R.top), R.w * P.w, R.h * P.h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${(h.reloading ? 1.7 : 2.2) * u}px system-ui, sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(h.reloading ? 'RELOADING' : 'RELOAD', X(R.left + R.w / 2), Y(R.top + R.h / 2));
}

/** Outlined text: dark under light, so it reads over any picture. */
function label(text: string, x: number, y: number, fill: string, outline = 3) {
  ctx.strokeStyle = '#000';
  ctx.lineWidth = outline;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

/**
 * The two-player HUD (spec 10.2, wireframe 4): each player's on their own side. Health and armor in the top
 * outer corner, score and combo at the top beside the middle, the rounds along the bottom next to their own
 * reload and grenade buttons, and EMPTY in their own half. Split screen shows the halves with a thin dashed
 * line down the middle while both are in. A player who is down has DOWN and a wait note in their half and no
 * buttons; the other gets a banner (spec 6.7.2). Timers, the boss bar, the tally and messages are shared.
 */
function drawHud2(g: Game, X: (x: number) => number, Y: (y: number) => number, P: { x: number; y: number; w: number; h: number }) {
  const u = P.h / 100;
  const huds = g.players.map((_, i) => g.hud(i));
  const both = huds.every((h) => !h.down);
  if (both) {
    // Gray, thin and dashed: it marks the halves without hiding what crosses them.
    ctx.save();
    ctx.strokeStyle = '#ffffff40';
    ctx.lineWidth = Math.max(1, 0.25 * u);
    ctx.setLineDash([1.6 * u, 1.6 * u]);
    ctx.beginPath();
    ctx.moveTo(X(0.5), Y(0.1));
    ctx.lineTo(X(0.5), Y(0.9));
    ctx.stroke();
    ctx.restore();
  }
  const first = huds[0]!;
  if (first.tally) drawTally(first.tally, X, Y, u);
  drawTimers(first, X, Y, u);
  if (first.boss) drawBossBar(first.boss, X, Y, u, first.timeLeft !== null);
  else bossTrail = 1;

  for (const h of huds) {
    const left = h.player === 0;
    const side = (x: number) => (left ? x : 1 - x);
    const align: CanvasTextAlign = left ? 'left' : 'right';
    const mid = left ? 0.25 : 0.75;
    const spots = spotsFor(h.player, 2);
    ctx.textBaseline = 'top';

    // The player's tag, then health (and armor under it), from the outer edge in.
    ctx.textAlign = align;
    ctx.font = `800 ${2.6 * u}px system-ui, sans-serif`;
    label(`P${h.player + 1}`, X(side(0.015)), Y(0.025), '#ffe9b0');
    const hw = 18 * u, bx = left ? X(0.015) + 5 * u : X(0.985) - 5 * u - hw;
    if (h.showHealth) {
      ctx.fillStyle = '#000a';
      ctx.fillRect(bx, Y(0.025), hw + 0.8 * u, 3.6 * u);
      // Cyan, then gold when low: no strong red or green on screen (the detector looks for them).
      const fw = (hw * h.health) / h.healthMax;
      ctx.fillStyle = h.health / h.healthMax > 0.3 ? '#6fe6ff' : '#ffd060';
      ctx.fillRect(left ? bx + 0.4 * u : bx + 0.4 * u + hw - fw, Y(0.025) + 0.4 * u, fw, 2.8 * u);
      for (const [aw, color] of armorBars(h.armor, g.rules.player.armor_max, hw)) {
        ctx.fillStyle = color;
        ctx.fillRect(left ? bx + 0.4 * u : bx + 0.4 * u + hw - aw, Y(0.025) + 4 * u, aw, 1.2 * u);
      }
      ctx.font = `600 ${2.4 * u}px system-ui, sans-serif`;
      label(`${Math.round(h.health)}`, left ? bx + hw + 2 * u : bx - 1.2 * u, Y(0.025) + 0.5 * u, '#fff', 2);
    }

    // Score and combo, at the top beside the middle.
    ctx.textAlign = left ? 'right' : 'left';
    ctx.font = `800 ${4.2 * u}px system-ui, sans-serif`;
    const sx = X(left ? 0.455 : 0.545);
    label(h.score.toLocaleString(), sx, Y(0.02), '#fff');
    if (h.combo > 0 && h.stageTime === null && !h.standby) {
      ctx.font = `700 ${2.4 * u}px system-ui, sans-serif`;
      ctx.fillStyle = h.comboMult > 1 ? '#ffd23f' : '#cfd6df';
      ctx.fillText(`combo ${h.combo}${h.comboMult > 1 ? `  x${h.comboMult}` : ''}`, sx, Y(0.02) + 5 * u);
    }

    if (h.down) {
      // Waiting for the other to clear the wave: no buttons, no rounds.
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${8 * u}px system-ui, sans-serif`;
      label('DOWN', X(mid), Y(0.45), '#ffd060', Math.max(3, 0.6 * u));
      ctx.font = `700 ${2.6 * u}px system-ui, sans-serif`;
      label(`Player ${h.player + 1} is back when the wave is cleared`, X(mid), Y(0.53), '#cfd6df');
      continue;
    }

    // Rounds along the bottom, from beside the buttons toward the middle; smaller where a big magazine would cross it.
    const inner = h.grenadeMax ? spots.grenade : spots.reload;
    const start = left ? inner.left + inner.w + 0.012 : inner.left - 0.012;
    const room = (0.48 - (left ? start : 1 - start)) * P.w;
    const step = Math.min(2 * u, room / Math.max(1, h.magazine));
    const rw = step * 0.7, rh = 4.2 * u;
    for (let i = 0; i < h.magazine; i++) {
      ctx.fillStyle = i < h.ammo ? (h.holdFire ? '#8a8f96' : '#e8b04a') : h.holdFire ? '#ffffff14' : '#ffffff22';
      ctx.fillRect(left ? X(start) + i * step : X(start) - i * step - rw, Y(0.99) - rh, rw, rh);
    }
    if (h.weapon) {
      const wy = Y(0.99) - rh - 4.6 * u, bw = 14 * u, wx = left ? X(start) : X(start) - bw;
      ctx.textAlign = align;
      ctx.textBaseline = 'bottom';
      ctx.font = `800 ${2.4 * u}px system-ui, sans-serif`;
      ctx.fillStyle = h.holdFire ? '#8a8f96' : '#6fe6ff';
      ctx.fillText(h.weapon.name.toUpperCase() + (h.weapon.free ? `  +${h.weapon.free} free` : ''), left ? wx : wx + bw, wy);
      ctx.fillStyle = '#000a';
      ctx.fillRect(wx, wy + 0.4 * u, bw, 1.2 * u);
      ctx.fillStyle = h.holdFire ? '#8a8f96' : '#6fe6ff';
      ctx.fillRect(left ? wx : wx + bw * (1 - h.weapon.left), wy + 0.4 * u, bw * h.weapon.left, 1.2 * u);
    }
    if (h.grenadeMax) drawGrenadeSpot(h, spots.grenade, X, Y, P, mid);
    if (!h.shotsOnly) drawReloadSpot(h, spots.reload, X, Y, P);
    drawEmpty(h, X, Y, u, mid);
  }

  // A player down or back in: a banner for a few seconds (spec 6.7.2).
  const n = partnerNote;
  if (n && clock - n.at < 3.5) {
    const other = 2 - n.player;
    const text = n.back ? `Player ${n.player + 1} is back in` : huds.every((h) => h.down) ? '' : `Player ${n.player + 1} is down: player ${other}, shoot the whole screen`;
    if (text) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${3.6 * u}px system-ui, sans-serif`;
      ctx.globalAlpha = Math.min(1, 3.5 - (clock - n.at));
      label(text, X(0.5), Y(0.2), '#ffe9b0', Math.max(3, 0.5 * u));
      ctx.globalAlpha = 1;
    }
  }
  drawMessages(g, X, Y, u);
}

/** EMPTY when the gun is, and the level's messages, over the picture. */
function drawEmptyAndMessages(g: Game, h: ReturnType<Game['hud']>, X: (x: number) => number, Y: (y: number) => number, u: number) {
  drawEmpty(h, X, Y, u, 0.5);
  drawMessages(g, X, Y, u);
}

/** EMPTY under the picture's middle (x across: a player's own half with two players). */
function drawEmpty(h: Hud, X: (x: number) => number, Y: (y: number) => number, u: number, x: number) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!h.shotsOnly && (h.empty || (h.ammo === 0 && !h.reloading))) {
    ctx.font = `900 ${7 * u}px system-ui, sans-serif`;
    ctx.fillStyle = h.empty ? '#ffd060' : '#ffd06099';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = Math.max(3, 0.6 * u);
    ctx.strokeText('EMPTY', X(x), Y(0.82));
    ctx.fillText('EMPTY', X(x), Y(0.82));
  }
}

/** The level's messages, over the picture. */
function drawMessages(g: Game, X: (x: number) => number, Y: (y: number) => number, u: number) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const m of g.messages) {
    if (!messageOn(m.blink, g.time - (m.from ?? 0))) continue;
    const [x, y] = m.at ?? [0.5, messageY(m.position)];
    ctx.font = bannerFont(m, 100 * u);
    ctx.lineWidth = 5 * ((m.size ?? 5.5) / 5.5);
    ctx.strokeStyle = m.outline ?? '#000';
    ctx.strokeText(m.text, X(x), Y(y));
    ctx.fillStyle = m.color ?? '#fff';
    ctx.fillText(m.text, X(x), Y(y));
  }
  ctx.textBaseline = 'alphabetic';
}

// ---------- Loop ----------

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  hurtFlash = Math.max(0, hurtFlash - dt * 2.5);
  hurtSide = hurtSide.map((v) => Math.max(0, v - dt * 2.5));
  stats.frame(now);
  const g = game;
  if (g && !paused) {
    const t0 = performance.now();
    // With the laser on, the game keeps half a second of what it drew, for lag compensation and its log.
    g.keepPast = laser.running ? 0.6 : 0;
    g.update(dt);
    for (const o of g.drain()) handle(o);
    stats.add('update', performance.now() - t0);
    if (g.phase === 'down' && $('down').hidden) {
      // Short of a quota, or shot down.
      $('dhead').textContent = g.failed ? 'Round failed' : g.players.length > 1 ? "You're both down" : "You're down";
      $('dtext').textContent = g.failed ? `${g.failed} Try again from the level's last checkpoint, or its start.` : 'You go back to the start of this scene (or a checkpoint in it) with the score you had there. Each restart cuts the end-of-level bonuses by 25%.';
      $('cont').textContent = g.failed ? 'Try again' : 'Continue from checkpoint';
      $('down').hidden = false;
    }
    if (g.phase === 'complete' && $('done').hidden) showSummary(g);
  }
  worldMs = 0;
  const t1 = performance.now();
  draw();
  stats.add('world', worldMs);
  stats.add('picture', performance.now() - t1 - worldMs);
  if (showFps) {
    const dpr = devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // With the laser on: the camera and detector, and the measured delay from the screen to the game.
    drawStats(ctx, stats, laser.running ? [`camera ${laser.status().text}`, delayText(), `Lag compensation: ${laser.lagSeconds() ? `${Math.round(laser.lagSeconds() * 1000)} ms` : 'off'}.`] : []);
  }
  if (laser.running && game && !paused) {
    const P = picture();
    mask.record(cv, worldShown && world ? { img: world.small(), x: P.x / innerWidth, y: P.y / innerHeight, w: P.w / innerWidth, h: P.h / innerHeight } : null);
  }
  requestAnimationFrame(frame);
}

/** Bottom center: a mark per target (hit, escaped, still to come), and a tick at the quota. No red or green: the detector looks for them. */
function drawTally(t: NonNullable<ReturnType<Game['hud']>['tally']>, X: (x: number) => number, Y: (y: number) => number, u: number) {
  const n = t.total, r = Math.min(1.5 * u, (60 * u) / Math.max(1, n) / 2.6), step = r * 2.6;
  const hits = t.marks.filter((m) => m === 'hit').length;
  const w = n * step + 14 * u, cx = X(0.5), cy = Y(0.955), left = cx - w / 2;
  ctx.fillStyle = '#000a';
  ctx.fillRect(left, cy - 2.6 * u, w, 5.2 * u);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${2.4 * u}px system-ui, sans-serif`;
  ctx.fillStyle = hits >= t.quota ? '#ffd23f' : '#fff';
  ctx.fillText('HIT', left + 1.2 * u, cy);
  const x0 = left + 8 * u + r;
  for (let i = 0; i < n; i++) {
    const m = t.marks[i], x = x0 + i * step;
    ctx.beginPath();
    ctx.arc(x, cy, r, 0, 7);
    if (m === 'hit') {
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
    } else {
      ctx.fillStyle = m === 'miss' ? '#ffffff18' : '#ffffff55';
      ctx.fill();
      if (m === 'miss') {
        ctx.strokeStyle = '#8a94a0';
        ctx.lineWidth = Math.max(1, 0.3 * u);
        ctx.stroke();
      }
    }
  }
  // The quota: a bar after that many marks.
  if (t.quota > 0 && t.quota <= n) {
    ctx.fillStyle = '#6fe6ff';
    ctx.fillRect(x0 + (t.quota - 0.5) * step - 0.25 * u, cy - 2.2 * u, 0.5 * u, 4.4 * u);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#cfd6df';
  ctx.font = `700 ${2 * u}px system-ui, sans-serif`;
  ctx.fillText(`${hits}/${t.quota}`, left + w - 1 * u, cy);
}

function showSummary(g: Game) {
  music?.stop();
  const s = g.summary!;
  const more = !playtest && nextNode(campaign!, nodeId, branchState(g));
  $('dtitle').textContent = `${g.level.name} complete`;
  $('rank').textContent = s.rank;
  if (g.players.length > 1) return showSummary2(g, !!more);
  const rows: [string, string][] = [
    ['Kills', `${s.kills}`],
    ['Shots and hits', `${s.shots} / ${s.hits}`],
    ['Average time to kill', s.reaction !== null ? `${s.reaction.toFixed(2)} s` : '-'],
    ['Score', s.score.toLocaleString()],
    ...s.bonuses.map((b) => [b.name, `+${b.points.toLocaleString()}`] as [string, string]),
    ['Total', s.total.toLocaleString()],
  ];
  if (s.tally) rows.unshift(['Hit', `${s.tally.hits} of ${s.tally.total} (needed ${s.tally.quota})`]);
  if (s.survival) {
    $('dtitle').textContent = `${g.level.name}: ${s.survival.waves} wave${s.survival.waves === 1 ? '' : 's'} cleared`;
    rows.unshift(['Waves cleared', `${s.survival.waves}`]);
  }
  const m = s.match;
  if (m) {
    // The score sheet of a practical match stage.
    const zones = Object.entries(m.zones).sort(([a], [b]) => a.localeCompare(b)).map(([z, n]) => `${z} ${n}`).join(', ') || 'none';
    const best = m.splits.length ? Math.min(...m.splits) : null;
    const avg = m.splits.length ? m.splits.reduce((a, b) => a + b, 0) / m.splits.length : null;
    rows.splice(0, rows.length,
      ['Time', `${m.time.toFixed(2)} s`],
      ['Hits by zone', zones],
      ['Points', `${m.points}`],
      ['Misses', `${m.misses}`],
      ['No-shoots', `${m.noShoots}`],
      ...(m.style === 'hit_factor'
        ? ([['Penalties', m.penalties ? `-${m.penalties}` : '0'], ['Hit factor', m.hitFactor !== null ? m.hitFactor.toFixed(4) : '-']] as [string, string][])
        : ([['Points down', `${m.pointsDown}`], ['Final time', m.final !== null ? `${m.final.toFixed(2)} s` : '-']] as [string, string][])),
      ['First shot', m.first !== null ? `${m.first.toFixed(2)} s` : '-'],
      ['Splits', avg !== null ? `${avg.toFixed(2)} s average, ${best!.toFixed(2)} best` : '-'],
    );
    $('rank').textContent = m.style === 'hit_factor' ? (m.hitFactor ?? 0).toFixed(2) : `${(m.final ?? 0).toFixed(1)}s`;
  }
  // Zone names and the level's own text come from the pack, which may be anyone's: escaped.
  $('sum').innerHTML = rows.map(([a, b], i) => `<tr${i === rows.length - 1 ? ' style="font-weight:700"' : ''}><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('');
  // Kept in the stats (not play-tests from the editor), and set against the best before it.
  const best = $('dbest');
  best.hidden = true;
  if (!playtest) {
    const run = runOf(g);
    const runs = addRun(store(), run);
    if (index.find((p) => p.id === run.pack)?.tutorial && !tutorialPlayed()) {
      // The tutorial has been played on this device: it moves to the end of the list from now on.
      store().setItem(TUTORIAL_KEY, '1');
      index = orderPacks(index, true);
      void packTiles();
    }
    const { before, newBest } = versusBest(runs, run);
    if (before) {
      best.textContent = newBest ? `New best! Before: ${markText(before)}` : `Your best: ${markText(before)}`;
      best.hidden = false;
    }
  }
  $('par').textContent = s.survival
    ? `Ranked by waves cleared: S ${SURVIVAL_RANKS.S}, A ${SURVIVAL_RANKS.A}, B ${SURVIVAL_RANKS.B}, C ${SURVIVAL_RANKS.C}. Every run's waves are new.`
    : `Par ${s.par.toLocaleString()}${s.parEstimated ? ' (estimated; the level sets none)' : ''}.${s.restarts ? ` ${s.restarts} restart${s.restarts > 1 ? 's' : ''}: bonuses cut.` : ''}`;
  $('next').textContent = more ? 'Next level' : 'Play again';
  $('done').hidden = false;
}

/**
 * The level end with two players (spec 10.2, wireframe 6): a column each, a rank each and who leads. Shared
 * bonuses (clear time, friendlies saved) are in both columns in full. Each player's run goes into the stats,
 * marked as a two-player run, apart from one-player bests.
 */
function showSummary2(g: Game, more: boolean) {
  const [a, b] = g.summaries as [NonNullable<Game['summary']>, NonNullable<Game['summary']>];
  $('rank').textContent = `${a.rank} · ${b.rank}`;
  if (a.survival) $('dtitle').textContent = `${g.level.name}: ${a.survival.waves} wave${a.survival.waves === 1 ? '' : 's'} cleared`;
  // A bonus's name carries the player's own figure ("Accuracy 80%"): rows go by the name without it.
  const kind = (name: string) => name.replace(/\s+\d+%?$/, '');
  const bonus = (x: typeof a, k: string) => {
    const y = x.bonuses.find((z) => kind(z.name) === k);
    if (!y) return '-';
    const detail = y.name.slice(k.length).trim();
    return `+${y.points.toLocaleString()}${detail ? ` (${detail})` : ''}`;
  };
  const names = [...new Set([...a.bonuses, ...b.bonuses].map((x) => kind(x.name)))];
  const rows: [string, string, string][] = [
    ['', 'Player 1', 'Player 2'],
    ['Rank', a.rank, b.rank],
    ['Kills', `${a.kills}`, `${b.kills}`],
    ['Shots and hits', `${a.shots} / ${a.hits}`, `${b.shots} / ${b.hits}`],
    ['Average time to kill', a.reaction !== null ? `${a.reaction.toFixed(2)} s` : '-', b.reaction !== null ? `${b.reaction.toFixed(2)} s` : '-'],
    ['Score', a.score.toLocaleString(), b.score.toLocaleString()],
    ...names.map((n) => [n, bonus(a, n), bonus(b, n)] as [string, string, string]),
    ['Total', a.total.toLocaleString(), b.total.toLocaleString()],
  ];
  if (a.tally) rows.splice(1, 0, ['Hit (together)', `${a.tally.hits} of ${a.tally.total}`, `needed ${a.tally.quota}`]);
  $('sum').innerHTML = rows
    .map(([k, x, y], i) => `<tr${i === 0 ? ' class="muted"' : i === rows.length - 1 ? ' style="font-weight:700"' : ''}><td>${esc(k)}</td><td>${esc(x)}</td><td>${esc(y)}</td></tr>`)
    .join('');
  const best = $('dbest');
  const lead = a.total - b.total;
  best.textContent = lead === 0 ? 'A tie.' : `Player ${lead > 0 ? 1 : 2} leads by ${Math.abs(lead).toLocaleString()}.`;
  best.hidden = false;
  if (!playtest) for (const i of [0, 1]) addRun(store(), runOf(g, i));
  $('par').textContent = a.survival
    ? `Ranked by waves cleared: S ${SURVIVAL_RANKS.S}, A ${SURVIVAL_RANKS.A}, B ${SURVIVAL_RANKS.B}, C ${SURVIVAL_RANKS.C}.`
    : `Each player is ranked against half the level's par.${a.restarts ? ` ${a.restarts} restart${a.restarts > 1 ? 's' : ''}: bonuses cut.` : ''}`;
  $('next').textContent = more ? 'Next level' : 'Play again';
  $('done').hidden = false;
}

// ---------- Stats ----------

/** localStorage, or a store that keeps nothing where the browser blocks it. */
/** Set once a tutorial pack has been played on this device (kept apart from the stats, which can be cleared). */
const TUTORIAL_KEY = 'dfl-tutorial-played';
function tutorialPlayed(list = index): boolean {
  if (store().getItem(TUTORIAL_KEY)) return true;
  // Played before this was kept: a run of a tutorial pack in the stats counts.
  const t = new Set(list.filter((p) => p.tutorial).map((p) => p.id));
  if (!loadRuns(store()).some((r) => t.has(r.pack))) return false;
  store().setItem(TUTORIAL_KEY, '1');
  return true;
}

function store(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    return localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
}

/** The finished level as a stats record: one player's, with two (player 0 is player 1). */
function runOf(g: Game, player = 0): Run {
  const s = g.summaries[player] ?? g.summary!, m = s.match;
  const mark = m ? (m.style === 'hit_factor' ? (m.hitFactor ?? 0) : (m.final ?? NO_TIME)) : s.total;
  return {
    at: Date.now(),
    pack: pack!.manifest.id,
    packName: pack!.manifest.name,
    level: g.level.id,
    levelName: g.level.name,
    difficulty: opts.difficulty,
    total: s.total,
    rank: m ? $('rank').textContent ?? '' : s.rank,
    shots: s.shots,
    hits: s.hits,
    kills: s.kills,
    reaction: s.reaction,
    damageTaken: s.damageTaken,
    restarts: s.restarts,
    mark,
    ...(m && m.style !== 'hit_factor' ? { lowerWins: true } : {}),
    ...(g.players.length > 1 ? { players: 2 as const, player } : {}),
  };
}

/** A match stage's final time with no shots: worse than any real one (Infinity does not survive JSON). */
const NO_TIME = 1e9;
/** A run's result in words: its score and rank, or a match stage's mark. */
const markText = (r: Run) => (r.total || !r.mark ? `${r.total.toLocaleString()} (${r.rank})` : r.lowerWins ? (r.mark >= NO_TIME ? '-' : `${r.mark.toFixed(2)} s`) : `hit factor ${r.mark.toFixed(4)}`);
/** A two-player run's seat, after its difficulty in the stats lists. */
const seatText = (r: Run) => (r.players === 2 ? `, 2 players as P${(r.player ?? 0) + 1}` : '');
const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v * 100)}%`);
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const DIFF: Record<string, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const ago = (at: number) => {
  const d = Math.floor((Date.now() - at) / 86400000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : new Date(at).toLocaleDateString();
};
/** Lines shown in each table: the menus are not scrolled with a laser, so they are cut to fit. */
const RECENT_ROWS = 5;
const LEVEL_ROWS = 9;

function showStats() {
  const runs = loadRuns(store());
  $('stEmpty').hidden = runs.length > 0;
  $('stBody').hidden = runs.length === 0;
  $<HTMLButtonElement>('stClear').disabled = runs.length === 0;
  const t = totals(runs);
  const row = (k: string, v: string) => `<tr><td class="k">${k}</td><td>${v}</td></tr>`;
  $('stTotals').innerHTML = [
    row('Levels finished', `${t.plays}`),
    row('Shots and hits', `${t.shots.toLocaleString()} / ${t.hits.toLocaleString()}`),
    row('Accuracy', pct(t.accuracy)),
    row('Kills', t.kills.toLocaleString()),
    row('Average time to kill', t.reaction !== null ? `${t.reaction.toFixed(2)} s` : '-'),
    row('Without damage', `${t.flawless}`),
  ].join('');
  $('stRecent').innerHTML = runs
    .slice(-RECENT_ROWS)
    .reverse()
    .map((r) => `<tr><td>${esc(r.levelName)} <span class="muted">${DIFF[r.difficulty] ?? r.difficulty}${seatText(r)}, ${ago(r.at)}</span></td><td>${markText(r)}, ${pct(r.shots ? r.hits / r.shots : null)}</td></tr>`)
    .join('');
  const lines = byLevel(runs);
  $('stLevels').innerHTML =
    `<tr class="muted"><td>Level</td><td>Plays</td><td>Accuracy (latest 5)</td><td>Best</td></tr>` +
    lines
      .slice(0, LEVEL_ROWS)
      .map((l) => `<tr><td>${esc(l.levelName)} <span class="muted">${esc(l.packName)}, ${DIFF[l.difficulty] ?? l.difficulty}${seatText(l.last)}</span></td><td>${l.plays}</td><td>${pct(l.accuracy)} (${pct(l.recentAccuracy)})</td><td class="best">${markText(l.best)}</td></tr>`)
      .join('') +
    (lines.length > LEVEL_ROWS ? `<tr class="muted"><td colspan="4">and ${lines.length - LEVEL_ROWS} more, played longer ago</td></tr>` : '');
  showMenu('stats');
}
$('statsBtn').onclick = showStats;
$('stBack').onclick = () => showMenu('packs');
$('stClear').onclick = () => showMenu('clear');
$('clrCancel').onclick = showStats;
$('clrYes').onclick = () => {
  clearRuns(store());
  showStats();
};

// ---------- Shooting the menus ----------

/** When each card or menu last appeared: shots just after are the game's, not meant for its buttons. */
const shownAt = new Map<Element, number>();
const SHOT_GUARD = 0.8;
const watch = new MutationObserver((list) => {
  for (const m of list) if (!(m.target as HTMLElement).hidden) shownAt.set(m.target as Element, performance.now());
});
for (const o of document.querySelectorAll('.overlay')) watch.observe(o, { attributes: true, attributeFilter: ['hidden'] });
for (const s of document.querySelectorAll('.screen')) watch.observe(s, { attributes: true, attributeFilter: ['hidden'] });

/** A laser strike on a menu or card: a ring where it landed, and the button there is pressed. */
function menuShot(x: number, y: number) {
  const ring = $('menuHit');
  ring.style.left = `${x}px`;
  ring.style.top = `${y}px`;
  ring.classList.remove('go');
  void ring.offsetWidth;
  ring.classList.add('go');
  const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('button, a.big');
  const card = target?.closest('.overlay');
  if (!target || !card || (card as HTMLElement).hidden || card.id === 'setup' || (target as HTMLButtonElement).disabled) return;
  const since = Math.min(...[card, target.closest('.screen')].filter((e): e is Element => !!e).map((e) => (performance.now() - (shownAt.get(e) ?? 0)) / 1000));
  if (since < SHOT_GUARD) return;
  target.click();
}

// For automated checks.
/** For tests and debugging: start the campaign at the node that plays this level. */
function startAt(levelId: string) {
  if (!pack) return;
  // The campaign that has this level, else the one picked.
  campaign = [...pack.strings.values()].find((c) => c.nodes.some((n) => n.level === levelId)) ?? chosenCampaign();
  nodeId = campaign.nodes.find((n) => n.level === levelId)?.id ?? campaign.start;
  $('start').hidden = true;
  startLevel();
}
(window as unknown as { dfl: unknown }).dfl = { get game() { return game; }, get music() { return music; }, get world() { return world; }, get pack() { return pack; }, shoot, laser, masked, startAt, menuShot, stats, startCheck };

initLaser({
  picture,
  bottom: () => (statusBar() ? 1 + BAR : 1),
  onShot: shoot,
  // What a shot would land on, judged `ago` seconds back: nothing on the status bar.
  peek: (x, y, ago) => (game && !(statusBar() && y > 1) ? game.peek(x, y, ago) : undefined),
  where: () => ({ level: game?.level.id, scene: game?.scene.id }),
  onHealthBar,
  ownerOf,
  half: halfOf,
  playing: () => !!game && !paused && game.phase === 'playing',
  menu: () => ($('start').hidden = false),
  menuShot,
  fullScreen: () => opts.fullScreen,
});
requestAnimationFrame(frame);
loadIndex().catch((e) => {
  $('pname').textContent = 'Could not load packs';
  $('pdesc').textContent = String(e);
});
