/**
 * Level editor: opens a pack (hosted, or a folder on this computer), edits its levels on a 16:9 picture
 * and a timeline, checks the pack as you go, saves back to the folder or downloads, and play-tests a
 * level from the scene being edited on the play page.
 */
import { flyerStop, resolveRules, type Level, BAR_PANELS, DEFAULT_RULES, LIMITS, withCore, BUTTON_SHARE, laserTint, MESSAGE_FONTS, packRoot, sceneLinks, schemas, toId, validatePack, FLOOR_TYPES, LIGHT_EFFECTS, WORLD_KITS, WORLD_PROPS, WORLD_TEXTURES, type Pack, type PackMessage, type Sheet } from '@dfl/schema';
import { routeCam, type Route, ASPECT, bannerFont, blastZone, depthSize, groundY, sceneMeters, inBox, layerTransform, messageOn, messageY, moveAnimation, moveDirection, parallax, project, projectScene, crossesLine, GRENADE_SPOT, RELOAD_SPOT, sceneCam, sceneOfWorld, scenePoint, spriteBox, spriteBox3, stationCam, unprojectScene, zonesFor, type Box, type Cam3, type View } from '@dfl/engine';
import { coverOver, cutCover } from '../world/cover.ts';
import { WorldView } from '../world/view.ts';
import { readMidi } from '../play/midi.ts';
import { MusicPlayer } from '../play/music.ts';
import { MapView, type StationJ, type WorldJ, type AreaLayer } from './map.ts';
import { checkScene, type SceneIssue } from './scene-check.ts';
import { carryScene } from './restation.ts';
import { addWalkIn, arenaOf, dropWalkIn, moveFrom, movePoint, pointEnd, pushDepth, renameArena, setArena, startSurvival, survivalOf, type EnemyJ, type SPoint, type SurvJ } from './survival.ts';
import { BAR, BAR_COLORS, barLayout, DEFAULT_PANELS, drawStatusBar, LABELS, type BarConfig } from '../play/statusbar.ts';

import { loadModel } from '../world/actors.ts';
import type { Sprite } from '@dfl/engine';
import { BALANCE_LABELS, BALANCE_TARGETS, BALANCE_WEIGHTS, balanceReport, hasBalance, type BalanceMetric, type BalanceReport } from '@dfl/engine';
import { actorTags, filterChips, pickupTags, shows } from '../tags.ts';
import { addAsset, ASSET_ACCEPT, assetKind, assetPath, baseId, readJson, tintShare, validAssetPath, type Credit } from './assets.ts';
import { openActorForm, type ActorCtx, type Existing } from './new-actor-ui.ts';
import { openPickupForm, type PickupCtx } from './pickup-ui.ts';
import { withPickup } from './pickup-form.ts';
import { el, field, type FormTarget } from './form-kit.ts';
import { openCampaigns, openNewPack, openPackDetails, type PackCtx } from './pack-ui.ts';
import { openRules } from './rules-ui.ts';
import { appendLevel, campaignPath, campaigns, PLAY_MODES, removeLevel, renameLevel, type PlayMode } from './pack-form.ts';
import { decodeImages, download, fetchCore, fetchIndex, fetchPack, isImage, readFolder, savePlaytest, unzip, zip, type IndexEntry, type PackFiles } from '../packio.ts';
import {
  cameraAt,
  clamp,
  EVENT_TYPES,
  freeId,
  freeTag,
  MESSAGE_SWATCHES,
  levelText,
  pathLength,
  travelRoute,
  newEvent,
  newLevel,
  newScene,
  pointerTarget,
  r3,
  sceneSpan,
  moveStart,
  shiftEvent,
  sortCamera,
  sortEvents,
  spawnPos,
  tags,
  type Barrier,
  type CamKey,
  type Ev,
  type Ids,
  type LevelJ,
  type SceneJ,
  type PathPt,
  pathDepths,
  pinDepths,
  startOf,
  type Target,
} from './model.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const enc = new TextEncoder();
const ID_RE = /^[a-z0-9_-]{1,48}$/;

// ---------- State ----------

let files: PackFiles = new Map();
/** The core library (packs/core): every core item is offered, and the pack's own win. Saving writes the pack's own files only. */
let core: PackFiles = new Map();
/** The pack as the editor shows and checks it: its own files with every core item it does not have itself. */
const view = (): PackFiles => withCore(files, core, { all: true });
/**
 * The pack check, of the pack with the whole core library (so the palette offers all of it), but its size
 * counted as the game loads it: its own files and only the core items it uses.
 */
function checkPack(): ReturnType<typeof validatePack> {
  const r = validatePack(view());
  const used = withCore(files, core);
  let total = 0;
  for (const b of used.values()) total += b.length;
  const MB = 1024 * 1024, [aim, max] = LIMITS.packBytes;
  const size = total > max ? { severity: 'error' as const, text: `pack is ${(total / MB).toFixed(0)} MB; the limit is ${max / MB} MB` } : total > aim ? { severity: 'warning' as const, text: `pack is ${(total / MB).toFixed(0)} MB; hosted packs aim for ${aim / MB} MB or less` } : null;
  r.messages = [...r.messages.filter((m) => m.code !== 'limit/pack-size'), ...(size ? [{ file: '(pack)', path: '', code: 'limit/pack-size', ...size }] : [])];
  return r;
}
let packId = '';
/** The folder the pack came from, when the browser lets us write to it. */
let dir: FileSystemDirectoryHandle | null = null;
/** The pack as last loaded without errors: sheets, actors and pickups to draw with. */
let pack: Pack | null = null;
let images = new Map<string, ImageBitmap>();
let messages: PackMessage[] = [];

let levelFile = '';
let level: LevelJ | null = null;
let sceneI = 0;

/** spoint: a survival arena's point in this scene, by its index. */
type Sel = { kind: 'event'; ev: Ev; target?: number; point?: number } | { kind: 'cam'; key: CamKey } | { kind: 'barrier'; b: Barrier } | { kind: 'spoint'; i: number } | null;
let sel: Sel = null;
let playhead = 0;
let playing = false;
/** The camera's travel from one scene's station to another's playing in the picture (and on the map). */
let travel: { from: number; to: number; route: Route; t: number } | null = null;
/** What a click in the picture places; spoint places a survival point (id ground or air). */
let place: { type: 'spawn' | 'pickup' | 'barrier' | 'spoint'; id: string; anim?: string } | null = null;

const history = new Map<string, { undo: string[]; redo: string[] }>();
const dirty = new Set<string>();
/** Files deleted from the pack since it was last saved: saving to the folder deletes them there too. */
const removed = new Set<string>();

const scene = () => level!.scenes[sceneI]!;
/** This scene's survival points, when the level is a survival level and the scene one of its arenas. */
const arenaPoints = (): SPoint[] => (level && arenaOf(level, scene().id)?.points) ?? [];
const hist = () => {
  if (!history.has(levelFile)) history.set(levelFile, { undo: [], redo: [] });
  return history.get(levelFile)!;
};

function ids(): Ids {
  const p = pack;
  return {
    actors: p ? [...p.actors.values()].filter((a) => a.kind !== 'projectile').map((a) => a.id) : [],
    enemies: p ? [...p.actors.values()].filter((a) => a.kind === 'enemy' || a.kind === 'boss' || a.kind === 'target').map((a) => a.id) : [],
    pickups: p?.pickups?.pickups.map((x) => x.id) ?? [],
    weapons: p?.weapons?.weapons.map((w) => w.id) ?? [],
    grenades: !!p?.weapons?.grenade,
    sfx: Object.keys(p?.audio?.sfx ?? {}),
    music: Object.keys(p?.audio?.music ?? {}),
    particles: Object.keys(p?.particles?.presets ?? {}),
    // Projectile sheets last: they are red-hot shots, and red on screen can pass for the laser.
    sheets: p
      ? [...p.sheets.values()]
          .map((s) => ({ id: s.id, anims: Object.keys(s.animations), shot: [...p.actors.values()].some((a) => a.kind === 'projectile' && a.sprite.sheet === s.id) }))
          .sort((a, b) => Number(a.shot) - Number(b.shot))
          .map(({ id, anims }) => ({ id, anims }))
      : [],
  };
}

// ---------- Opening ----------

/**
 * The 3D models box: your last choice for this pack, kept in the browser, else the pack's own default
 * (manifest actors_3d, on unless it says otherwise), as the game starts its 3D actors option.
 */
const MODELS_KEY = 'dfl-editor-models3d';
function models3dFor(id: string, actors3d: boolean): boolean {
  const own = settings()?.getItem(`${MODELS_KEY}:${id}`);
  return own ? own === 'on' : actors3d;
}
function settings(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
$<HTMLInputElement>('models3d').addEventListener('change', (e) => {
  try {
    settings()?.setItem(`${MODELS_KEY}:${packId}`, (e.target as HTMLInputElement).checked ? 'on' : 'off');
  } catch {
    // Storage full or blocked: it is only forgotten.
  }
});

async function openFiles(f: PackFiles, id: string, handle: FileSystemDirectoryHandle | null) {
  if (!f.has('manifest.json')) throw new Error('No manifest.json here: pick the pack folder itself, or a zip of it.');
  files = f;
  dir = handle;
  history.clear();
  dirty.clear();
  removed.clear();
  sel = null;
  hudMode = false;
  manifestHist.undo.length = manifestHist.redo.length = 0;
  images = (await decodeImages(view())).images;
  const r = checkPack();
  pack = r.pack;
  messages = r.messages;
  const m = readJson(files, 'manifest.json');
  packId = m?.id ?? id;
  const actors3d = m?.actors_3d !== false;
  $<HTMLInputElement>('models3d').checked = models3dFor(packId, actors3d);
  $('packName').textContent = `${packId}${dir ? ' (folder)' : ''}`;
  $('open').hidden = true;
  $('closeOpen').hidden = false;
  fillLevels();
  const first = levelFiles()[0];
  if (first) openLevel(first);
  else {
    level = null;
    refresh();
  }
  buildPalette();
}

/** Text from a pack (file names, ids), which may be anyone's, made safe to put in HTML. */
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const levelFiles = () => [...files.keys()].filter((f) => /^levels\/[^/]+\.json$/.test(f)).sort();

function fillLevels() {
  const s = $<HTMLSelectElement>('levelSel');
  s.innerHTML = levelFiles()
    .map((f) => `<option value="${esc(f)}">${esc(f.slice(7, -5))}${dirty.has(f) ? ' •' : ''}</option>`)
    .join('');
  s.value = levelFile;
}

function openLevel(f: string) {
  try {
    const l = JSON.parse(new TextDecoder().decode(files.get(f))) as LevelJ;
    if (!Array.isArray(l.scenes) || !l.scenes.length) throw new Error('it has no scenes');
    for (const s of l.scenes) {
      s.events ??= [];
      s.camera ??= [{ t: 0, x: 0.5, y: 0.5 }];
      s.background ??= [];
    }
    level = l;
    levelFile = f;
  } catch (e) {
    setStatus(`Could not open ${f}: ${e instanceof Error ? e.message : e}`);
    return;
  }
  sceneI = 0;
  sel = null;
  playhead = 0;
  mapView.reset();
  if (!level.world) setMap(false);
  else if (mapMode) buildMapBar();
  fillLevels();
  refresh();
}

async function readDirHandle(d: FileSystemDirectoryHandle, prefix: string, out: PackFiles) {
  for await (const [name, h] of (d as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') await readDirHandle(h as FileSystemDirectoryHandle, `${prefix}${name}/`, out);
    else out.set(prefix + name, new Uint8Array(await (await (h as FileSystemFileHandle).getFile()).arrayBuffer()));
  }
}

async function openDir() {
  const w = window as unknown as { showDirectoryPicker?: (o: { mode: string }) => Promise<FileSystemDirectoryHandle> };
  if (!w.showDirectoryPicker) return $('dirInput').click();
  const d = await w.showDirectoryPicker({ mode: 'readwrite' });
  const f: PackFiles = new Map();
  await readDirHandle(d, '', f);
  await openFiles(f, d.name, d);
}

/** The fallback folder picker: read-only, so saving downloads instead. */
async function openDirInput(list: FileList) {
  const { files: f, folder } = await readFolder(list);
  await openFiles(packRoot(f), folder, null);
}

/** A pack zip: read-only like the fallback folder, so saving downloads. */
async function openZip(file: File) {
  $('openMsg').textContent = `Opening ${file.name}…`;
  await openFiles(packRoot(await unzip(new Uint8Array(await file.arrayBuffer()))), file.name.replace(/\.zip$/i, ''), null);
  $('openMsg').textContent = '';
}

let index: IndexEntry[] = [];
async function initOpen() {
  try {
    index = await fetchIndex();
  } catch {
    index = [];
  }
  $('openMsg').textContent = 'Loading the core library…';
  core = await fetchCore({ media: true }).catch(() => new Map());
  $('openMsg').textContent = '';
  $<HTMLSelectElement>('hosted').innerHTML = index.map((p) => `<option>${esc(p.id)}</option>`).join('');
  const want = new URLSearchParams(location.search).get('pack');
  if (want && index.some((p) => p.id === want)) {
    $<HTMLSelectElement>('hosted').value = want;
    await openHosted();
  }
}

async function openHosted() {
  const e = index.find((p) => p.id === $<HTMLSelectElement>('hosted').value);
  if (!e) return;
  $('openMsg').textContent = `Loading ${e.id}…`;
  await openFiles(await fetchPack(e), e.id, null);
  $('openMsg').textContent = '';
}

const openErr = (e: unknown) => {
  if (e instanceof DOMException && e.name === 'AbortError') return;
  $('openMsg').textContent = e instanceof Error ? e.message : String(e);
};
$('openBtn').onclick = () => ($('open').hidden = false);
// On a phone, the inspector and the scenes-and-palette panel take turns under the picture.
function showPane(left: boolean) {
  document.querySelector('main')!.classList.toggle('left', left);
  $('paneEdit').classList.toggle('on', !left);
  $('paneLeft').classList.toggle('on', left);
}
$('paneEdit').onclick = () => showPane(false);
$('paneLeft').onclick = () => showPane(true);
// The pane tabs stay in view under the header as the page scrolls.
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--head', `${e!.target.getBoundingClientRect().height}px`)).observe(document.querySelector('header')!);
// On a phone, the pack, file and save buttons sit behind the menu button; choosing one closes it.
$('menuBtn').onclick = () => {
  const h = document.querySelector('header')!;
  $('menuBtn').textContent = h.classList.toggle('open') ? '✕ Menu' : '☰ Menu';
};
for (const b of document.querySelectorAll<HTMLButtonElement>('header button.more'))
  b.addEventListener('click', () => {
    document.querySelector('header')!.classList.remove('open');
    $('menuBtn').textContent = '☰ Menu';
  });
$('closeOpen').onclick = () => ($('open').hidden = true);
$('openHosted').onclick = () => openHosted().catch(openErr);
$('openDir').onclick = () => openDir().catch(openErr);
$('openZip').onclick = () => $('zipInput').click();
$<HTMLInputElement>('zipInput').onchange = (e) => {
  const i = e.target as HTMLInputElement;
  const f = i.files?.[0];
  i.value = '';
  if (f) openZip(f).catch(openErr);
};
$<HTMLInputElement>('dirInput').onchange = (e) => {
  const l = (e.target as HTMLInputElement).files;
  if (l?.length) openDirInput(l).catch(openErr);
};
$<HTMLSelectElement>('levelSel').onchange = (e) => openLevel((e.target as HTMLSelectElement).value);

$('newLevel').onclick = () => {
  if (!files.size) return;
  const typed = prompt('Id for the new level (lowercase letters, digits, hyphens and underscores; anything else becomes an underscore):', freeId(levelFiles().map((f) => f.slice(7, -5)), 'level-new'));
  if (typed === null) return;
  const id = toId(typed.trim());
  if (!ID_RE.test(id)) return alert('The id needs at least one character.');
  const f = `levels/${id}.json`;
  if (files.has(f)) return alert(`${f} already exists.`);
  const bg = level?.scenes[0]?.background ?? [];
  const from = level?.id;
  writeFile0(f, enc.encode(levelText(newLevel(id, id, bg))));
  // It joins the campaign of the level open before it (else the first), at its end, so players can reach it.
  const list = campaigns(files).filter((x) => x.c);
  const into = list.find((x) => x.c!.nodes.some((n) => n.level === from)) ?? list[0];
  if (into && appendLevel(into.c!, id)) writeJson(campaignPath(into.id), into.c);
  openLevel(f);
  validateSoon();
  setStatus(into ? `New level, added at the end of the campaign ${into.c!.name}. Campaigns… changes where it plays.` : 'New level. The pack has no campaign to add it to: make one in Campaigns… so players can reach it.');
};
/** Puts a file in the pack, to be saved. */
function writeFile0(path: string, bytes: Uint8Array) {
  files.set(path, bytes);
  dirty.add(path);
  removed.delete(path);
}
/** Takes a file out of the pack; saving to the folder deletes it there. */
function removeFile(path: string) {
  files.delete(path);
  dirty.delete(path);
  removed.add(path);
}

// ---------- The pack: new, details, campaigns; renaming and deleting levels ----------

const packCtx: PackCtx = {
  files: () => files,
  images: () => [...view().keys()].filter((f) => /^assets\/images\/.+\.(png|webp|jpg)$/.test(f)).sort(),
  levels: () => levelFiles().map((f) => f.slice(7, -5)),
  write: (p, j) => writeJson(p, j),
  remove: (p) => removeFile(p),
  done: (status) => {
    void reloadPack().then(() => {
      packId = readJson(files, 'manifest.json')?.id ?? packId;
      $('packName').textContent = `${packId}${dir ? ' (folder)' : ''}`;
      fillLevels();
      setStatus(status);
    });
  },
};
$('packBtn').onclick = () => files.size && openPackDetails(packCtx);
$('rulesBtn').onclick = () =>
  files.size &&
  openRules({
    files: () => files,
    view,
    core: () => core,
    images: () => images,
    sfx: () => ids().sfx.sort(),
    particles: () => ids().particles.sort(),
    sheets: () => ids().sheets.map((s) => s.id).sort(),
    level: () => (level ? { id: level.id, rules: level.rules as Record<string, unknown> | undefined } : null),
    setLevelRules: (r) => level && edit(() => put(level!, 'rules', r)),
    write: (p, j) => writeJson(p, j),
    done: packCtx.done,
  });
$('campBtn').onclick = () => files.size && openCampaigns(packCtx, level?.id);
$('newPack').onclick = () => {
  if (dirty.size && !confirm('Start a new pack? Unsaved changes to this one are lost.')) return;
  const pics = [...core.keys()].filter((f) => /^assets\/images\/.+\.(png|webp|jpg)$/.test(f) && !/\/(tex-|mote|spark)/.test(f)).sort();
  openNewPack(pics, settings()?.getItem('dfl-editor-author') ?? '', (f, id) => {
    try {
      settings()?.setItem('dfl-editor-author', readJson(f, 'manifest.json')?.author ?? '');
    } catch {
      // Only the name is forgotten.
    }
    void openFiles(f, id, null).then(() => {
      for (const p of f.keys()) dirty.add(p);
      fillLevels();
      updateButtons();
      setStatus(`New pack ${id}. Save asks where to put its folder${canPickFolder() ? '' : '; this browser downloads it as a zip instead'}.`);
    });
  });
};

/** Gives the open level a new id: its file, and every campaign step that plays it. */
function renameOpenLevel() {
  if (!level) return;
  const typed = prompt('New id for this level (lowercase letters, digits, hyphens and underscores):', level.id);
  if (typed === null) return;
  const id = toId(typed.trim());
  if (!ID_RE.test(id) || id === level.id) return;
  const f = `levels/${id}.json`;
  if (files.has(f)) return alert(`${f} already exists.`);
  const old = level.id, oldFile = levelFile;
  level.id = id;
  removeFile(oldFile);
  writeFile0(f, enc.encode(levelText(level)));
  // Its undo steps hold the old id: they go.
  history.delete(oldFile);
  levelFile = f;
  for (const x of campaigns(files)) if (x.c && renameLevel(x.c, old, id)) writeJson(campaignPath(x.id), x.c);
  fillLevels();
  packCtx.done(`Renamed ${old} to ${id}.`);
}
/** Deletes the open level, and takes it out of the campaigns (their steps go on past it). */
function deleteOpenLevel() {
  if (!level) return;
  const list = campaigns(files).filter((x) => x.c);
  const only = list.find((x) => x.c!.nodes.every((n) => n.level === level!.id));
  if (only) return alert(`${level.id} is the only level of the campaign ${only.c!.name}. Add another level to it first, or delete that campaign in Campaigns….`);
  if (!confirm(`Delete the level ${level.id}? ${dir ? 'Saving deletes its file from the folder.' : ''}`)) return;
  for (const x of list) {
    const before = JSON.stringify(x.c);
    removeLevel(x.c!, level.id);
    if (JSON.stringify(x.c) !== before) writeJson(campaignPath(x.id), x.c);
  }
  const gone = level.id;
  removeFile(levelFile);
  history.delete(levelFile);
  level = null;
  levelFile = '';
  const next = levelFiles()[0];
  if (next) openLevel(next);
  fillLevels();
  packCtx.done(`Deleted ${gone}.`);
}

// ---------- Editing, undo ----------

/** Selection as indices, which survive undo (the objects do not). */
function selIndex() {
  if (!sel || !level) return null;
  const s = scene();
  if (sel.kind === 'cam') return { cam: s.camera.indexOf(sel.key) };
  if (sel.kind === 'barrier') return { bar: (s.barriers ?? []).indexOf(sel.b) };
  if (sel.kind === 'spoint') return { spt: sel.i };
  return { ev: s.events.indexOf(sel.ev), target: sel.target, point: sel.point };
}
function restoreSel(i: ReturnType<typeof selIndex>) {
  sel = null;
  if (!i || !level) return;
  const s = scene();
  if ('cam' in i && i.cam !== undefined && s.camera[i.cam!]) sel = { kind: 'cam', key: s.camera[i.cam!]! };
  else if ('bar' in i && i.bar !== undefined && s.barriers?.[i.bar]) sel = { kind: 'barrier', b: s.barriers[i.bar]! };
  else if ('spt' in i && i.spt !== undefined && arenaPoints()[i.spt]) sel = { kind: 'spoint', i: i.spt };
  else if ('ev' in i && i.ev !== undefined && s.events[i.ev]) sel = { kind: 'event', ev: s.events[i.ev]!, target: i.target, point: i.point };
}

function edit(fn: () => void) {
  if (hudMode) return editManifest(fn);
  if (!level) return;
  const before = JSON.stringify(level);
  fn();
  commit(before);
}
function commit(before: string) {
  if (JSON.stringify(level) === before) return refresh();
  const h = hist();
  h.undo.push(before);
  if (h.undo.length > 300) h.undo.shift();
  h.redo.length = 0;
  changed();
}
function changed() {
  for (const s of level!.scenes) {
    sortEvents(s);
    sortCamera(s);
  }
  files.set(levelFile, enc.encode(levelText(level!)));
  dirty.add(levelFile);
  fillLevels();
  validateSoon();
  refresh();
}
function undoRedo(back: boolean) {
  if (hudMode) return manifestUndo(back);
  const h = hist();
  const from = back ? h.undo : h.redo, to = back ? h.redo : h.undo;
  const snap = from.pop();
  if (snap === undefined || !level) return;
  const i = selIndex();
  to.push(JSON.stringify(level));
  level = JSON.parse(snap) as LevelJ;
  sceneI = Math.min(sceneI, level.scenes.length - 1);
  restoreSel(i);
  changed();
}
$('undo').onclick = () => undoRedo(true);
$('redo').onclick = () => undoRedo(false);

function select(s: Sel) {
  sel = s;
  if (s) hudMode = false;
  // On a phone, what was just picked or placed shows its settings.
  if (s) showPane(false);
  refresh();
}

function deleteSelection() {
  if (!sel || !level) return;
  const s = scene();
  const cur = sel;
  if (cur.kind === 'cam') {
    if (s.camera.length < 2) return setStatus('A scene needs at least one camera key.');
    edit(() => s.camera.splice(s.camera.indexOf(cur.key), 1));
    return select(null);
  }
  if (cur.kind === 'spoint') {
    edit(() => arenaPoints().splice(cur.i, 1));
    return select(null);
  }
  if (cur.kind === 'barrier') {
    edit(() => {
      s.barriers!.splice(s.barriers!.indexOf(cur.b), 1);
      if (!s.barriers!.length) delete s.barriers;
    });
    return select(null);
  }
  const path = cur.ev.path as PathPt[] | undefined;
  if (cur.point !== undefined && path) {
    if (path.length < 2) return setStatus('A path needs at least one point; remove the path in the inspector instead.');
    edit(() => path.splice(cur.point!, 1));
    return select({ ...cur, point: undefined });
  }
  const targets = cur.ev.targets as Target[] | undefined;
  if (cur.target !== undefined && targets && targets.length > 1) {
    edit(() => targets.splice(cur.target!, 1));
    return select({ ...cur, target: undefined });
  }
  edit(() => s.events.splice(s.events.indexOf(cur.ev), 1));
  select(null);
}

/**
 * A two-player copy of the selected spawn or pickup, for balancing a split screen: the same at the same time,
 * mirrored to the other half (its path too), happening only when two play. Put just after it.
 */
function twoPlayerCopy() {
  if (sel?.kind !== 'event' || (sel.ev.type !== 'spawn' && sel.ev.type !== 'pickup')) return;
  const ev = sel.ev;
  const copy = structuredClone(ev);
  copy.players = 2;
  const at = copy.at as [number, number];
  copy.at = [r3(1 - at[0]), at[1]];
  if (copy.type === 'spawn') {
    for (const k of (copy.path as PathPt[] | undefined) ?? []) k.x = r3(1 - k.x);
    if (typeof copy.tag === 'string') copy.tag = freeTag(scene(), copy.tag.replace(/\d+$/, ''));
  }
  const events = scene().events;
  edit(() => events.splice(events.indexOf(ev) + 1, 0, copy));
  select({ kind: 'event', ev: copy });
}

function duplicateSelection() {
  if (sel?.kind === 'spoint') {
    const pts = arenaPoints();
    const copy = structuredClone(pts[sel.i]!);
    movePoint(copy, structuredClone(copy), 0.06, 0);
    edit(() => pts.push(copy));
    return select({ kind: 'spoint', i: pts.length - 1 });
  }
  if (sel?.kind === 'barrier') {
    const copy = structuredClone(sel.b);
    copy.at = [r3(clamp(copy.at[0] + 0.12, -0.5, 1.5)), copy.at[1]];
    edit(() => scene().barriers!.push(copy));
    return select({ kind: 'barrier', b: copy });
  }
  if (sel?.kind !== 'event') return;
  const copy = structuredClone(sel.ev);
  copy.t = r3(copy.t + 0.5);
  if (copy.type === 'spawn' && typeof copy.tag === 'string') copy.tag = freeTag(scene(), copy.tag.replace(/\d+$/, ''));
  if (copy.type === 'trigger') copy.id = freeId(scene().events.filter((x) => x.type === 'trigger').map((x) => x.id as string), String(copy.id).replace(/-\d+$/, ''));
  if (copy.type === 'spawn' || copy.type === 'pickup' || copy.type === 'effect' || copy.type === 'trigger') shiftEvent(copy, 0.05, 0);
  edit(() => scene().events.push(copy));
  select({ kind: 'event', ev: copy });
}

// ---------- Scenes ----------

function renderScenes() {
  const box = $('scenes');
  box.innerHTML = '';
  if (!level) return;
  level.scenes.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = i === sceneI ? 'on' : '';
    b.innerHTML = `<span></span><span class="k"></span>`;
    b.children[0]!.textContent = s.name ? `${s.name}` : s.id;
    b.children[1]!.textContent = `${s.events.length} ev`;
    b.title = s.id;
    b.onclick = () => {
      sceneI = i;
      sel = null;
      playhead = 0;
      refresh();
    };
    box.append(b);
  });
}
$('addScene').onclick = () =>
  edit(() => {
    const s = newScene(freeId(level!.scenes.map((x) => x.id), `scene-${level!.scenes.length + 1}`), level!.world ? [] : scene().background);
    if (level!.world) s.station = stationAhead(scene().station as StationJ | undefined, 30);
    level!.scenes.splice(sceneI + 1, 0, s);
    sceneI++;
    sel = null;
    playhead = 0;
  });
$('dupScene').onclick = () =>
  edit(() => {
    const s = structuredClone(scene());
    s.id = freeId(level!.scenes.map((x) => x.id), `${s.id}-copy`);
    level!.scenes.splice(sceneI + 1, 0, s);
    sceneI++;
    sel = null;
  });
const moveScene = (d: number) => {
  const j = sceneI + d;
  if (!level || j < 0 || j >= level.scenes.length) return;
  edit(() => {
    const [s] = level!.scenes.splice(sceneI, 1);
    level!.scenes.splice(j, 0, s!);
    sceneI = j;
  });
};
$('upScene').onclick = () => moveScene(-1);
$('downScene').onclick = () => moveScene(1);
$('delScene').onclick = () => {
  if (!level || level.scenes.length < 2) return setStatus('A level needs at least one scene.');
  if (!confirm(`Delete scene ${scene().id} and its ${scene().events.length} events?`)) return;
  edit(() => {
    renameArena(level!, scene().id, undefined);
    level!.scenes.splice(sceneI, 1);
    sceneI = Math.max(0, sceneI - 1);
    sel = null;
  });
};

const evType = $<HTMLSelectElement>('evType');
evType.innerHTML = EVENT_TYPES.map((t) => `<option>${t}</option>`).join('');
$('addEv').onclick = () => {
  if (!level) return;
  const e = newEvent(evType.value, playhead, scene(), ids());
  if (e.type === 'spawn') e.tag = freeTag(scene(), String(e.actor).slice(0, 1));
  edit(() => scene().events.push(e));
  select({ kind: 'event', ev: e });
};

// ---------- Drawing helpers ----------

function frameRect(sheet: Sheet, n: number) {
  if (sheet.grid) {
    const g = sheet.grid;
    return { x: (n % g.cols) * g.frame_w, y: Math.floor(n / g.cols) * g.frame_h, w: g.frame_w, h: g.frame_h };
  }
  return sheet.frames![n] ?? sheet.frames![0]!;
}
function frameOf(sheet: Sheet, animation: string, time: number) {
  const a = sheet.animations[animation] ?? Object.values(sheet.animations)[0]!;
  let i = Math.floor(Math.max(0, time) * a.fps);
  i = a.loop ? i % a.frames.length : Math.min(i, a.frames.length - 1);
  return frameRect(sheet, a.frames[i]!);
}
const firstAnim = (a: string | string[]) => (Array.isArray(a) ? a[0]! : a);

/** Draws a sheet frame into a box (canvas pixels); false when the sheet or image is missing. */
function drawFrame(c: CanvasRenderingContext2D, sheetId: string, anim: string, time: number, x: number, y: number, w: number, h: number) {
  const sheet = pack?.sheets.get(sheetId);
  const img = sheet && images.get(sheet.image);
  if (!sheet || !img) return false;
  const fr = frameOf(sheet, anim, time);
  c.drawImage(img, fr.x, fr.y, fr.w, fr.h, x, y, w, h);
  return true;
}

/** The editor's view of a scene: the flat camera, and in a world level the 3D camera and the station it is laid out from. */
type EView = View & { cam?: Cam3; frame?: Cam3 };

/** The station camera of a scene in a world level (defaults filled in); null otherwise. */
function frameOf3(s: SceneJ): Cam3 | null {
  const w = level?.world as { eye?: number; fov?: number } | undefined, st = s.station as { at: [number, number]; heading?: number; pitch?: number; eye?: number } | undefined;
  if (!w || !st) return null;
  return stationCam({ at: st.at, heading: st.heading ?? 0, pitch: st.pitch ?? 0, eye: st.eye, via: [] }, { speed: 6, turn_rate: 90, eye: w.eye ?? 1.7, fov: w.fov ?? 55 });
}
function viewAt(s: SceneJ, t: number): EView {
  const v = cameraAt(s, t), frame = frameOf3(s);
  return frame ? { ...v, frame, cam: sceneCam(frame, v) } : v;
}
/** Screen point of a scene position, and s: screen units per scene unit there. */
function proj(view: EView, x: number, y: number, depth: number): { x: number; y: number; s: number } {
  if (!view.cam || !view.frame) return project(view, x, y, depth);
  const p = projectScene(view.cam, view.frame, x, y, depth);
  return { x: p.x, y: p.y, s: p.k / depthSize(depth) };
}
function sbox(view: EView, sheet: Sheet, x: number, y: number, depth: number, height: number, anchor: readonly [number, number] = [0.5, 1], depthScale = 1): Box & { dist?: number } {
  if (!view.cam || !view.frame) return spriteBox(view, sheet, x, y, depth, height, anchor, depthScale);
  const b = spriteBox3(view.cam, view.frame, sheet, x, y, depth, height, anchor);
  return { left: b.left, top: b.top, w: b.w, h: b.h, dist: b.dist };
}

/** Where a sprite is drawn first when a prop covers part of it. */
const coverCv = document.createElement('canvas');
const coverCtx = coverCv.getContext('2d')!;
/** Screen units per scene unit at a depth: how far a drag moves things there. */
const dscale = (view: EView, depth: number) => (view.cam ? proj(view, 0.5, 0.5, depth).s : layerTransform(view, parallax(depth)).s);

function markerBox(view: EView, x: number, y: number, depth: number, size: number): Box {
  const p = proj(view, x, y, depth);
  const h = size * p.s, w = h / ASPECT;
  return { left: p.x - w / 2, top: p.y - h / 2, w, h };
}

function unproject(view: EView, sx: number, sy: number, depth: number) {
  if (view.cam && view.frame) return { ...unprojectScene(view.cam, view.frame, sx, sy, depth), s: dscale(view, depth) };
  const { s, dx, dy } = layerTransform(view, parallax(depth));
  return { x: (sx - 0.5 - dx) / s + 0.5, y: (sy - 0.5 - dy) / s + 0.5, s };
}

const COLORS: Record<string, string> = {
  camera: '#5ad1c4',
  spawn: '#6fb3ff',
  move: '#8fd0ff',
  pickup: '#7be08f',
  effect: '#c59cff',
  checkpoint: '#e8b04a',
  choice: '#ffd166',
  hold: '#ff9f5a',
  end_scene: '#ff7a6b',
  message: '#e9edf2',
  sound: '#9aa4b1',
  trigger: '#7fe0ff',
};

// ---------- Viewport ----------

const vc = $<HTMLCanvasElement>('view');
const vx = vc.getContext('2d')!;
let P = { x: 0, y: 0, w: 1, h: 1 };

interface Item {
  depth: number;
  box: Box | null;
  ev?: Ev;
  target?: number;
  bar?: Barrier;
  ghost: boolean;
  /** A spawn's animation now and whether it is crouched, for its hit zones. */
  pose?: { animation: string; crouched: boolean };
  /** A spawn or pickup as the game would draw it, for its 3D model when the 3D models box is ticked. */
  live?: Sprite;
  draw: () => void;
}

/** This pickup's own count and timer: grenades it gives, or how long its weapon lasts. */
function pickupSettings(e: Ev): Node[] {
  const def = pickupDef(e.pickup as string);
  const int = (v: number | undefined) => (v === undefined ? undefined : Math.round(v));
  if (def?.type === 'grenade') {
    return [field('grenades', num(() => e.count as number | undefined, (v) => put(e, 'count', int(v)), { min: 0, step: 1, optional: true, placeholder: String(Math.max(1, Math.round(def.value ?? 1))) }))];
  }
  if (def?.type === 'weapon') {
    const w = pack?.weapons?.weapons.find((x) => x.id === def.weapon);
    return [
      field('lasts (rounds)', num(() => e.count as number | undefined, (v) => put(e, 'count', int(v)), { min: 0, step: 1, optional: true, placeholder: w?.duration_rounds !== undefined ? String(w.duration_rounds) : 'no limit' })),
      field('lasts (s)', num(() => e.time as number | undefined, (v) => put(e, 'time', v), { min: 0, step: 1, optional: true, placeholder: w?.duration_seconds !== undefined ? String(w.duration_seconds) : 'no limit' })),
      el('p', { className: 'hint' }, 'Blank: the weapon\'s own. 0: no limit of that kind. It runs out at whichever comes first.'),
    ];
  }
  return [];
}

/** Screen point of a message's middle: its own spot, or its preset position. */
function msgAt(e: Ev): [number, number] {
  return (e.at as [number, number] | undefined) ?? [0.5, messageY(e.position as string | undefined)];
}
/** The game's banner font at the editor picture's size. */
const msgFont = (e: Ev) => bannerFont(e as { font?: string; bold?: boolean; size?: number }, P.h);

function pickupDef(id: string) {
  return pack?.pickups?.pickups.find((p) => p.id === id);
}

/** A number for each event drawn with a model, kept while it lives, so its model copy is kept too. */
const liveUids = new WeakMap<object, number>();
let liveUid = 0;
/** A spawn or pickup as the engine's sprite, for drawing it with its 3D model. */
function liveSprite(ev: object, box: Box & { dist?: number }, sheet: string, animation: string, time: number, kind: Sprite['kind'], id: string, crouched = false): Sprite {
  let uid = liveUids.get(ev);
  if (uid === undefined) liveUids.set(ev, (uid = ++liveUid));
  return { uid, sheet, animation, time: Math.max(0, time), box, depth: 0, alpha: 1, flash: false, threat: null, kind, id, dist: box.dist, crouched };
}

/**
 * World levels: what other scenes than `except` place in the world (placed spawns), seen from cam, as the
 * game shows them on the way: not where the set's walls or buildings stand between, in front of the camera.
 */
function placedSeen(cam: Cam3, wv: WorldView, except: number): { box: Box & { dist: number }; sheet: string; anim: string; live: Sprite }[] {
  if (!level?.world || !pack) return [];
  const lines = [...wv.plan.edges, ...wv.plan.blocks.map((b) => [...b, b[0]!])];
  const out: { box: Box & { dist: number }; sheet: string; anim: string; live: Sprite }[] = [];
  level.scenes.forEach((sc, i) => {
    const f = i === except ? null : frameOf3(sc);
    if (!f) return;
    for (const e of sc.events) {
      if (e.type !== 'spawn' || !e.placed || !Array.isArray(e.at)) continue;
      const def = pack!.actors.get(e.actor as string), sheet = def && pack!.sheets.get(def.sprite.sheet);
      if (!def || !sheet) continue;
      // Where it waits: the start of its path when the path starts at once, else its spawn point.
      const p0 = (e.path as PathPt[] | undefined)?.[0], start = p0 && p0.t <= 0 ? p0 : null;
      const at: [number, number] = start ? [start.x ?? (e.at as number[])[0]!, start.y ?? (e.at as number[])[1]!] : (e.at as [number, number]);
      const d = start?.depth ?? (e.depth as number | undefined) ?? 0.5;
      const box = spriteBox3(cam, f, sheet, at[0], at[1], d, def.sprite.height, def.sprite.anchor);
      if (box.dist < 0.3 || box.left > 1 || box.left + box.w < 0) continue;
      const foot = scenePoint(f, at[0], at[1], d), dx = foot[0] - cam.x, dz = foot[2] - cam.z, len = Math.hypot(dx, dz);
      const k = len > 0.6 ? (len - 0.5) / len : 0;
      if (lines.some((l) => crossesLine(cam.x, cam.z, cam.x + dx * k, cam.z + dz * k, l))) continue;
      const anim = firstAnim(def.animations.idle);
      out.push({ box, sheet: def.sprite.sheet, anim, live: liveSprite(e, box, def.sprite.sheet, anim, 0, def.kind, def.id) });
    }
  });
  return out;
}
/** Draws placedSeen's things as sprites (those not drawn as models), cut where props in front hide them. */
function drawPlaced(cam: Cam3, wv: WorldView, list: ReturnType<typeof placedSeen>, models: boolean) {
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  for (const it of [...list].sort((a, b) => b.box.dist - a.box.dist)) {
    if (models && wv.actors.drawn.has(it.live.uid)) continue;
    const { box } = it, cover = coverOver(cam, wv.props, box.dist, box);
    const cw = Math.max(1, Math.ceil(box.w * P.w)), ch = Math.max(1, Math.ceil(box.h * P.h));
    if (coverCv.width < cw || coverCv.height < ch) [coverCv.width, coverCv.height] = [Math.max(coverCv.width, cw), Math.max(coverCv.height, ch)];
    coverCtx.clearRect(0, 0, coverCv.width, coverCv.height);
    if (!drawFrame(coverCtx, it.sheet, it.anim, 0, 0, 0, cw, ch)) continue;
    if (cover) cutCover(coverCtx, cover, box, cw, ch);
    vx.drawImage(coverCv, 0, 0, cw, ch, X(box.left), Y(box.top), box.w * P.w, box.h * P.h);
  }
}

/** The 3D sets whose models are loaded (or loading). */
const modelsIn = new WeakSet<WorldView>();
/** Loads the 3D models of the pack's actors and pickups into a world level's set, once. */
function loadModels(wv: WorldView) {
  if (modelsIn.has(wv) || !pack) return;
  modelsIn.add(wv);
  const all = view();
  const wanted: [string, string, readonly [number, number]][] = [
    ...[...pack.actors.values()].filter((a) => a.model).map((a) => [a.id, a.model!, a.sprite.anchor] as [string, string, readonly [number, number]]),
    ...(pack.pickups?.pickups ?? []).filter((p) => p.model).map((p) => [`pickup:${p.id}`, p.model!, [0.5, 0.5]] as [string, string, readonly [number, number]]),
  ];
  for (const [key, file, anchor] of wanted) {
    const bytes = all.get(file);
    if (bytes) loadModel(bytes, anchor).then((m) => wv.actors.models.set(key, m)).catch((e) => console.warn(`3D model ${file}: ${(e as Error).message}`));
  }
}

function items(view: EView): Item[] {
  const s = scene();
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  const out: Item[] = s.background.map((l) => ({
    depth: l.depth ?? 1,
    box: null,
    ghost: false,
    draw: () => {
      const img = images.get(l.image);
      if (!img) return;
      const t = layerTransform(view, l.scroll ?? parallax(l.depth ?? 1));
      vx.drawImage(img, X(0.5 - 0.5 * t.s + t.dx), Y(0.5 - 0.5 * t.s + t.dy), P.w * t.s, P.h * t.s);
    },
  }));
  const showGhosts = $<HTMLInputElement>('ghosts').checked;
  const sprite = (box: Box & { dist?: number }, sheet: string | undefined, anim: string, time: number, color: string, label: string) => () => {
    // In a world, the part behind a nearer prop shows faint: hidden in the game, still there to pick here.
    const cover = view.cam && box.dist !== undefined ? coverOver(view.cam, worldView()?.props, box.dist, box) : null;
    if (sheet && cover) {
      const cw = Math.max(1, Math.ceil(box.w * P.w)), ch = Math.max(1, Math.ceil(box.h * P.h));
      if (coverCv.width < cw || coverCv.height < ch) [coverCv.width, coverCv.height] = [Math.max(coverCv.width, cw), Math.max(coverCv.height, ch)];
      coverCtx.clearRect(0, 0, coverCv.width, coverCv.height);
      if (drawFrame(coverCtx, sheet, anim, time, 0, 0, cw, ch)) {
        const a = vx.globalAlpha;
        vx.globalAlpha = a * 0.3;
        vx.drawImage(coverCv, 0, 0, cw, ch, X(box.left), Y(box.top), box.w * P.w, box.h * P.h);
        vx.globalAlpha = a;
        cutCover(coverCtx, cover, box, cw, ch);
        vx.drawImage(coverCv, 0, 0, cw, ch, X(box.left), Y(box.top), box.w * P.w, box.h * P.h);
        return;
      }
    }
    if (!sheet || !drawFrame(vx, sheet, anim, time, X(box.left), Y(box.top), box.w * P.w, box.h * P.h)) {
      vx.fillStyle = color + '55';
      vx.strokeStyle = color;
      vx.fillRect(X(box.left), Y(box.top), box.w * P.w, box.h * P.h);
      vx.strokeRect(X(box.left), Y(box.top), box.w * P.w, box.h * P.h);
      vx.fillStyle = '#fff';
      vx.font = '11px system-ui';
      vx.textAlign = 'center';
      vx.fillText(label, X(box.left + box.w / 2), Y(box.top + box.h / 2));
    }
  };
  for (const e of s.events) {
    const isSel = sel?.kind === 'event' && sel.ev === e;
    const push = (it: Item) => {
      if (it.ghost && !showGhosts && !isSel) return;
      out.push(it);
    };
    if (e.type === 'spawn') {
      const def = pack?.actors.get(e.actor as string);
      const pos = spawnPos(s, e, Math.max(playhead, e.t));
      // Placed in the world: there all along.
      const ghost = playhead < e.t && !e.placed;
      if (def && pack?.sheets.get(def.sprite.sheet)) {
        const box = sbox(view, pack.sheets.get(def.sprite.sheet)!, pos.x, pos.y, pos.depth, def.sprite.height, def.sprite.anchor, def.sprite.depth_scale);
        // While it moves, the animation for its direction, as the game shows it.
        const q = spawnPos(s, e, Math.max(playhead, e.t) - 0.1);
        const named = Object.fromEntries(Object.entries(def.animations).filter(([, v]) => v !== undefined).map(([k, v]) => [k, firstAnim(v!)]));
        const anim = (playhead >= e.t && pos.crouch && named.crouch) || (playhead > e.t && moveAnimation(named, moveDirection(pos.x - q.x, pos.y - q.y, pos.depth - q.depth, 0.1))) || firstAnim(def.animations.idle);
        const crouched = !!(playhead >= e.t && pos.crouch && named.crouch);
        const live = liveSprite(e, box, def.sprite.sheet, anim, playhead - e.t, def.kind, def.id, crouched);
        push({ depth: pos.depth, box, ev: e, ghost, pose: { animation: anim, crouched }, live, draw: sprite(box, def.sprite.sheet, anim, playhead - e.t, COLORS.spawn!, String(e.actor)) });
      } else {
        const box = markerBox(view, pos.x, pos.y - 0.06, pos.depth, 0.12);
        push({ depth: pos.depth, box, ev: e, ghost, draw: sprite(box, undefined, '', 0, COLORS.spawn!, String(e.actor)) });
      }
    } else if (e.type === 'pickup') {
      const def = pickupDef(e.pickup as string);
      const [x, y] = e.at as [number, number];
      const d = (e.depth as number | undefined) ?? 0.5;
      const life = (e.lifetime as number | undefined) ?? def?.lifetime ?? 8;
      const sh = def?.sprite && pack?.sheets.get(def.sprite.sheet);
      const box = sh ? sbox(view, sh, x, y, d, def?.height ?? 0.08, [0.5, 0.5], 1) : markerBox(view, x, y, d, def?.height ?? 0.08);
      const live = def?.sprite ? liveSprite(e, box, def.sprite.sheet, def.sprite.animation, playhead - e.t, 'pickup', def.id) : undefined;
      push({ depth: d, box, ev: e, ghost: playhead < e.t || playhead > e.t + life, live, draw: sprite(box, def?.sprite?.sheet, def?.sprite?.animation ?? '', playhead - e.t, COLORS.pickup!, String(e.pickup)) });
    } else if (e.type === 'choice') {
      const timeout = e.timeout as number | undefined;
      ((e.targets as Target[] | undefined) ?? []).forEach((t, i) => {
        const d = t.depth ?? 0.5;
        const sh = pack?.sheets.get(t.sprite?.sheet);
        const box = sh ? sbox(view, sh, t.at[0], t.at[1], d, 0.2, [0.5, 0.5], 1) : markerBox(view, t.at[0], t.at[1], d, 0.2);
        const draw = sprite(box, t.sprite?.sheet, t.sprite?.animation, playhead - e.t, COLORS.choice!, t.id);
        push({
          depth: d,
          box,
          ev: e,
          target: i,
          ghost: playhead < e.t || (timeout !== undefined && playhead > e.t + timeout),
          draw: () => {
            draw();
            vx.fillStyle = COLORS.choice!;
            vx.font = '600 12px system-ui';
            vx.textAlign = 'center';
            vx.fillText(`${t.id} → ${t.goto}`, X(box.left + box.w / 2), Y(box.top + box.h) + 14);
          },
        });
      });
    } else if (e.type === 'trigger') {
      const [x, y] = e.at as [number, number];
      const d = (e.depth as number | undefined) ?? 0.5;
      const spr = e.sprite as { sheet: string; animation: string };
      const sh = pack?.sheets.get(spr.sheet);
      const hgt = (e.height as number | undefined) ?? 0.1;
      const life = e.lifetime as number | undefined;
      const box = sh ? sbox(view, sh, x, y, d, hgt, [0.5, 0.5], 1) : markerBox(view, x, y, d, hgt);
      const draw = sprite(box, spr.sheet, spr.animation, playhead - e.t, COLORS.trigger!, String(e.id));
      push({
        depth: d,
        box,
        ev: e,
        ghost: playhead < e.t || (life !== undefined && playhead > e.t + life),
        draw: () => {
          draw();
          vx.fillStyle = COLORS.trigger!;
          vx.font = '600 11px system-ui';
          vx.textAlign = 'center';
          vx.fillText(`${e.id}${e.goto !== undefined ? ` → ${e.goto}${e.now ? ' now' : ''}` : ''}`, X(box.left + box.w / 2), Y(box.top + box.h) + 13);
        },
      });
    } else if (e.type === 'message') {
      const [mx, my] = msgAt(e);
      const text = typeof e.text === 'string' ? e.text : JSON.stringify(e.text);
      const dur = (e.duration as number | undefined) ?? 2, age = playhead - e.t;
      vx.font = msgFont(e);
      const tw = Math.max(vx.measureText(text).width, 20) / P.w, th = Math.max(0.03, (((e.size as number | undefined) ?? 5.5) / 100) * 1.35);
      const box: Box = { left: mx - tw / 2, top: my - th / 2, w: tw, h: th };
      push({
        depth: -1,
        box,
        ev: e,
        ghost: age < 0 || age > dur,
        draw: () => {
          if (age >= 0 && age <= dur && !messageOn(e.blink as number | undefined, age)) return;
          vx.font = msgFont(e);
          vx.textAlign = 'center';
          vx.textBaseline = 'middle';
          vx.lineWidth = 5 * (((e.size as number | undefined) ?? 5.5) / 5.5);
          vx.strokeStyle = (e.outline as string | undefined) ?? '#000000';
          vx.fillStyle = (e.color as string | undefined) ?? '#ffffff';
          vx.strokeText(text, X(mx), Y(my));
          vx.fillText(text, X(mx), Y(my));
          vx.textBaseline = 'alphabetic';
        },
      });
    } else if (e.type === 'effect') {
      const [x, y] = e.at as [number, number];
      const d = (e.depth as number | undefined) ?? 0.5;
      const box = markerBox(view, x, y, d, 0.06);
      push({
        depth: d,
        box,
        ev: e,
        ghost: playhead < e.t || playhead > e.t + 1,
        draw: () => {
          const cx = X(box.left + box.w / 2), cy = Y(box.top + box.h / 2), r = (box.h * P.h) / 2;
          vx.strokeStyle = COLORS.effect!;
          vx.lineWidth = 2;
          vx.beginPath();
          for (let k = 0; k < 8; k++) {
            const a = (k * Math.PI) / 4;
            vx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
            vx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          }
          vx.stroke();
          vx.fillStyle = COLORS.effect!;
          vx.font = '11px system-ui';
          vx.textAlign = 'center';
          vx.fillText(String(e.particle), cx, cy + r + 12);
        },
      });
    }
  }
  for (const b of s.barriers ?? []) {
    const sh = pack?.sheets.get(b.sprite.sheet);
    const d = b.depth ?? 0.45, hgt = b.height ?? 0.24;
    const box = sh ? sbox(view, sh, b.at[0], b.at[1], d, hgt, [0.5, 1], 1) : markerBox(view, b.at[0], b.at[1] - hgt / 2, d, hgt);
    out.push({ depth: d, box, bar: b, ghost: false, draw: sprite(box, b.sprite.sheet, b.sprite.animation, 0, '#b9a37a', b.sprite.animation) });
  }
  return out;
}

/** Path points of the selected event, with their screen positions. */
function pathHandles(view: EView): { k: PathPt; sx: number; sy: number; depth: number }[] {
  if (sel?.kind !== 'event') return [];
  const e = sel.ev;
  const path = e.path as PathPt[] | undefined;
  if (!path) return [];
  let d = (e.depth as number | undefined) ?? 0.5;
  if (e.type === 'move') {
    const sp = scene().events.find((x) => x.type === 'spawn' && x.tag === e.target);
    d = sp ? spawnPos(scene(), sp, e.t).depth : 0.5;
  }
  return path.map((k) => {
    const depth = k.depth ?? d;
    const p = proj(view, k.x, k.y, depth);
    return { k, sx: p.x, sy: p.y, depth };
  });
}

/** The 3D set of the open level when it is a world level, rebuilt when its world or stations change. */
let world3: WorldView | null = null;
function worldView(): WorldView | null {
  if (!level?.world) return null;
  const parsed = schemas.level.safeParse(level);
  if (!parsed.success) return world3;
  const key = WorldView.keyOf(parsed.data);
  if (world3?.key !== key) {
    world3?.dispose();
    world3 = new WorldView(parsed.data, images);
  }
  return world3;
}

function drawView() {
  const dpr = devicePixelRatio || 1;
  const W = vc.clientWidth, H = vc.clientHeight;
  if (vc.width !== Math.round(W * dpr) || vc.height !== Math.round(H * dpr)) {
    vc.width = Math.round(W * dpr);
    vc.height = Math.round(H * dpr);
  }
  vx.setTransform(dpr, 0, 0, dpr, 0, 0);
  vx.fillStyle = '#05070a';
  vx.fillRect(0, 0, W, H);
  const pad = 12;
  // A pack with a status bar: the bar goes under the picture, as in the game.
  const bar = pack?.manifest.hud === 'status_bar' ? BAR : 0;
  const w = Math.min(W - 2 * pad, ((H - 2 * pad) / (1 + bar)) * ASPECT);
  P = { x: (W - w) / 2, y: (H - (w / ASPECT) * (1 + bar)) / 2, w, h: w / ASPECT };
  if (bar) drawBarPreview(vx, P, dpr);
  if (!level) {
    vx.fillStyle = '#9aa4b1';
    vx.font = '14px system-ui';
    vx.textAlign = 'center';
    vx.fillText(files.size ? 'This pack has no levels yet. Press New level.' : 'Open a pack to start.', W / 2, H / 2);
    return;
  }
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  const view = viewAt(scene(), playhead);
  vx.save();
  vx.beginPath();
  vx.rect(P.x, P.y, P.w, P.h);
  vx.clip();
  vx.fillStyle = '#000';
  vx.fillRect(P.x, P.y, P.w, P.h);
  // The camera traveling between stations: the set alone, as the player sees it on the way.
  const tw = travel && worldView();
  if (travel && tw) {
    const t = Math.min(travel.t, travel.route.time), cam = routeCam(travel.route, t);
    // What is placed in the world shows on the way, as in the game: the destination's own included.
    const models = $<HTMLInputElement>('models3d').checked;
    if (models) loadModels(tw);
    const placed = placedSeen(cam, tw, -1);
    vx.drawImage(tw.render(cam, P.w * dpr, P.h * dpr, true, undefined, models ? placed.map((p) => p.live) : undefined), P.x, P.y, P.w, P.h);
    drawPlaced(cam, tw, placed, models);
    const name = (i: number) => `${i + 1}. ${level!.scenes[i]!.id}`;
    const label = `Traveling ${name(travel.from)} → ${name(travel.to)}   ${t.toFixed(1)} / ${travel.route.time.toFixed(1)} s   (Esc stops)`;
    vx.font = '13px system-ui';
    vx.textAlign = 'left';
    const lw = vx.measureText(label).width;
    vx.fillStyle = 'rgba(5,7,10,0.7)';
    vx.fillRect(P.x + 8, P.y + 8, lw + 16, 24);
    vx.fillStyle = '#e8b04a';
    vx.fillText(label, P.x + 16, P.y + 25);
    vx.restore();
    return;
  }
  const wv = view.cam && worldView();
  const list = items(view);
  // With 3D models ticked, the spawns and pickups that have one are drawn as it in the set (not those still
  // to come, which stay faint sprites).
  const models3d = !!wv && $<HTMLInputElement>('models3d').checked;
  if (models3d) loadModels(wv);
  else if (wv && modelsIn.has(wv)) {
    // Unticked: back to sprites, and the models loaded again if it is ticked again.
    wv.actors.dispose();
    modelsIn.delete(wv);
  }
  // Other scenes' placed things, in view from here.
  const others = wv && view.cam ? placedSeen(view.cam, wv, sceneI) : [];
  const live = models3d ? [...list.filter((it) => it.live && !it.ghost).map((it) => it.live!), ...others.map((p) => p.live)] : undefined;
  if (wv && view.cam) vx.drawImage(wv.render(view.cam, P.w * dpr, P.h * dpr, true, undefined, live), P.x, P.y, P.w, P.h);
  if (wv && view.cam && others.length) drawPlaced(view.cam, wv, others, models3d);
  list.sort((a, b) => b.depth - a.depth + (a.box ? 1e-6 : 0) - (b.box ? 1e-6 : 0));
  for (const it of list) {
    if (models3d && it.live && !it.ghost && wv!.actors.drawn.has(it.live.uid)) continue;
    vx.globalAlpha = it.ghost ? 0.35 : 1;
    it.draw();
  }
  vx.globalAlpha = 1;
  // Events for one number of players only: a 1P or 2P badge at the top left of each.
  for (const it of list) {
    const n = it.ev?.players;
    if (!n || !it.box) continue;
    const x = P.x + it.box.left * P.w, y = P.y + it.box.top * P.h;
    vx.font = 'bold 11px system-ui';
    const w = vx.measureText(`${n}P`).width + 6;
    vx.fillStyle = n === 2 ? '#5aa9ff' : '#cfd6de';
    vx.fillRect(x, y - 14, w, 14);
    vx.fillStyle = '#05070a';
    vx.fillText(`${n}P`, x + 3, y - 3);
  }

  drawArenaPoints(view);

  // Paths of every spawn and move, faint; the selected one strong with handles.
  for (const e of scene().events) {
    const path = e.path as PathPt[] | undefined;
    if (!path || path.length < 2) continue;
    const isSel = sel?.kind === 'event' && sel.ev === e;
    if (isSel) continue;
    const d = (e.depth as number | undefined) ?? 0.5;
    vx.strokeStyle = (COLORS[e.type] ?? '#fff') + '66';
    vx.lineWidth = 1;
    vx.setLineDash([4, 4]);
    vx.beginPath();
    path.forEach((k, i) => {
      const p = proj(view, k.x, k.y, k.depth ?? d);
      if (i) vx.lineTo(X(p.x), Y(p.y));
      else vx.moveTo(X(p.x), Y(p.y));
    });
    vx.stroke();
    vx.setLineDash([]);
  }
  const hs = pathHandles(view);
  if (hs.length) {
    vx.strokeStyle = '#e8b04a';
    vx.lineWidth = 2;
    vx.beginPath();
    hs.forEach((h, i) => (i ? vx.lineTo(X(h.sx), Y(h.sy)) : vx.moveTo(X(h.sx), Y(h.sy))));
    vx.stroke();
    hs.forEach((h, i) => {
      vx.fillStyle = sel?.kind === 'event' && sel.point === i ? '#e8b04a' : '#14181e';
      vx.strokeStyle = '#e8b04a';
      vx.beginPath();
      vx.arc(X(h.sx), Y(h.sy), 6, 0, 7);
      vx.fill();
      vx.stroke();
      vx.fillStyle = '#e9edf2';
      vx.font = '11px system-ui';
      vx.textAlign = 'left';
      vx.fillText(`${h.k.t}s`, X(h.sx) + 9, Y(h.sy) - 6);
    });
  }

  // Selection outline and hit zones.
  const showZones = $<HTMLInputElement>('zones').checked;
  for (const it of list) {
    if (!it.box || !(it.ev || it.bar)) continue;
    const isSel = it.bar
      ? sel?.kind === 'barrier' && sel.b === it.bar
      : sel?.kind === 'event' && sel.ev === it.ev && (it.target === undefined || sel.target === undefined || sel.target === it.target);
    const b = it.box;
    if (showZones && it.ev?.type === 'spawn') {
      const def = pack?.actors.get(it.ev!.actor as string);
      for (const z of (def && (it.pose ? zonesFor(def, it.pose) : def.zones)) ?? []) {
        vx.strokeStyle = z.weak ? '#ffd166' : '#5ad1c4';
        vx.lineWidth = 1;
        vx.beginPath();
        if (z.shape === 'polygon') z.points!.forEach(([u, v], i) => (i ? vx.lineTo(X(b.left + u * b.w), Y(b.top + v * b.h)) : vx.moveTo(X(b.left + u * b.w), Y(b.top + v * b.h))));
        else {
          const [cx, cy, w, h] = z.box!;
          if (z.shape === 'rect') vx.rect(X(b.left + (cx - w / 2) * b.w), Y(b.top + (cy - h / 2) * b.h), w * b.w * P.w, h * b.h * P.h);
          else vx.ellipse(X(b.left + cx * b.w), Y(b.top + cy * b.h), (w / 2) * b.w * P.w, (h / 2) * b.h * P.h, 0, 0, 7);
        }
        vx.closePath();
        vx.stroke();
      }
    }
    if (isSel) {
      vx.strokeStyle = '#e8b04a';
      vx.lineWidth = 2;
      vx.strokeRect(X(b.left) - 2, Y(b.top) - 2, b.w * P.w + 4, b.h * P.h + 4);
    }
  }

  // The reload spot, and the grenade spot when the pack has grenades: shots there never reach the scene.
  // A pack with a status bar has its buttons on the bar, under the picture, and none here.
  const spots: [typeof RELOAD_SPOT, string][] =
    pack?.manifest.hud === 'status_bar' ? [] : [[RELOAD_SPOT, 'reload'], ...(pack?.weapons?.grenade ? [[GRENADE_SPOT, 'grenade'] as [typeof RELOAD_SPOT, string]] : [])];
  for (const [b, name] of spots) {
    vx.setLineDash([5, 4]);
    vx.strokeStyle = '#ffffff55';
    vx.lineWidth = 1;
    vx.strokeRect(X(b.left), Y(b.top), b.w * P.w, b.h * P.h);
    vx.setLineDash([]);
    vx.fillStyle = '#ffffff77';
    vx.font = '11px system-ui';
    vx.textAlign = 'center';
    vx.fillText(name, X(b.left + b.w / 2), Y(b.top + b.h / 2) + 4);
  }
  vx.restore();
  drawArenaHandles(view);

  vx.strokeStyle = place ? '#e8b04a' : '#2c333d';
  vx.lineWidth = place ? 2 : 1;
  vx.strokeRect(P.x - 0.5, P.y - 0.5, P.w + 1, P.h + 1);
  if (place) {
    vx.fillStyle = '#e8b04a';
    vx.font = '12px system-ui';
    vx.textAlign = 'left';
    vx.fillText(place.type === 'spoint' ? `Click to place a survival point (${place.id}) · Shift+click for several · Esc to stop` : `Click to place ${place.id} at ${playhead.toFixed(1)} s · Esc to stop`, P.x + 6, P.y - 2 > 12 ? P.y - 2 : P.y + 14);
  }
}

/**
 * A survival arena's points as the picture shows them: the first enemy that could come on there, faint,
 * where it ends up (the end of its walk-in), and a handle where the walk-in starts.
 */
function arenaShapes(view: EView) {
  const sv = level && survivalOf(level);
  const pts = arenaPoints();
  if (!sv || !pts.length) return [];
  const flies = (id: string) => pack?.actors.get(id)?.movement?.type === 'fly';
  const all = [...sv.enemies.map((e) => e.actor), ...(sv.bosses ?? [])];
  const groundActor = all.find((a) => pack?.actors.has(a) && !flies(a)), airActor = all.find((a) => flies(a)) ?? groundActor;
  return pts.map((p, i) => {
    const end = pointEnd(p);
    const def = pack?.actors.get((p.air ? airActor : groundActor) ?? '');
    const sh = def && pack?.sheets.get(def.sprite.sheet);
    const box = def && sh ? sbox(view, sh, end.x, end.y, end.depth, def.sprite.height, def.sprite.anchor, def.sprite.depth_scale) : markerBox(view, end.x, end.y - 0.06, end.depth, 0.12);
    const s0 = p.path && p.path.length > 1 ? proj(view, p.path[0]!.x, p.path[0]!.y, p.path[0]!.depth ?? p.depth ?? 0.5) : null;
    // A walk-in usually starts off the side of the picture: its handle is kept just inside the frame round it.
    const mx = 10 / P.w, my = 10 / P.h;
    const start = s0 && { x: clamp(s0.x, -mx, 1 + mx), y: clamp(s0.y, -my, 1 + my), off: s0.x < -mx || s0.x > 1 + mx || s0.y < -my || s0.y > 1 + my };
    const stop = proj(view, end.x, end.y, end.depth);
    return { i, p, box, depth: end.depth, start, stop, sheet: sh ? def!.sprite.sheet : undefined, anim: def ? firstAnim(def.animations.idle) : '' };
  });
}
/** The walk-in handles, drawn after the picture's clip so one off the side still shows at its edge. */
function drawArenaHandles(view: EView) {
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  for (const a of arenaShapes(view)) {
    if (!a.start) continue;
    const isSel = sel?.kind === 'spoint' && sel.i === a.i;
    vx.strokeStyle = isSel ? '#e8b04a' : a.p.air ? '#ffd166' : '#6fe6ff';
    vx.lineWidth = isSel ? 2 : 1;
    vx.fillStyle = a.start.off ? vx.strokeStyle : '#14181e';
    vx.beginPath();
    vx.arc(X(a.start.x), Y(a.start.y), 6, 0, 7);
    vx.fill();
    vx.stroke();
  }
}
function drawArenaPoints(view: EView) {
  const X = (x: number) => P.x + x * P.w, Y = (y: number) => P.y + y * P.h;
  const shapes = arenaShapes(view).sort((a, b) => b.depth - a.depth);
  for (const a of shapes) {
    const isSel = sel?.kind === 'spoint' && sel.i === a.i;
    const col = a.p.air ? '#ffd166' : '#6fe6ff';
    const b = a.box;
    vx.globalAlpha = isSel ? 0.85 : 0.5;
    if (!a.sheet || !drawFrame(vx, a.sheet, a.anim, 0, X(b.left), Y(b.top), b.w * P.w, b.h * P.h)) {
      vx.fillStyle = col + '55';
      vx.fillRect(X(b.left), Y(b.top), b.w * P.w, b.h * P.h);
    }
    vx.globalAlpha = 1;
    vx.strokeStyle = isSel ? '#e8b04a' : col;
    vx.lineWidth = isSel ? 2 : 1;
    vx.setLineDash(isSel ? [] : [4, 3]);
    vx.strokeRect(X(b.left) - 1, Y(b.top) - 1, b.w * P.w + 2, b.h * P.h + 2);
    vx.setLineDash([]);
    if (a.start) {
      vx.strokeStyle = col;
      vx.setLineDash([5, 4]);
      vx.beginPath();
      vx.moveTo(X(a.start.x), Y(a.start.y));
      vx.lineTo(X(a.stop.x), Y(a.stop.y));
      vx.stroke();
      vx.setLineDash([]);
    }
    vx.font = 'bold 12px system-ui';
    vx.textAlign = 'center';
    vx.lineWidth = 3;
    vx.strokeStyle = '#05070a';
    const label = `${a.i + 1}${a.p.air ? ' air' : ''}`;
    vx.strokeText(label, X(b.left + b.w / 2), Y(b.top) - 4);
    vx.fillStyle = col;
    vx.fillText(label, X(b.left + b.w / 2), Y(b.top) - 4);
  }
}

// Viewport mouse.
type Drag =
  | { kind: 'body'; ev: Ev; target?: number; orig: Ev; sx: number; sy: number; scale: number; before: string }
  | { kind: 'point'; ev: Ev; i: number; orig: PathPt; sx: number; sy: number; scale: number; before: string }
  | { kind: 'bar'; b: Barrier; orig: [number, number]; sx: number; sy: number; scale: number; before: string }
  | { kind: 'spt'; p: SPoint; from: boolean; orig: SPoint; sx: number; sy: number; scale: number; before: string };
let drag: Drag | null = null;

function pictureXY(e: MouseEvent) {
  const r = vc.getBoundingClientRect();
  return { sx: (e.clientX - r.left - P.x) / P.w, sy: (e.clientY - r.top - P.y) / P.h };
}

vc.addEventListener('pointerdown', (e) => {
  if (!level) return;
  const { sx, sy } = pictureXY(e);
  const view = viewAt(scene(), playhead);
  if (place?.type === 'barrier') {
    const p = unproject(view, sx, sy, 0.45);
    const b: Barrier = { sprite: { sheet: place.id, animation: place.anim! }, at: [r3(clamp(p.x, -0.5, 1.5)), r3(clamp(p.y, -0.5, 1.5))], depth: 0.45 };
    edit(() => (scene().barriers ??= []).push(b));
    select({ kind: 'barrier', b });
    if (!e.shiftKey) setPlace(null);
    return;
  }
  if (place?.type === 'spoint') {
    const pts = arenaPoints();
    const air = place.id === 'air';
    const p = unproject(view, sx, sy, 0.5);
    const pt: SPoint = { at: [r3(clamp(p.x, -0.5, 1.5)), r3(clamp(p.y, -0.5, 1.5))], depth: 0.5, ...(air ? { air: true } : {}) };
    edit(() => pts.push(pt));
    select({ kind: 'spoint', i: pts.length - 1 });
    if (!e.shiftKey) setPlace(null);
    return;
  }
  if (place) {
    const p = unproject(view, sx, sy, 0.5);
    const at: [number, number] = [r3(clamp(p.x, -0.5, 1.5)), r3(clamp(p.y, -0.5, 1.5))];
    const ev: Ev =
      place.type === 'spawn'
        ? { t: r3(playhead), type: 'spawn', actor: place.id, at, tag: freeTag(scene(), place.id.slice(0, 1)), ...(placeable(place.id) && pack?.actors.get(place.id)?.explode ? { placed: true } : {}) }
        : { t: r3(playhead), type: 'pickup', pickup: place.id, at };
    edit(() => scene().events.push(ev));
    select({ kind: 'event', ev });
    if (!e.shiftKey) setPlace(null);
    return;
  }
  const before = JSON.stringify(level);
  const hs = pathHandles(view);
  const hit = hs.findIndex((h) => Math.hypot((h.sx - sx) * P.w, (h.sy - sy) * P.h) < 9);
  if (hit >= 0 && sel?.kind === 'event') {
    sel.point = hit;
    drag = { kind: 'point', ev: sel.ev, i: hit, orig: { ...hs[hit]!.k }, sx, sy, scale: dscale(view, hs[hit]!.depth), before };
    vc.setPointerCapture(e.pointerId);
    return refresh();
  }
  // Survival points first: they are drawn over the scene's own events (which a survival level does not use).
  const shapes = arenaShapes(view);
  const from = shapes.find((a) => a.start && Math.hypot((a.start.x - sx) * P.w, (a.start.y - sy) * P.h) < 9);
  const spt = from ?? shapes.sort((a, b) => a.depth - b.depth).find((a) => inBox(a.box, sx, sy));
  if (spt) {
    sel = { kind: 'spoint', i: spt.i };
    drag = { kind: 'spt', p: spt.p, from: !!from, orig: structuredClone(spt.p), sx, sy, scale: dscale(view, spt.depth), before };
    vc.setPointerCapture(e.pointerId);
    return refresh();
  }
  const list = items(view)
    .filter((it) => it.box && (it.ev || it.bar))
    .sort((a, b) => a.depth - b.depth);
  const it = list.find((x) => inBox(x.box!, sx, sy));
  if (!it) return select(null);
  if (it.bar) {
    sel = { kind: 'barrier', b: it.bar };
    drag = { kind: 'bar', b: it.bar, orig: [...it.bar.at], sx, sy, scale: dscale(view, it.depth), before };
    vc.setPointerCapture(e.pointerId);
    return refresh();
  }
  sel = { kind: 'event', ev: it.ev!, target: it.target };
  const orig = structuredClone(it.ev!);
  const isMsg = it.ev!.type === 'message';
  if (isMsg) orig.at = msgAt(it.ev!);
  drag = { kind: 'body', ev: it.ev!, target: it.target, orig, sx, sy, scale: isMsg ? 1 : dscale(view, it.depth), before };
  vc.setPointerCapture(e.pointerId);
  refresh();
});

vc.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const { sx, sy } = pictureXY(e);
  const dx = (sx - drag.sx) / drag.scale, dy = (sy - drag.sy) / drag.scale;
  if (drag.kind === 'spt') (drag.from ? moveFrom : movePoint)(drag.p, drag.orig, dx, dy);
  else if (drag.kind === 'bar') drag.b.at = [r3(clamp(drag.orig[0] + dx, -0.5, 1.5)), r3(clamp(drag.orig[1] + dy, -0.5, 1.5))];
  else if (drag.kind === 'point') {
    const k = (drag.ev.path as PathPt[])[drag.i]!;
    k.x = r3(clamp(drag.orig.x + dx, -0.5, 1.5));
    k.y = r3(clamp(drag.orig.y + dy, -0.5, 1.5));
    // The spawn point is where a path starting at 0 s begins; keep them together.
    if (drag.i === 0 && k.t === 0 && Array.isArray(drag.ev.at)) drag.ev.at = [k.x, k.y];
  } else if (drag.target !== undefined) {
    const t = (drag.ev.targets as Target[])[drag.target]!, o = (drag.orig.targets as Target[])[drag.target]!;
    t.at = [r3(clamp(o.at[0] + dx, -0.5, 1.5)), r3(clamp(o.at[1] + dy, -0.5, 1.5))];
  } else {
    const o = structuredClone(drag.orig);
    moveStart(o, dx, dy);
    if (Array.isArray(o.at)) drag.ev.at = drag.ev.type === 'message' ? [r3(clamp(o.at[0] as number, 0, 1)), r3(clamp(o.at[1] as number, 0, 1))] : o.at;
    if (o.path) drag.ev.path = o.path;
  }
});

const endDrag = () => {
  if (!drag) return;
  const before = drag.before;
  drag = null;
  commit(before);
};
vc.addEventListener('pointerup', endDrag);
vc.addEventListener('pointercancel', endDrag);

let wheelSnap: { before: string; at: number } | null = null;
vc.addEventListener(
  'wheel',
  (e) => {
    if (!sel || sel.kind === 'cam' || !level) return;
    const cur = sel;
    if (cur.kind === 'spoint') {
      const p = arenaPoints()[cur.i];
      if (!p) return;
      e.preventDefault();
      const now = performance.now();
      if (!wheelSnap || now - wheelSnap.at > 600) wheelSnap = { before: JSON.stringify(level), at: now };
      wheelSnap.at = now;
      pushDepth(p, e.deltaY > 0 ? 0.02 : -0.02);
      const before = wheelSnap.before;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelSnap = null;
        commit(before);
      }, 600);
      return setStatus(`Depth ${p.depth}`);
    }
    const holder: { depth?: number } | null =
      cur.kind === 'barrier' ? cur.b : cur.target !== undefined ? (cur.ev.targets as Target[])[cur.target]! : ['spawn', 'pickup', 'effect', 'trigger'].includes(cur.ev.type) ? (cur.ev as { depth?: number }) : null;
    if (!holder) return;
    e.preventDefault();
    const now = performance.now();
    if (!wheelSnap || now - wheelSnap.at > 600) wheelSnap = { before: JSON.stringify(level), at: now };
    wheelSnap.at = now;
    holder.depth = r3(clamp((holder.depth ?? (cur.kind === 'barrier' ? 0.45 : 0.5)) + (e.deltaY > 0 ? 0.02 : -0.02), 0, 1));
    const before = wheelSnap.before;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelSnap = null;
      commit(before);
    }, 600);
    setStatus(`Depth ${holder.depth}`);
  },
  { passive: false },
);
let wheelTimer: ReturnType<typeof setTimeout> | undefined;

// ---------- Palette ----------

function setPlace(p: typeof place) {
  place = p;
  for (const b of $('palette').querySelectorAll('button')) b.classList.toggle('on', !!p && b.dataset.id === `${p.type}:${p.id}:${p.anim ?? ''}`);
}

/** The tags picked over the palette: only what has all of them is shown. */
const paletteTags = new Set<string>();

function buildPalette() {
  const box = $('palette');
  box.innerHTML = '';
  const tagsOf: string[][] = [];
  if (!pack) {
    box.innerHTML = '<p class="hint">The pack has errors; fix them to place actors.</p>';
    return;
  }
  const add = (type: 'spawn' | 'pickup' | 'barrier', id: string, sheet: string | undefined, anim: string, tags: string[]) => {
    const b = document.createElement('button');
    b.dataset.tags = tags.join('|');
    tagsOf.push(tags);
    const want = type === 'barrier' ? anim : undefined;
    b.dataset.id = `${type}:${id}:${want ?? ''}`;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 96;
    const sh = sheet ? pack!.sheets.get(sheet) : undefined;
    if (sh) {
      const fr = frameOf(sh, anim, 0);
      const s = Math.min(128 / fr.w, 96 / fr.h);
      drawFrame(c.getContext('2d')!, sh.id, anim, 0, (128 - fr.w * s) / 2, (96 - fr.h * s) / 2, fr.w * s, fr.h * s);
    }
    const l = document.createElement('span');
    l.textContent = want ?? id;
    b.append(c, l);
    b.title = type === 'spawn' ? `Place actor ${id} (Shift+click to place several)` : type === 'pickup' ? `Place pickup ${id}` : `Place barrier ${anim} from ${id}`;
    b.onclick = () => setPlace(place?.id === id && place.type === type && place.anim === want ? null : { type, id, anim: want });
    box.append(b);
  };
  for (const a of pack.actors.values()) if (a.kind !== 'projectile') add('spawn', a.id, a.sprite.sheet, firstAnim(a.animations.idle), actorTags(a));
  for (const p of pack.pickups?.pickups ?? []) add('pickup', p.id, p.sprite?.sheet, p.sprite?.animation ?? '', pickupTags(p));
  // Barriers: every frame of the sheets no actor, pickup or choice uses (prop sheets), and any sheet a barrier uses already.
  const used = new Set<string>([...pack.actors.values()].map((a) => a.sprite.sheet));
  for (const p of pack.pickups?.pickups ?? []) if (p.sprite) used.add(p.sprite.sheet);
  const barrierSheets = new Set<string>();
  for (const lv of pack.levels.values())
    for (const sc of lv.scenes) {
      for (const b of sc.barriers) barrierSheets.add(b.sprite.sheet);
      for (const e of sc.events) if (e.type === 'choice') for (const t of e.targets) used.add(t.sprite.sheet);
    }
  for (const sh of pack.sheets.values()) if (barrierSheets.has(sh.id) || !used.has(sh.id)) for (const anim of Object.keys(sh.animations)) add('barrier', sh.id, sh.id, anim, ['barrier']);
  const filter = () => {
    for (const b of box.querySelectorAll<HTMLButtonElement>('button')) b.hidden = !shows((b.dataset.tags ?? '').split('|'), paletteTags);
  };
  filterChips($('paletteFilter'), tagsOf, filter, paletteTags);
  filter();
}

// ---------- Timeline ----------

const tc = $<HTMLCanvasElement>('timeline');
const tx = tc.getContext('2d')!;
const GUTTER = 78, RULER = 20, LANE = 33;
const LANES = ['camera', 'actors', 'items', 'flow', 'text, sound'];
const laneOf = (type: string) => ({ spawn: 1, move: 1, pickup: 2, effect: 2, checkpoint: 3, choice: 3, hold: 3, end_scene: 3, trigger: 3, message: 4, sound: 4 })[type] ?? 3;
let tlHits: { x: number; y: number; w: number; h: number; sel: TimedSel }[] = [];
type TimedSel = Exclude<Sel, null | { kind: 'barrier' } | { kind: 'spoint' }>;
let span = 10;
const tX = (t: number) => GUTTER + (t / span) * (tc.clientWidth - GUTTER - 14);
const xT = (x: number) => ((x - GUTTER) / (tc.clientWidth - GUTTER - 14)) * span;

function label(e: Ev): string {
  return (e.players ? `${e.players}P ` : '') + label1(e);
}
function label1(e: Ev): string {
  switch (e.type) {
    case 'spawn':
      return `${e.actor}${e.tag ? ' #' + e.tag : ''}`;
    case 'move':
      return `move #${e.target}`;
    case 'pickup':
      return String(e.pickup);
    case 'checkpoint':
      return `✓ ${e.id}`;
    case 'choice':
      return `choice${e.id ? ' ' + e.id : ''}`;
    case 'hold':
      return `hold ${e.until ?? 'clear'}${e.until !== 'time' && e.linger ? ` +${e.linger}s pickups` : ''}`;
    case 'sound':
      return `♪ ${e.sfx}`;
    case 'message':
      return `“${typeof e.text === 'string' ? e.text : '…'}”`;
    case 'effect':
      return `✶ ${e.particle}`;
    case 'trigger':
      return `◎ ${e.id}${e.goto !== undefined ? ' → ' + e.goto : ''}`;
    default:
      return `end → ${e.goto ?? 'next'}`;
  }
}

function barLength(e: Ev): number {
  const path = e.path as PathPt[] | undefined;
  if (path?.length) return pathLength(path);
  if (e.type === 'message') return (e.duration as number | undefined) ?? 2;
  if (e.type === 'hold') return ((e.until === 'time' ? e.time : e.max_hold) as number | undefined) ?? 0;
  if (e.type === 'choice') return (e.timeout as number | undefined) ?? 0;
  if (e.type === 'pickup') return (e.lifetime as number | undefined) ?? pickupDef(e.pickup as string)?.lifetime ?? 8;
  if (e.type === 'trigger') return (e.lifetime as number | undefined) ?? 0;
  return 0;
}

function drawTimeline() {
  const dpr = devicePixelRatio || 1;
  const W = tc.clientWidth, H = tc.clientHeight;
  if (tc.width !== Math.round(W * dpr) || tc.height !== Math.round(H * dpr)) {
    tc.width = Math.round(W * dpr);
    tc.height = Math.round(H * dpr);
  }
  tx.setTransform(dpr, 0, 0, dpr, 0, 0);
  tx.fillStyle = '#0f1216';
  tx.fillRect(0, 0, W, H);
  tlHits = [];
  if (!level) return;
  const s = scene();
  span = Math.max(sceneSpan(s), Math.ceil(playhead + 1));
  // Ruler.
  tx.fillStyle = '#14181e';
  tx.fillRect(0, 0, W, RULER);
  const step = span > 60 ? 10 : span > 24 ? 5 : span > 10 ? 2 : 1;
  tx.font = '10px system-ui';
  tx.textAlign = 'left';
  for (let t = 0; t <= span; t += step) {
    tx.fillStyle = '#2c333d';
    tx.fillRect(Math.round(tX(t)), RULER, 1, H - RULER);
    tx.fillStyle = '#9aa4b1';
    tx.fillText(`${t}s`, tX(t) + 3, 13);
  }
  LANES.forEach((n, i) => {
    const y = RULER + i * LANE;
    tx.fillStyle = i % 2 ? '#12161b' : '#0f1216';
    tx.fillRect(GUTTER, y, W - GUTTER, LANE);
    tx.fillStyle = '#14181e';
    tx.fillRect(0, y, GUTTER, LANE);
    tx.fillStyle = '#9aa4b1';
    tx.fillText(n, 6, y + LANE / 2 + 4);
  });
  if (s.duration) {
    tx.fillStyle = '#ff7a6b';
    tx.fillRect(Math.round(tX(s.duration)), RULER, 2, H - RULER);
  }
  // Camera keys.
  s.camera.forEach((k) => {
    const x = tX(k.t), y = RULER + LANE / 2;
    const on = sel?.kind === 'cam' && sel.key === k;
    tx.fillStyle = on ? '#e8b04a' : COLORS.camera!;
    tx.beginPath();
    tx.moveTo(x, y - 7);
    tx.lineTo(x + 7, y);
    tx.lineTo(x, y + 7);
    tx.lineTo(x - 7, y);
    tx.fill();
    tlHits.push({ x: x - 7, y: y - 8, w: 14, h: 16, sel: { kind: 'cam', key: k } });
  });
  // Events, two rows per lane so neighbors do not cover each other.
  const lastX = [-1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9, -1e9];
  for (const e of s.events) {
    const lane = laneOf(e.type);
    const x = tX(e.t);
    const row = x - lastX[lane * 2]! > 90 ? 0 : x - lastX[lane * 2 + 1]! > 90 ? 1 : 0;
    const text = label(e);
    tx.font = '11px system-ui';
    lastX[lane * 2 + row] = x + Math.min(tx.measureText(text).width, 140) - 80;
    const y = RULER + lane * LANE + 4 + row * 13;
    const on = sel?.kind === 'event' && sel.ev === e;
    const col = COLORS[e.type] ?? '#fff';
    const bar = barLength(e);
    if (bar > 0) {
      tx.fillStyle = col + '33';
      tx.fillRect(x, y + 3, tX(e.t + bar) - x, 6);
    }
    tx.fillStyle = on ? '#e8b04a' : col;
    tx.fillRect(x - 3, y, 6, 12);
    tx.fillStyle = on ? '#e8b04a' : '#cfd6de';
    tx.fillText(text.length > 22 ? text.slice(0, 21) + '…' : text, x + 6, y + 10);
    tlHits.push({ x: x - 5, y: y - 1, w: 10 + Math.min(tx.measureText(text).width, 120), h: 14, sel: { kind: 'event', ev: e } });
  }
  // Playhead.
  const px = tX(playhead);
  tx.fillStyle = '#e8b04a';
  tx.fillRect(Math.round(px) - 1, 0, 2, H);
  tx.beginPath();
  tx.moveTo(px - 6, 0);
  tx.lineTo(px + 6, 0);
  tx.lineTo(px, 8);
  tx.fill();
  $('time').textContent = `${playhead.toFixed(2)} s / ${s.duration ? s.duration + ' s' : '—'}`;
}

type TDrag = { kind: 'playhead' } | { kind: 'item'; target: TimedSel; orig: number; x0: number; before: string };
let tdrag: TDrag | null = null;
const snap = (t: number, fine: boolean) => r3(Math.max(0, fine ? Math.round(t * 100) / 100 : Math.round(t * 10) / 10));

tc.addEventListener('pointerdown', (e) => {
  if (!level) return;
  const r = tc.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  tc.setPointerCapture(e.pointerId);
  const hit = y > RULER ? [...tlHits].reverse().find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) : undefined;
  if (hit) {
    select(hit.sel);
    const orig = hit.sel.kind === 'cam' ? hit.sel.key.t : hit.sel.ev.t;
    tdrag = { kind: 'item', target: hit.sel, orig, x0: x, before: JSON.stringify(level) };
    return;
  }
  if (x < GUTTER) return;
  tdrag = { kind: 'playhead' };
  playhead = snap(xT(x), true);
});
tc.addEventListener('pointermove', (e) => {
  if (!tdrag) return;
  const r = tc.getBoundingClientRect();
  const x = e.clientX - r.left;
  if (tdrag.kind === 'playhead') playhead = Math.max(0, xT(x));
  else {
    const t = snap(tdrag.orig + xT(x) - xT(tdrag.x0), e.shiftKey);
    if (tdrag.target.kind === 'cam') tdrag.target.key.t = t;
    else tdrag.target.ev.t = t;
  }
});
const endT = () => {
  const d = tdrag;
  tdrag = null;
  if (d?.kind === 'item') commit(d.before);
};
tc.addEventListener('pointerup', endT);
tc.addEventListener('pointercancel', endT);
tc.addEventListener('dblclick', (e) => {
  if (!level) return;
  const r = tc.getBoundingClientRect();
  const y = e.clientY - r.top;
  if (y < RULER || y > RULER + LANE) return;
  const t = snap(xT(e.clientX - r.left), e.shiftKey);
  const v = cameraAt(scene(), t);
  const key: CamKey = { t, x: r3(v.x), y: r3(v.y) };
  if (v.zoom !== 1) key.zoom = r3(v.zoom);
  edit(() => scene().camera.push(key));
  select({ kind: 'cam', key });
});

// ---------- Inspector ----------

const insp = $('inspector');

function num(get: () => number | undefined, set: (v: number | undefined) => void, o: { step?: number; min?: number; max?: number; optional?: boolean; placeholder?: string } = {}) {
  const i = el('input', { type: 'number', step: String(o.step ?? 0.1), placeholder: o.placeholder ?? '' });
  // Wide enough to read a long placeholder ("until clear", "the magazine"); 72 px otherwise.
  if ((o.placeholder ?? '').length > 4) i.style.width = `max(72px, calc(${o.placeholder!.length}ch + 30px))`;
  if (o.min !== undefined) i.min = String(o.min);
  if (o.max !== undefined) i.max = String(o.max);
  const v = get();
  i.value = v === undefined ? '' : String(v);
  i.onchange = () => {
    if (i.value === '') {
      if (o.optional) edit(() => set(undefined));
      else refresh();
      return;
    }
    let n = Number(i.value);
    if (!Number.isFinite(n)) return refresh();
    if (o.min !== undefined) n = Math.max(o.min, n);
    if (o.max !== undefined) n = Math.min(o.max, n);
    edit(() => set(r3(n)));
  };
  return i;
}
/** A color well with a reset button: blank uses the default. */
/**
 * A message color: preset swatches that are safe with the laser detector, and Custom… for any other
 * color; a strong red or green picked there is kept, with the same warning the pack check gives.
 */
function colorIn(get: () => string | undefined, set: (v: string | undefined) => void, def: string) {
  const pickColor = (v: string) => edit(() => set(v.toLowerCase() === def ? undefined : v.toLowerCase()));
  const cur = (get() ?? def).toLowerCase();
  const swatches = el(
    'span',
    { className: 'swatches' },
    ...MESSAGE_SWATCHES.map((c) => {
      const b = el('button', { className: `sw${c === cur ? ' on' : ''}`, title: c, onclick: () => pickColor(c) });
      b.style.background = c;
      return b;
    }),
  );
  const i = el('input', { type: 'color', value: cur, className: 'swatch', title: 'Custom color' });
  i.onchange = () => pickColor(i.value);
  const code = el('span', { className: 'hint' }, get() ?? `${def} (default)`);
  const tint = laserTint(cur);
  return el(
    'span',
    { className: 'colorin' },
    swatches,
    el('span', { className: 'row', style: 'margin:0' }, el('span', { className: 'hint' }, 'Custom…'), i, code, get() ? btn('×', () => edit(() => set(undefined)), 'Back to the default') : ''),
    tint ? el('span', { className: 'warnline' }, `${cur} is a strong ${tint}: the laser detector looks for ${tint} light and may take the text for a shot`) : '',
  );
}
/** A depth: a slider from 0 (near) to 1 (far) beside a number box. The picture follows the slider as it moves. */
function depthIn(get: () => number | undefined, set: (v: number | undefined) => void, placeholder: string, step = 0.02) {
  const n = num(get, set, { step, min: 0, max: 1, optional: true, placeholder });
  const r = el('input', { type: 'range', min: '0', max: '1', step: String(step), className: 'depth', title: '0 near, 1 far' });
  r.value = String(get() ?? Number(placeholder));
  let before: string | null = null;
  r.oninput = () => {
    before ??= JSON.stringify(level);
    set(Number(r.value));
    n.value = r.value;
  };
  r.onchange = () => {
    const b = before ?? JSON.stringify(level);
    before = null;
    set(r3(Number(r.value)));
    commit(b);
  };
  return el('span', { className: 'depthin' }, r, n);
}
function txt(get: () => string | undefined, set: (v: string | undefined) => void, o: { optional?: boolean; placeholder?: string; maxLength?: number } = {}) {
  const i = el('input', { type: 'text', value: get() ?? '', placeholder: o.placeholder ?? '' });
  if (o.maxLength) i.maxLength = o.maxLength;
  i.onchange = () => edit(() => set(i.value === '' && o.optional ? undefined : i.value));
  return i;
}
/** A text box for an id: as it is typed, letters go lowercase and anything an id cannot have becomes an underscore. */
function idTxt(get: () => string | undefined, set: (v: string | undefined) => void, o: { optional?: boolean; placeholder?: string } = {}) {
  const i = el('input', { type: 'text', value: get() ?? '', placeholder: o.placeholder ?? '' });
  i.maxLength = 48;
  i.oninput = () => {
    const at = i.selectionStart, clean = toId(i.value);
    if (clean === i.value) return;
    i.value = clean;
    if (at !== null) i.setSelectionRange(at, at);
  };
  i.onchange = () => {
    const v = toId(i.value.trim());
    if (v === '' && !o.optional) {
      i.value = get() ?? '';
      return setStatus('An id needs at least one character.');
    }
    edit(() => set(v === '' ? undefined : v));
  };
  return i;
}
function pick(options: string[], get: () => string | undefined, set: (v: string | undefined) => void, o: { optional?: boolean } = {}) {
  const s = el('select');
  const cur = get();
  const opts = [...options];
  if (cur !== undefined && !opts.includes(cur)) opts.unshift(cur);
  if (o.optional) s.append(el('option', { value: '' }, '(none)'));
  for (const v of opts) s.append(el('option', { value: v }, v === cur && !options.includes(v) ? `${v} (missing)` : v));
  s.value = cur ?? '';
  s.onchange = () => edit(() => set(s.value === '' && o.optional ? undefined : s.value));
  return s;
}
function btn(text: string, onclick: () => void, title = '') {
  return el('button', { className: 'small', textContent: text, title, onclick });
}
/** Sets or deletes an optional field. */
function put(o: object, k: string, v: unknown) {
  const r = o as Record<string, unknown>;
  if (v === undefined) delete r[k];
  else r[k] = v;
}
const vec = (o: { at: [number, number] } | Ev) => [
  num(() => (o.at as [number, number])[0], (v) => (o.at = [v!, (o.at as [number, number])[1]]), { step: 0.01, min: -0.5, max: 1.5 }),
  num(() => (o.at as [number, number])[1], (v) => (o.at = [(o.at as [number, number])[0], v!]), { step: 0.01, min: -0.5, max: 1.5 }),
];
const EASE = ['linear', 'ease-in', 'ease-out', 'ease-in-out'];

/** A flyer that shoots: a button that gives each point a stop long enough to shoot from, and bounce (README "Flyers"). */
function flyerStops(e: Ev, path: PathPt[]): Node[] {
  const def = pack!.actors.get(e.actor as string);
  const stop = flyerStop(def, def && pack!.sheets.get(def.sprite.sheet), resolveRules(pack!.rules, level as unknown as Level));
  if (stop === null) return [];
  const done = e.loop === 'bounce' && path.every((pt) => (pt.dwell ?? 0) >= stop);
  return [
    el(
      'div',
      { className: 'row' },
      btn('Stops to shoot', () => edit(() => { for (const pt of path) pt.dwell = Math.max(pt.dwell ?? 0, stop); e.loop = 'bounce'; }), `A stop of ${stop} s at each point, and bounce`),
      el('span', { className: 'hint' }, done ? `Stops long enough to shoot (${stop} s) at each point, and bounces.` : `A flyer shoots only while stopped: each point needs a stop of ${stop} s, then bounce.`),
    ),
  ];
}

function pathTable(e: Ev) {
  const path = e.path as PathPt[];
  const t = el('table', { className: 'pts' }, el('tr', {}, ...['t (s)', 'x', 'y', 'depth', 'easing', ''].map((h) => el('th', {}, h))));
  path.forEach((k, i) => {
    const row = el(
      'tr',
      { className: sel?.kind === 'event' && sel.point === i ? 'sel' : '' },
      el('td', {}, num(() => k.t, (v) => (k.t = v!), { min: 0 })),
      el('td', {}, num(() => k.x, (v) => (k.x = v!), { step: 0.01, min: -0.5, max: 1.5 })),
      el('td', {}, num(() => k.y, (v) => (k.y = v!), { step: 0.01, min: -0.5, max: 1.5 })),
      el('td', {}, num(() => k.depth, (v) => put(k, 'depth', v), { step: 0.02, min: 0, max: 1, optional: true })),
      el('td', {}, pick(EASE, () => k.easing ?? 'linear', (v) => put(k, 'easing', v === 'linear' ? undefined : v))),
      el('td', {}, path.length > 1 ? btn('✕', () => edit(() => path.splice(i, 1)), 'Remove point') : ''),
    );
    row.onclick = (ev) => {
      if ((ev.target as HTMLElement).tagName === 'TD' && sel?.kind === 'event') {
        sel.point = i;
        refresh();
      }
    };
    // Stop here: dwell seconds, crouched or not.
    const crouch = el('input', { type: 'checkbox', checked: !!k.crouch, title: 'Crouch while stopped (behind cover)' });
    crouch.onchange = () => edit(() => put(k, 'crouch', crouch.checked || undefined));
    const stop = el(
      'tr',
      { className: sel?.kind === 'event' && sel.point === i ? 'sel' : '' },
      el('td', { colSpan: 6 }, el('div', { className: 'row', style: 'margin:0 0 4px' }, el('span', { className: 'hint' }, 'stop for'), num(() => k.dwell, (v) => put(k, 'dwell', v), { min: 0.1, optional: true, placeholder: '0' }), el('span', { className: 'hint' }, 's'), el('label', { className: 'hint' }, crouch, ' crouch'))),
    );
    t.append(row, stop);
  });
  return el(
    'div',
    {},
    t,
    el(
      'div',
      { className: 'row' },
      btn('Add point', () =>
        edit(() => {
          path.sort((a, b) => a.t - b.t);
          const l = path[path.length - 1]!;
          path.push({ t: r3(l.t + 1), x: r3(clamp(l.x + 0.1, -0.5, 1.5)), y: l.y });
        }),
      ),
      el('span', { className: 'hint' }, 'Times count from the event, not counting stops. Drag the points in the picture.'),
    ),
    field(
      'then',
      pick(['stay at the end', 'cycle', 'bounce'], () => (e.loop as string | undefined) ?? 'stay at the end', (v) => put(e, 'loop', v === 'stay at the end' ? undefined : v)),
    ),
    el('p', { className: 'hint' }, 'Cycle walks back to the first point and goes round again; bounce goes back along the path.'),
    ...flyerStops(e, path),
    field('fire while moving', fireMoving(e), el('span', { className: 'hint' }, 'else, with stops, only while stopped')),
    el('p', { className: 'hint' }, 'Shots on the move land less often (the attack\'s moving_accuracy).'),
  );
}

/** Whether an actor can be placed in the world from the start (a spawn's placed): anything but a projectile, in a world level with stations. */
function placeable(actor: string) {
  const kind = pack?.actors.get(actor)?.kind;
  return !!level?.world && !!scene().station && !!kind && kind !== 'projectile';
}

function fireMoving(e: Ev) {
  const c = el('input', { type: 'checkbox', checked: !!e.fire_while_moving });
  c.onchange = () => edit(() => put(e, 'fire_while_moving', c.checked || undefined));
  return c;
}

function barrierForm(b: Barrier): Node[] {
  const I = ids();
  const sh = I.sheets.find((x) => x.id === b.sprite.sheet);
  return [
    el('h3', {}, 'Barrier'),
    field('sprite', pick(I.sheets.map((x) => x.id), () => b.sprite.sheet, (v) => (b.sprite = { sheet: v!, animation: I.sheets.find((x) => x.id === v)?.anims[0] ?? b.sprite.animation })), pick(sh?.anims ?? [], () => b.sprite.animation, (v) => (b.sprite.animation = v!))),
    field('at (x, y)', ...vec(b)),
    field('depth', depthIn(() => b.depth, (v) => put(b, 'depth', v), '0.45')),
    el('p', { className: 'hint' }, 'Depth: nearer than the actors it hides.'),
    field('height', num(() => b.height, (v) => put(b, 'height', v), { step: 0.01, min: 0.01, optional: true, placeholder: '0.24' })),
    field('blocks shots', (() => {
      const c = el('input', { type: 'checkbox', checked: b.blocks !== false });
      c.onchange = () => edit(() => put(b, 'blocks', c.checked ? undefined : false));
      return c;
    })()),
    el('p', { className: 'hint' }, 'Drawn at its depth like a sprite. Shots that land on it do not reach actors behind it. Its bottom edge sits at y.'),
    el('div', { className: 'row', style: 'margin-top:10px' }, btn('Duplicate', duplicateSelection, 'Ctrl+D'), btn('Delete', deleteSelection, 'Del'), btn('Done', () => select(null), 'Esc')),
  ];
}

function eventForm(e: Ev): Node[] {
  const s = scene();
  const I = ids();
  const out: Node[] = [field('time (s)', num(() => e.t, (v) => (e.t = v!), { min: 0 }))];
  {
    // Which games it happens in: both, one-player only, or two-player only (an extra for the second half).
    const s = el('select', {}, el('option', { value: '' }, 'any number'), el('option', { value: '1' }, '1 player only'), el('option', { value: '2' }, '2 players only'));
    s.value = e.players === undefined ? '' : String(e.players);
    s.onchange = () => edit(() => put(e, 'players', s.value ? Number(s.value) : undefined));
    out.push(field('players', s));
    if ((e.type === 'spawn' || e.type === 'pickup') && e.players === undefined)
      out.push(el('div', { className: 'row' }, btn('Add a 2-player copy', twoPlayerCopy, 'A copy mirrored to the other half, for two players only'), el('span', { className: 'hint' }, 'Mirrored to the other half, path and all; only when two play.')));
    out.push(el('p', { className: 'hint' }, e.players === 2 ? 'Only when two play split screen: an extra for the second half. A one-player game leaves it out. The balance score counts it.' : e.players === 1 ? 'Left out when two play: replace it with a two-player version, or leave it to one half.' : 'Happens in every game. Set 2 players only for an extra that helps balance a split screen.'));
  }
  const depthField = () => field('depth', depthIn(() => e.depth as number | undefined, (v) => put(e, 'depth', v), '0.5'));
  switch (e.type) {
    case 'spawn': {
      out.push(field('actor', pick(I.actors, () => e.actor as string, (v) => (e.actor = v)), btn('Edit…', () => editActor(e.actor as string), 'Edit this actor: its sheet, animations, hit zones, health, points and attack')));
      out.push(field('at (x, y)', ...vec(e)));
      out.push(depthField());
      const fr = frameOf3(scene());
      if (fr) {
        out.push(
          el(
            'div',
            { className: 'row' },
            btn('On the ground', () =>
              edit(() => {
                // Feet on the ground at its depth: the spawn point and every path point (each at its own depth).
                const d = (e.depth as number | undefined) ?? 0.5;
                const at = e.at as [number, number];
                e.at = [at[0], r3(groundY(fr, d))];
                for (const k of (e.path as PathPt[] | undefined) ?? []) k.y = r3(groundY(fr, k.depth ?? d));
              }),
            ),
            el('span', { className: 'hint' }, 'Stands it on the floor of the world at its depth.'),
          ),
        );
      }
      if (placeable(e.actor as string) || e.placed) {
        const c = el('input', { type: 'checkbox', checked: !!e.placed });
        c.onchange = () => edit(() => put(e, 'placed', c.checked || undefined));
        out.push(field('placed in the world', c), el('p', { className: 'hint' }, 'There from the start of the level: seen, and shootable, while the camera is still on its way here, instead of appearing at its time. Until its time it stands where its path starts and does nothing (an enemy holds its fire and stays down behind cover); then it acts as if it had just appeared. Barrels set to go off ahead of you, or a sentry already in the next room.'));
      }
      out.push(field('tag', idTxt(() => e.tag as string | undefined, (v) => put(e, 'tag', v), { optional: true, placeholder: 'for move events' })));
      out.push(field('escapes after (s)', num(() => e.escape as number | undefined, (v) => put(e, 'escape', v), { min: 0.1, step: 0.5, optional: true, placeholder: 'stays' })));
      out.push(el('p', { className: 'hint' }, "If not killed by then it flies up and away, and counts as escaped. It also goes when the scene's shots run out."));
      {
        const own = pack?.actors.get(e.actor as string)?.drops;
        out.push(field('drops', pick(I.pickups, () => e.drop as string | undefined, (v) => put(e, 'drop', v), { optional: true })));
        out.push(el('p', { className: 'hint' }, `A pickup it always leaves where it dies. ${own?.length ? `(none): its actor's drops, ${own.map((d) => `${d.pickup} ${Math.round(d.chance * 100)}%`).join(', then ')}.` : '(none): nothing; its actor has no drops.'}`));
      }
      if (e.path) {
        out.push(el('h3', {}, 'Path'), pathTable(e), el('div', { className: 'row' }, btn('Remove path', () => edit(() => delete e.path))));
      } else {
        const [x, y] = e.at as [number, number];
        out.push(el('div', { className: 'row' }, btn('Add path', () => edit(() => (e.path = [{ t: 0, x, y }, { t: 2, x: r3(clamp(x + 0.2, -0.5, 1.5)), y }]))), el('span', { className: 'hint' }, 'Makes it move after it appears.')));
      }
      const def = pack?.actors.get(e.actor as string);
      if (def) out.push(el('p', { className: 'hint' }, `${def.kind}, health ${def.health}, ${def.points} points${def.attack ? `, attacks after ${def.attack.delay} s for ${def.attack.damage}` : ''}.`));
      break;
    }
    case 'move':
      out.push(field('target tag', pick(tags(s), () => e.target as string, (v) => (e.target = v))));
      out.push(el('h3', {}, 'Path'), pathTable(e));
      break;
    case 'pickup':
      out.push(field('pickup', pick(I.pickups, () => e.pickup as string, (v) => (e.pickup = v)), btn('Edit…', () => openForm(`pickup:${e.pickup as string}`), 'Edit this pickup: what it gives, its size, lifetime, points, sound and sprite')));
      out.push(field('at (x, y)', ...vec(e)));
      out.push(depthField());
      out.push(field('lifetime (s)', num(() => e.lifetime as number | undefined, (v) => put(e, 'lifetime', v), { min: 0.1, optional: true, placeholder: String(pickupDef(e.pickup as string)?.lifetime ?? 8) })));
      out.push(...pickupSettings(e));
      break;
    case 'checkpoint':
      out.push(field('id', idTxt(() => e.id as string, (v) => (e.id = v ?? ''))));
      break;
    case 'choice': {
      out.push(field('id', idTxt(() => e.id as string | undefined, (v) => put(e, 'id', v), { optional: true, placeholder: 'for conditions' })));
      out.push(field('timeout (s)', num(() => e.timeout as number | undefined, (v) => put(e, 'timeout', v), { min: 0.1, optional: true })));
      const targets = e.targets as Target[];
      out.push(field('default', pick(targets.map((t) => t.id), () => e.default as string | undefined, (v) => put(e, 'default', v), { optional: true })));
      const gotos = ['next', 'end', ...level!.scenes.map((x) => x.id)];
      targets.forEach((t, i) => {
        const on = sel?.kind === 'event' && sel.target === i;
        out.push(el('h3', { style: on ? 'color:#e8b04a' : '' }, `Target ${i + 1}`));
        out.push(field('id', idTxt(() => t.id, (v) => (t.id = v ?? ''))));
        out.push(field('goes to', pick(gotos, () => t.goto, (v) => (t.goto = v!))));
        out.push(field('sets flag', idTxt(() => t.sets_flag, (v) => put(t, 'sets_flag', v), { optional: true })));
        out.push(field('at (x, y)', ...vec(t)));
        out.push(field('depth', depthIn(() => t.depth, (v) => put(t, 'depth', v), '0.5')));
        const sh = I.sheets.find((x) => x.id === t.sprite.sheet);
        out.push(field('sprite', pick(I.sheets.map((x) => x.id), () => t.sprite.sheet, (v) => (t.sprite = { sheet: v!, animation: I.sheets.find((x) => x.id === v)?.anims[0] ?? t.sprite.animation })), pick(sh?.anims ?? [], () => t.sprite.animation, (v) => (t.sprite.animation = v!))));
        if (targets.length > 1) out.push(el('div', { className: 'row' }, btn('Remove target', () => edit(() => targets.splice(i, 1)))));
      });
      out.push(el('div', { className: 'row' }, btn('Add target', () => edit(() => targets.push({ ...structuredClone(targets[targets.length - 1]!), id: freeId(targets.map((x) => x.id), 'target') })))));
      break;
    }
    case 'hold':
      out.push(field('until', pick(['clear', 'time'], () => (e.until as string | undefined) ?? 'clear', (v) => put(e, 'until', v === 'clear' ? undefined : v))));
      if (e.until === 'time') out.push(field('time (s)', num(() => e.time as number | undefined, (v) => put(e, 'time', v), { min: 0.1, optional: true })));
      out.push(field('max hold (s)', num(() => e.max_hold as number | undefined, (v) => put(e, 'max_hold', v), { min: 0.1, optional: true })));
      out.push(el('p', { className: 'hint' }, 'Stops the scene clock until the enemies are cleared (or for a time).'));
      if (e.until !== 'time') {
        out.push(field('linger for pickups (s)', num(() => e.linger as number | undefined, (v) => put(e, 'linger', v), { min: 0.1, step: 0.5, optional: true, placeholder: 'none' })));
        out.push(el('p', { className: 'hint' }, 'Once cleared, waits up to this long more while pickups are still on screen, so they can be shot; it goes on as soon as the last is taken or gone. Without it, the scene goes on at once.'));
      }
      break;
    case 'sound':
      out.push(field('sound', pick(I.sfx, () => e.sfx as string, (v) => (e.sfx = v))));
      out.push(field('volume', num(() => e.volume as number | undefined, (v) => put(e, 'volume', v), { step: 0.05, min: 0, max: 1, optional: true })));
      break;
    case 'message': {
      if (typeof e.text === 'string' || e.text === undefined) out.push(field('text', txt(() => e.text as string, (v) => (e.text = v ?? ''), { maxLength: 120 })));
      out.push(field('duration (s)', num(() => e.duration as number | undefined, (v) => put(e, 'duration', v), { min: 0.1, optional: true, placeholder: '2' })));
      out.push(
        field(
          'position',
          pick(['top', 'center', 'bottom', 'custom'], () => (e.at ? 'custom' : ((e.position as string | undefined) ?? 'center')), (v) => {
            if (v === 'custom') return void (e.at = msgAt(e));
            delete e.at;
            put(e, 'position', v === 'center' ? undefined : v);
          }),
        ),
      );
      if (e.at) {
        const at = e.at as [number, number];
        out.push(
          field(
            'at (x, y)',
            num(() => at[0], (v) => (at[0] = v ?? 0.5), { step: 0.01, min: 0, max: 1 }),
            num(() => at[1], (v) => (at[1] = v ?? 0.5), { step: 0.01, min: 0, max: 1 }),
          ),
          el('p', { className: 'hint' }, 'Middle of the text: 0 to 1 across and down the screen. Or drag it in the picture.'),
        );
      }
      out.push(el('h3', {}, 'Look'));
      out.push(field('font', pick([...MESSAGE_FONTS], () => (e.font as string | undefined) ?? 'sans', (v) => put(e, 'font', v === 'sans' ? undefined : v))));
      const bold = el('input', { type: 'checkbox', checked: e.bold !== false });
      bold.onchange = () => edit(() => put(e, 'bold', bold.checked ? undefined : false));
      out.push(field('bold', bold));
      out.push(field('size', num(() => e.size as number | undefined, (v) => put(e, 'size', v), { step: 0.5, min: 1, max: 20, optional: true, placeholder: '5.5' }), el('span', { className: 'hint' }, '% of screen height')));
      out.push(field('color', colorIn(() => e.color as string | undefined, (v) => put(e, 'color', v), '#ffffff')));
      out.push(field('outline', colorIn(() => e.outline as string | undefined, (v) => put(e, 'outline', v), '#000000')));
      out.push(field('blink (per s)', num(() => e.blink as number | undefined, (v) => put(e, 'blink', v || undefined), { step: 0.5, min: 0, max: 20, optional: true, placeholder: 'off' }), el('span', { className: 'hint' }, 'on half of each blink')));
      break;
    }
    case 'effect':
      out.push(field('particles', pick(I.particles, () => e.particle as string, (v) => (e.particle = v))));
      out.push(field('at (x, y)', ...vec(e)));
      out.push(depthField());
      break;
    case 'end_scene':
      out.push(field('goes to', pick(['next', 'end', ...level!.scenes.map((x) => x.id)], () => (e.goto as string | undefined) ?? 'next', (v) => (e.goto = v))));
      break;
    case 'trigger': {
      const spr = e.sprite as { sheet: string; animation: string };
      const sh = I.sheets.find((x) => x.id === spr.sheet);
      out.push(field('id', idTxt(() => e.id as string, (v) => (e.id = v ?? ''))));
      out.push(field('sprite', pick(I.sheets.map((x) => x.id), () => spr.sheet, (v) => (e.sprite = { sheet: v!, animation: I.sheets.find((x) => x.id === v)?.anims[0] ?? spr.animation })), pick(sh?.anims ?? [], () => spr.animation, (v) => (spr.animation = v!))));
      out.push(field('at (x, y)', ...vec(e)));
      out.push(depthField());
      out.push(field('size', num(() => e.height as number | undefined, (v) => put(e, 'height', v), { step: 0.01, min: 0.01, optional: true, placeholder: '0.1' })));
      out.push(field('lifetime (s)', num(() => e.lifetime as number | undefined, (v) => put(e, 'lifetime', v), { min: 0.1, optional: true, placeholder: 'rest of scene' })));
      out.push(el('h3', {}, 'When shot'));
      out.push(field('scene goes to', pick(['next', 'end', ...level!.scenes.map((x) => x.id)], () => e.goto as string | undefined, (v) => put(e, 'goto', v), { optional: true })));
      const now = el('input', { type: 'checkbox', checked: !!e.now });
      now.onchange = () => edit(() => put(e, 'now', now.checked || undefined));
      out.push(field('go at once', now, el('span', { className: 'hint' }, 'else when the scene ends')));
      out.push(field('sets flag', idTxt(() => e.sets_flag as string | undefined, (v) => put(e, 'sets_flag', v), { optional: true, placeholder: 'for campaign links' })));
      out.push(field('points', num(() => e.points as number | undefined, (v) => put(e, 'points', v === undefined ? undefined : Math.round(v)), { step: 50, min: 0, optional: true, placeholder: '0' })));
      out.push(field('sound', pick(I.sfx, () => e.sfx as string | undefined, (v) => put(e, 'sfx', v), { optional: true })));
      out.push(field('effect', pick(I.particles, () => e.effect as string | undefined, (v) => put(e, 'effect', v), { optional: true })));
      out.push(el('p', { className: 'hint' }, 'A shootable item, such as a switch, a sign or a barrel, that changes where the level goes.'));
      break;
    }
  }
  return out;
}


/** A station some meters on from another, looking the same way. */
function stationAhead(st: StationJ | undefined, m: number): StationJ {
  if (!st) return { at: [0, 0] };
  const h = ((st.heading ?? 0) * Math.PI) / 180;
  const out: StationJ = { at: [r3(st.at[0] + Math.sin(h) * m), r3(st.at[1] + Math.cos(h) * m)] };
  if (st.heading) out.heading = st.heading;
  return out;
}

/** Where this scene's camera stands in the world, and how it gets there. */
/**
 * After scene i's station moved (before: the level as it was), everything the scene places keeps its
 * place in the world: rewritten from before, so a drag never adds up rounding.
 */
function keepInWorld(i: number, before: LevelJ) {
  const s = level!.scenes[i], was = before.scenes[i];
  if (!s || !was) return;
  const from = frameOf3(was), to = frameOf3(s);
  if (!from || !to) return;
  const arenas = { dst: (survivalOf(level!)?.arenas ?? []) as unknown as Record<string, unknown>[], src: (survivalOf(before)?.arenas ?? []) as unknown as Record<string, unknown>[] };
  const lost = carryScene(s as unknown as Record<string, unknown>, was as unknown as Record<string, unknown>, from, to, arenas);
  if (lost) setStatus(`${lost} thing${lost === 1 ? '' : 's'} in this scene ${lost === 1 ? 'is' : 'are'} out of the new station's view (behind it, or nearer or farther than depth reaches), so ${lost === 1 ? 'it stays' : 'they stay'} put on screen instead.`);
}
/** A change to the scene's station (from the station form): its things stay where they are in the world. */
const restation = (s: SceneJ, change: () => void) => () => {
  const i = level!.scenes.indexOf(s), before = structuredClone(level!);
  change();
  keepInWorld(i, before);
};

function stationForm(s: SceneJ): Node[] {
  const st = s.station as StationJ | undefined;
  const out: Node[] = [el('h3', {}, 'Station')];
  if (!st) {
    out.push(el('p', { className: 'hint' }, 'This scene has no place in the world yet.'), el('div', { className: 'row' }, btn('Give it a station', () => edit(() => (s.station = stationAhead(level!.scenes[sceneI - 1]?.station as StationJ | undefined, 30))))));
    return out;
  }
  out.push(
    field(
      'at (x, z) m',
      num(() => st.at[0], (v) => restation(s, () => (st.at = [v ?? 0, st.at[1]]))(), { step: 1 }),
      num(() => st.at[1], (v) => restation(s, () => (st.at = [st.at[0], v ?? 0]))(), { step: 1 }),
    ),
    field('heading (°)', num(() => st.heading, (v) => restation(s, () => put(st, 'heading', v === undefined ? undefined : ((Math.round(v) % 360) + 360) % 360 || undefined))(), { step: 15, optional: true, placeholder: '0 north' }), el('span', { className: 'hint' }, '90 east, 180 south')),
    field('pitch (°)', num(() => st.pitch, (v) => restation(s, () => put(st, 'pitch', v || undefined))(), { step: 2, min: -60, max: 60, optional: true, placeholder: '0 level' })),
    field('eye height (m)', num(() => st.eye, (v) => restation(s, () => put(st, 'eye', v))(), { step: 0.1, min: 0.2, max: 50, optional: true, placeholder: String((level!.world as WorldJ).eye ?? 1.7) })),
    el('p', { className: 'hint' }, 'Moving or turning the station leaves what this scene places where it is in the world: the picture from here changes, not the place.'),
  );
  // Every scene that leads here (the next scene in the list, or a goto) is a way in, with its own via points and speed.
  const links = sceneLinks(level!.scenes as unknown as Parameters<typeof sceneLinks>[0]);
  const froms = links.flatMap((to, j) => (to.includes(sceneI) && level!.scenes[j]!.station ? [j] : []));
  if (sceneI > 0 || froms.length) {
    out.push(el('h3', {}, 'Arriving'));
    const speedHint = String((level!.world as WorldJ).speed ?? 6);
    for (const j of froms) {
      const id = level!.scenes[j]!.id;
      // From the scene before in the list the way is the station's own via, unless arrive_from has its own entry.
      const own = () => st.arrive_from?.[id];
      const plain = j === sceneI - 1 && !own();
      const entry = () => ((st.arrive_from ??= {})[id] ??= {});
      const tidy = () => {
        const e = own();
        if (e && !e.via?.length && e.speed === undefined) delete st.arrive_from![id];
        if (st.arrive_from && !Object.keys(st.arrive_from).length) delete st.arrive_from;
      };
      // The way's points, each with x and z to correct by hand; Place on map adds them by clicking, in order.
      const pts = () => mapView.viaOf(j, sceneI) ?? [];
      const placing = mapView.placingVia?.src === j && mapView.placingVia.to === sceneI;
      const rows = pts().map((_, k) =>
        field(
          `via ${k + 1} (x, z) m`,
          num(() => pts()[k]?.[0], (v) => (pts()[k]![0] = v ?? 0), { step: 0.5 }),
          num(() => pts()[k]?.[1], (v) => (pts()[k]![1] = v ?? 0), { step: 0.5 }),
          btn('✕', () => edit(() => {
            pts().splice(k, 1);
            mapView.tidy(j, sceneI);
          }), 'Remove this point'),
        ),
      );
      const place = btn(placing ? 'Stop placing' : pts().length ? 'Place more on map' : 'Place on map', () => {
        mapView.placingVia = placing ? null : { src: j, to: sceneI };
        if (!mapMode) setMap(true);
        else refresh();
      }, 'Click on the map to add the way\'s via points in order, from this way\'s start to this station; Esc stops');
      if (placing) place.classList.add('on');
      out.push(
        el('p', { className: 'hint' }, `From ${j + 1}. ${id}${j === sceneI - 1 ? '' : ' (a branch or rejoin)'}${pts().length ? '' : ': straight there'}`),
        ...rows,
        el('div', { className: 'row' }, travelBtn(j, sceneI), place),
        field('speed (m/s)', plain
          ? num(() => st.speed, (v) => put(st, 'speed', v), { step: 1, min: 0.5, optional: true, placeholder: speedHint })
          : num(() => own()?.speed, (v) => { put(entry(), 'speed', v); tidy(); }, { step: 1, min: 0.5, optional: true, placeholder: String(st.speed ?? speedHint) })),
      );
    }
    if (!froms.length) out.push(el('p', { className: 'hint' }, 'No scene leads here, so the camera never travels to this station.'));
    else out.push(el('p', { className: 'hint' }, 'Play shows the camera traveling that way here, as in the game (T plays the first).'));
    const enter = () => (s.enter as { type?: string; time?: number } | undefined) ?? {};
    out.push(
      field(
        'how',
        pick(['travel', 'fade', 'cut'], () => (enter().type === 'fade' || enter().type === 'cut' ? enter().type : 'travel'), (v) => {
          if (v === 'travel') delete s.enter;
          else s.enter = { ...enter(), type: v };
        }),
      ),
      el('p', { className: 'hint' }, 'The camera travels from the station it was at to this one at the speed, through that way\'s via points (x, z in meters), turning as the way turns. A fork or rejoin gets one way per scene that leads here. Fade goes through black; cut jumps.'),
    );
  }
  // Every scene this one leads to: the next in the list, a goto or a choice's targets.
  const tos = links[sceneI]?.filter((k) => level!.scenes[k]?.station) ?? [];
  if (tos.length) {
    out.push(el('h3', {}, 'Leaving'));
    for (const k of tos) out.push(el('div', { className: 'row' }, travelBtn(sceneI, k), el('span', { className: 'hint', style: 'margin:0' }, `To ${k + 1}. ${level!.scenes[k]!.id}`)));
    out.push(el('p', { className: 'hint' }, 'Play shows the camera traveling on to that scene\'s station, as in the game (Shift+T plays the first). Its via points and speed are in that scene\'s Arriving.'));
  }
  return out;
}

/** Plays (or stops) the camera's travel from scene `from` to scene `to` in the picture. */
function playTravel(from: number, to: number) {
  const on = travel?.from === from && travel.to === to;
  const route = on || !level ? null : travelRoute(level, from, to);
  travel = route && { from, to, route, t: 0 };
  if (travel && playing) togglePlay();
  renderInspector();
}
function travelBtn(from: number, to: number) {
  const on = travel?.from === from && travel.to === to;
  return btn(on ? '■ Stop' : '▶ Play', () => playTravel(from, to), 'Show the camera traveling this way, as in the game');
}

/** The level's 3D world: its kit and look, and the props placed in it. */
function worldForm(l: LevelJ): Node[] {
  const w = l.world as WorldJ | undefined;
  const out: Node[] = [el('h3', {}, 'World')];
  out.push(
    field(
      'set',
      pick(['flat pictures', ...WORLD_KITS], () => w?.kit ?? 'flat pictures', (v) => {
        if (v === 'flat pictures') return void delete l.world;
        if (w) return void (w.kit = v!);
        l.world = { kit: v };
        // Give every scene a station: one after another, 30 m apart.
        let last: StationJ | undefined;
        for (const sc of l.scenes) last = (sc.station as StationJ | undefined) ?? (sc.station = stationAhead(last, last ? 30 : 0));
      }),
    ),
  );
  if (!w) {
    out.push(el('p', { className: 'hint' }, 'Pick a set to make this a 3D world level: each scene becomes a station the camera travels to.'));
    return out;
  }
  const fields: [string, keyof WorldJ, number, number, string][] = [
    ['seed', 'seed', 1, 0, '1'],
    ['speed (m/s)', 'speed', 1, 0.5, '6'],
    ['turn rate (°/s)', 'turn_rate', 10, 10, '90'],
    ['eye height (m)', 'eye', 0.1, 0.2, '1.7'],
    ['field of view (°)', 'fov', 5, 20, '55'],
  ];
  for (const [name, k, step, min, ph] of fields) out.push(field(name, num(() => w[k] as number | undefined, (v) => put(w, k, v === undefined ? undefined : k === 'seed' ? Math.round(v) : v), { step, min, optional: true, placeholder: ph })));
  const clutter = el('input', { type: 'checkbox', checked: w.clutter !== false, title: "The set's own boulders, crates and containers, or parked cars; off when the level places all its props itself" });
  clutter.onchange = () => edit(() => put(w, 'clutter', clutter.checked ? undefined : false));
  out.push(field('clutter', clutter));
  if (w.kit === 'base') {
    const imgs = [...view().keys()].filter(isImage).sort();
    const tx = (w.textures ?? {}) as Record<string, string | undefined>;
    out.push(el('h3', {}, 'Textures'), el('p', { className: 'hint' }, "Pack images for the base's surfaces, at 32 pixels a meter (a 128-pixel wall is 4 m high); none: its own painted ones."));
    for (const k of WORLD_TEXTURES) out.push(field(k, pick(imgs, () => tx[k], (v) => {
      const t = (w.textures ??= {}) as Record<string, string>;
      if (v) t[k] = v;
      else delete t[k];
      if (!Object.keys(t).length) delete w.textures;
    }, { optional: true })));
    const fl = w.floors ?? [];
    out.push(el('h3', {}, 'Floors'), el('p', { className: 'hint' }, fl.length ? fl.map((f) => `${f.type} (${f.pts.length} corners)`).join(', ') : 'None yet.'), el('p', { className: 'hint' }, 'Draw them on the map (M) with + floor: carpet, sunken sludge pits and catwalks with rails over the plated floor.'));
    const lt = w.lights ?? [];
    out.push(el('h3', {}, 'Lights'), el('p', { className: 'hint' }, lt.length ? lt.map((l) => `${l.effect} (${l.pts.length} corners)`).join(', ') : 'Steady everywhere.'), el('p', { className: 'hint' }, "Draw areas on the map with + lights where the lights flicker (a failing light dipping dark) or glow (a slow swell). They only ever dim, never flash, so the laser camera can't mistake them for a shot."));
  }
  const props = w.props ?? [];
  out.push(el('h3', {}, 'Props'));
  if (props.length) {
    const t = el('table', { className: 'pts' }, el('tr', {}, ...['type', 'x', 'z', 'heading', 'scale', 'lift', ''].map((h) => el('th', {}, h))));
    if (mapView.selectedProp === null) scrolledProp = null;
    props.forEach((p, i) => {
      const row = el(
          'tr',
          { className: mapMode && mapView.selectedProp === i ? 'sel' : '' },
          el('td', {}, pick([...WORLD_PROPS], () => p.type, (v) => (p.type = v!))),
          el('td', {}, num(() => p.at[0], (v) => (p.at = [v ?? 0, p.at[1]]), { step: 1 })),
          el('td', {}, num(() => p.at[1], (v) => (p.at = [p.at[0], v ?? 0]), { step: 1 })),
          el('td', {}, num(() => p.heading, (v) => put(p, 'heading', v || undefined), { step: 15, optional: true, placeholder: '0' })),
          el('td', {}, num(() => p.scale, (v) => put(p, 'scale', v), { step: 0.1, min: 0.1, optional: true, placeholder: '1' })),
          // An elevator's floor arrow, up or down, and whether the camera leaves it (arrives) or goes into it.
          el('td', {}, p.type === 'elevator' ? pick(['up', 'down', 'arrive up', 'arrive down'], () => `${p.arrive ? 'arrive ' : ''}${p.going ?? 'up'}`, (v) => {
            put(p, 'going', v?.endsWith('down') ? 'down' : undefined);
            put(p, 'arrive', v?.startsWith('arrive') ? true : undefined);
          }) : ''),
          el('td', {}, btn('✕', () => edit(() => { props.splice(i, 1); if (!props.length) delete w.props; mapView.selectedProp = null; }), 'Remove prop')),
        );
      // Working in a row selects its prop on the map.
      row.addEventListener('focusin', () => {
        if (mapView.selectedProp === i) return;
        mapView.selectedProp = scrolledProp = i;
        mapView.selectedWall = mapView.selectedFloor = null;
        for (const r of t.querySelectorAll('tr.sel')) r.classList.remove('sel');
        if (mapMode) row.classList.add('sel');
      });
      // Picked on the map: its row is brought into view, once.
      if (mapMode && mapView.selectedProp === i && scrolledProp !== i) {
        scrolledProp = i;
        scrollToProp = true;
      }
      t.append(row);
    });
    out.push(t);
  }
  out.push(
    el(
      'div',
      { className: 'row' },
      btn('Add prop ahead of this station', () =>
        edit(() => {
          const st = stationAhead(scene().station as StationJ | undefined, 20);
          (w.props ??= []).push({ type: 'rock', at: st.at });
        }),
      ),
    ),
    el('p', { className: 'hint' }, 'Positions are meters: x east, z north. A station looks along its heading, 0 north. Map (M) shows the level from above, where stations, via points and props can be dragged.'),
  );
  return out;
}

function sceneForm(): Node[] {
  const l = level!, s = scene();
  const imgs = [...view().keys()].filter(isImage).sort();
  const out: Node[] = [el('h3', {}, `Scene ${sceneI + 1} of ${l.scenes.length}`)];
  out.push(
    field(
      'id',
      idTxt(
        () => s.id,
        (v) => {
          if (!v || v === s.id) return;
          if (l.scenes.some((o) => o !== s && o.id === v)) return setStatus(`Scene id "${v}" is already used in this level.`);
          // Keep links to this scene in the level pointing at it: gotos, timers, and other stations' ways from it.
          for (const sc of l.scenes) {
            for (const e of sc.events) {
              if ((e.type === 'end_scene' || e.type === 'trigger') && e.goto === s.id) e.goto = v;
              if (e.type === 'choice') for (const t of e.targets as Target[]) if (t.goto === s.id) t.goto = v;
            }
            const timer = sc.timer as { goto?: string } | undefined;
            if (timer?.goto === s.id) timer.goto = v;
            const from = (sc.station as StationJ | undefined)?.arrive_from;
            if (from?.[s.id]) {
              from[v] = from[s.id]!;
              delete from[s.id];
            }
          }
          renameArena(l, s.id, v);
          s.id = v;
        },
      ),
    ),
  );
  out.push(field('name', txt(() => s.name, (v) => put(s, 'name', v), { optional: true })));
  out.push(field('duration (s)', num(() => s.duration, (v) => put(s, 'duration', v), { min: 0.1, optional: true, placeholder: 'until clear' })));
  out.push(field('shots', num(() => s.shots as number | undefined, (v) => put(s, 'shots', v === undefined ? undefined : Math.max(1, Math.round(v))), { min: 1, step: 1, optional: true, placeholder: 'the magazine' })));
  out.push(el('p', { className: 'hint' }, 'Rounds for this scene only, with no reloading; anything with an escape time flies off once they are spent.'));
  out.push(...arenaForm(l, s));
  const enter = () => (s.enter as { type?: string; time?: number } | undefined) ?? {};
  const setEnter = (k: 'type' | 'time', v: unknown) => {
    const n = { ...enter(), [k]: v };
    if (n.type === undefined || n.type === 'cut') delete s.enter;
    else s.enter = n;
  };
  if (l.world) out.push(...stationForm(s));
  else out.push(el('h3', {}, 'Arriving'));
  if (!l.world) out.push(
    field(
      'from last scene',
      pick(['cut', 'move', 'dolly', 'fade', 'turn_left', 'turn_right'], () => enter().type ?? 'cut', (v) => setEnter('type', v)),
      enter().type && enter().type !== 'cut' ? num(() => enter().time, (v) => setEnter('time', v), { min: 0.1, optional: true, placeholder: '1.2' }) : '',
      enter().type && enter().type !== 'cut' ? el('span', { className: 'hint' }, 's') : '',
    ),
  );
  if (!l.world) out.push(el('p', { className: 'hint' }, 'Move glides the camera from where the last scene left it to this scene\'s first camera key: another vantage point on the same background. Dolly rushes forward into it, turn pans sideways, fade goes through black.'));
  const timer = () => s.timer as { time: number; goto?: string; show?: boolean } | undefined;
  out.push(el('h3', {}, 'Timer'));
  out.push(field('move on after (s)', num(() => timer()?.time, (v) => (v === undefined ? delete s.timer : (s.timer = { ...(timer() ?? {}), time: v })), { min: 1, step: 1, optional: true, placeholder: 'no timer' })));
  if (timer()) {
    out.push(field('then go to', pick(['next', 'end', ...l.scenes.map((x) => x.id)], () => timer()!.goto, (v) => put(timer()!, 'goto', v), { optional: true })));
    const show = el('input', { type: 'checkbox', checked: timer()!.show !== false });
    show.onchange = () => edit(() => put(timer()!, 'show', show.checked ? undefined : false));
    out.push(field('show countdown', show));
    out.push(el('p', { className: 'hint' }, 'Runs even during holds, so the scene moves on before it is cleared. Without a goto it ends the usual way.'));
  }
  out.push(el('h3', {}, l.world ? 'Painted layers' : 'Background layers'), el('p', { className: 'hint' }, l.world ? 'Optional pictures drawn over the 3D set, far to near.' : 'Far to near. Depth 1 is the far wall; a near layer hides actors deeper than it.'));
  s.background.forEach((b, i) => {
    out.push(
      el(
        'div',
        { className: 'row' },
        pick(imgs, () => b.image, (v) => (b.image = v!)),
        el('span', { className: 'hint' }, 'depth'),
        depthIn(() => b.depth, (v) => put(b, 'depth', v), '1', 0.05),
        el('span', { className: 'hint' }, 'scroll'),
        num(() => b.scroll, (v) => put(b, 'scroll', v), { step: 0.05, min: 0, max: 1, optional: true }),
        s.background.length > (l.world ? 0 : 1) ? btn('✕', () => edit(() => s.background.splice(i, 1)), 'Remove layer') : '',
      ),
    );
  });
  out.push(el('div', { className: 'row' }, btn('Add layer', () => edit(() => s.background.push({ image: imgs[0] ?? 'assets/images/layer.png', depth: 0.5 })))));
  out.push(el('h3', {}, 'Camera'), el('p', { className: 'hint' }, `${s.camera.length} key${s.camera.length > 1 ? 's' : ''}. Double-click the camera lane to add one; click a key to edit it.`));
  out.push(el('div', { className: 'row' }, btn('Add key at playhead', () => {
    const v = cameraAt(s, playhead);
    const key: CamKey = { t: r3(playhead), x: r3(v.x), y: r3(v.y) };
    if (v.zoom !== 1) key.zoom = r3(v.zoom);
    edit(() => s.camera.push(key));
    select({ kind: 'cam', key });
  })));
  out.push(el('h3', {}, 'Level'));
  out.push(field('id', el('span', {}, l.id), btn('Rename…', renameOpenLevel, 'A new id for this level, in its file name and its campaigns'), btn('Delete…', deleteOpenLevel, 'Delete this level from the pack and its campaigns')));
  out.push(field('name', txt(() => l.name, (v) => (l.name = v ?? ''))));
  // Where players reach it.
  const inCamps = campaigns(files).filter((x) => x.c?.nodes.some((n) => n.level === l.id)).map((x) => x.c!.name);
  out.push(field('campaigns', el('span', { className: inCamps.length ? '' : 'warnline' }, inCamps.length ? inCamps.join(', ') : 'none: players cannot reach it'), btn('Campaigns…', () => openCampaigns(packCtx, l.id))));
  // What the level picker shows.
  const about = () => (l.about ?? {}) as Record<string, string | undefined>;
  const setAbout = (k: string, v: string | undefined) => {
    const a = { ...about() };
    put(a, k, v?.trim() ? v : undefined);
    put(l, 'about', Object.keys(a).length ? a : undefined);
  };
  out.push(field('made by', txt(() => about().author, (v) => setAbout('author', v), { optional: true, placeholder: readJson(files, 'manifest.json')?.author ?? '' })));
  out.push(field('about', txt(() => about().description, (v) => setAbout('description', v), { optional: true, maxLength: 500, placeholder: 'a line or two for the level picker' })));
  out.push(field('credits', txt(() => about().credits, (v) => setAbout('credits', v), { optional: true, maxLength: 1000, placeholder: 'thanks and sources (licenses are kept per file)' })));
  // The ways to play it: the pack's unless the level picks.
  const packModes: string[] = readJson(files, 'manifest.json')?.modes ?? ['one'];
  const lm = (l.modes as string[] | undefined) ?? packModes;
  const modeBox = el('div', { style: 'display:block' });
  for (const [m, label] of PLAY_MODES) {
    const b = el('input', { type: 'checkbox', checked: lm.includes(m) });
    b.onchange = () => {
      const now = PLAY_MODES.map(([x]) => x).filter((x) => (x === m ? b.checked : lm.includes(x))) as PlayMode[];
      if (!now.length) return (b.checked = true);
      edit(() => put(l, 'modes', JSON.stringify(now) === JSON.stringify(PLAY_MODES.map(([x]) => x).filter((x) => packModes.includes(x))) ? undefined : now));
    };
    modeBox.append(el('label', { style: 'display:block' }, b, ` ${label}`));
  }
  out.push(field('ways to play', modeBox), el('p', { className: 'hint' }, l.modes ? 'This level’s own choice.' : 'As the pack (Pack…).'));
  if (lm.includes('split')) {
    const mir = el('input', { type: 'checkbox', checked: !!l.mirror_spawns });
    mir.onchange = () => edit(() => put(l, 'mirror_spawns', mir.checked || undefined));
    out.push(field('split screen', el('label', {}, mir, ' mirror each spawn into the other half')));
  }
  out.push(field('music', pick(ids().music, () => l.music as string | undefined, (v) => put(l, 'music', v), { optional: true }), btn('+ song', () => $('songInput').click(), 'Add a MIDI song (.mid) to the pack, and play it in this level')));
  out.push(...songForm(l.music as string | undefined));
  out.push(field('par time (s)', num(() => l.par_time as number | undefined, (v) => put(l, 'par_time', v), { min: 1, step: 1, optional: true, placeholder: 'estimated' })));
  out.push(field('quota', num(() => l.quota as number | undefined, (v) => put(l, 'quota', v === undefined ? undefined : Math.round(v)), { min: 0, step: 1, optional: true, placeholder: 'none' })));
  out.push(el('p', { className: 'hint' }, 'Targets to kill to pass the level; a tally of hits and escapes shows along the bottom.'));
  out.push(field('par score', num(() => l.par_score as number | undefined, (v) => put(l, 'par_score', v === undefined ? undefined : Math.round(v)), { min: 0, step: 100, optional: true })));
  // The level's own magazine and reload time, over the pack's rules.json.
  const pl = () => ((l.rules as { player?: Record<string, unknown> } | undefined)?.player ?? {}) as Record<string, unknown>;
  const setPl = (k: string, v: unknown) => {
    const p = { ...pl() };
    put(p, k, v);
    const r = { ...((l.rules ?? {}) as Record<string, unknown>) };
    put(r, 'player', Object.keys(p).length ? p : undefined);
    put(l, 'rules', Object.keys(r).length ? r : undefined);
  };
  const packPl = pack?.rules?.player;
  out.push(field('magazine (rounds)', num(() => pl().magazine as number | undefined, (v) => setPl('magazine', v === undefined ? undefined : Math.round(v)), { min: 1, max: 30, step: 1, optional: true, placeholder: String(packPl?.magazine ?? DEFAULT_RULES.player.magazine) })));
  out.push(field('reload time (s)', num(() => pl().reload_time as number | undefined, (v) => setPl('reload_time', v), { min: 0.1, max: 5, step: 0.1, optional: true, placeholder: String(packPl?.reload_time ?? DEFAULT_RULES.player.reload_time) })));
  out.push(el('p', { className: 'hint' }, 'Empty uses the pack\'s rules.'));
  out.push(...worldForm(l));
  out.push(...survivalForm(l));
  // What the player starts with.
  const I = ids();
  if (I.weapons.length || I.grenades) {
    const lo = () => (l.loadout ?? {}) as Record<string, unknown>;
    const setLo = (k: string, v: unknown) => {
      const o = { ...lo() };
      put(o, k, v);
      put(l, 'loadout', Object.keys(o).length ? o : undefined);
    };
    out.push(el('h3', {}, 'Starts with'));
    if (I.weapons.length) out.push(field('weapon', pick(I.weapons, () => lo().weapon as string | undefined, (v) => { setLo('weapon', v); if (!v) { setLo('weapon_rounds', undefined); setLo('weapon_time', undefined); } }, { optional: true })));
    if (lo().weapon) {
      const w = pack?.weapons?.weapons.find((x) => x.id === lo().weapon);
      out.push(field('weapon lasts (rounds)', num(() => lo().weapon_rounds as number | undefined, (v) => setLo('weapon_rounds', v === undefined ? undefined : Math.round(v)), { min: 0, step: 1, optional: true, placeholder: w?.duration_rounds !== undefined ? String(w.duration_rounds) : 'no limit' })));
      out.push(field('weapon lasts (s)', num(() => lo().weapon_time as number | undefined, (v) => setLo('weapon_time', v), { min: 0, step: 1, optional: true, placeholder: w?.duration_seconds !== undefined ? String(w.duration_seconds) : 'no limit' })));
    }
    if (I.grenades) out.push(field('grenades', num(() => lo().grenades as number | undefined, (v) => setLo('grenades', v === undefined ? undefined : Math.round(v)), { min: 0, step: 1, optional: true, placeholder: '0' })));
  }
  return out;
}

// ---------- Survival ----------

/** This scene as a survival arena: on or off, and its points (placed in the picture). */
function arenaForm(l: LevelJ, s: SceneJ): Node[] {
  if (!survivalOf(l)) return [];
  const a = arenaOf(l, s.id);
  const on = el('input', { type: 'checkbox', checked: !!a });
  on.onchange = () => {
    edit(() => setArena(l, s.id, on.checked));
    select(null);
  };
  const out: Node[] = [el('h3', {}, 'Survival arena'), field('an arena', on)];
  if (!a) {
    out.push(el('p', { className: 'hint' }, 'Tick to fight survival waves here. This is a survival level, so its scenes are places to fight, and their events are not used.'));
    return out;
  }
  const ground = a.points.filter((p) => !p.air).length, air = a.points.length - ground;
  const placing = (id: string) => place?.type === 'spoint' && place.id === id;
  const toggle = (id: string) => () => {
    setPlace(placing(id) ? null : { type: 'spoint', id });
    refresh();
  };
  out.push(
    el('p', { className: 'hint' }, `${ground} point${ground === 1 ? '' : 's'} on the ground, ${air} in the air. Enemies, crew and barrels come on at them; flyers use the air points when there are any. Drag a point to move it, its round handle to move where its walk-in starts; the wheel sets its depth.`),
    el(
      'div',
      { className: 'row' },
      btn(placing('ground') ? 'Placing… (Esc)' : 'Add ground point', toggle('ground'), 'Then click the picture; Shift+click to place several'),
      btn(placing('air') ? 'Placing… (Esc)' : 'Add air point', toggle('air'), 'For flyers; then click the picture'),
    ),
  );
  if (a.points.length < 2) out.push(el('p', { className: 'warnline' }, 'An arena needs at least two points.'));
  else if (!a.points.some((p) => !p.air)) out.push(el('p', { className: 'warnline' }, 'An arena needs a point on the ground.'));
  return out;
}

function spointForm(i: number): Node[] {
  const p = arenaPoints()[i];
  if (!p) return [];
  const out: Node[] = [el('h3', { style: `color:${p.air ? '#ffd166' : '#6fe6ff'}` }, `Survival point ${i + 1}`)];
  const air = el('input', { type: 'checkbox', checked: !!p.air });
  air.onchange = () => edit(() => put(p, 'air', air.checked || undefined));
  out.push(field('in the air', air), el('p', { className: 'hint' }, 'Air points are for flyers; the rest come on at the ground points.'));
  const xy = { step: 0.01, min: -0.5, max: 1.5 };
  if (p.path && p.path.length > 1) {
    const k0 = p.path[0]!, k1 = p.path[p.path.length - 1]!;
    out.push(
      field('stands at x, y', num(() => k1.x, (v) => (k1.x = v!), xy), num(() => k1.y, (v) => (k1.y = v!), xy)),
      field('depth', depthIn(() => p.depth, (v) => pushDepth(p, (v ?? 0.5) - (p.depth ?? 0.5)), '0.5')),
      field('walks in from x, y', num(() => k0.x, (v) => ((k0.x = v!), (p.at = [k0.x, k0.y])), xy), num(() => k0.y, (v) => ((k0.y = v!), (p.at = [k0.x, k0.y])), xy)),
      field('walk takes (s)', num(() => k1.t, (v) => (k1.t = Math.max(0.1, v!)), { step: 0.1, min: 0.1 })),
      el('p', { className: 'hint' }, 'It appears where the walk-in starts (just off the side of the picture, or behind cover) and walks to where it stands.'),
      el('div', { className: 'row' }, btn('No walk-in', () => edit(() => dropWalkIn(p)), 'It appears where it stands')),
    );
  } else {
    out.push(
      field('at x, y', ...vec(p as { at: [number, number] })),
      field('depth', depthIn(() => p.depth, (v) => put(p, 'depth', v), '0.5')),
      el('div', { className: 'row' }, btn('Add walk-in', () => edit(() => addWalkIn(p)), 'It comes on from the nearer side of the picture and walks here')),
    );
  }
  out.push(el('div', { className: 'row', style: 'margin-top:10px' }, btn('Duplicate', duplicateSelection, 'Ctrl+D'), btn('Delete', deleteSelection, 'Del'), btn('Done', () => select(null), 'Esc')));
  const a = survivalOf(level!)?.arenas.findIndex((x) => x.scene === scene().id) ?? -1;
  for (const m of messages.filter((m) => m.file === levelFile && m.path.startsWith(`/survival/arenas/${a}/points/${i}`))) out.push(el('p', { className: m.severity === 'error' ? 'warnline' : 'hint' }, `${m.severity}: ${m.text}`));
  return out;
}

/** A list of ids, each with a ✕, and a picker to add another. */
function idList(options: string[], get: () => string[] | undefined, set: (v: string[] | undefined) => void, none: string) {
  const cur = get() ?? [];
  const box = el('span', { className: 'idlist' });
  cur.forEach((id, i) =>
    box.append(
      el(
        'span',
        { className: 'item' },
        options.includes(id) ? id : `${id} (missing)`,
        btn('✕', () => edit(() => {
          const n = cur.filter((_, j) => j !== i);
          set(n.length ? n : undefined);
        }), `Take ${id} out`),
      ),
    ),
  );
  const left = options.filter((o) => !cur.includes(o));
  if (left.length) {
    const s = el('select');
    s.append(el('option', { value: '' }, cur.length ? '+ add' : none));
    for (const o of left) s.append(el('option', { value: o }, o));
    s.onchange = () => void (s.value && edit(() => set([...cur, s.value])));
    box.append(s);
  } else if (!cur.length) box.append(el('span', { className: 'hint' }, none));
  return box;
}

/** The level's survival settings: who comes, how strong the waves get, bosses and supplies. */
function survivalForm(l: LevelJ): Node[] {
  const sv = survivalOf(l);
  const out: Node[] = [el('h3', {}, 'Survival')];
  const on = el('input', { type: 'checkbox', checked: !!sv });
  const actors = [...(pack?.actors.values() ?? [])];
  const of = (...kinds: string[]) => actors.filter((a) => kinds.includes(a.kind)).map((a) => a.id);
  on.onchange = () => {
    if (on.checked) return edit(() => startSurvival(l, scene().id, of('enemy')[0]));
    if (!confirm('Make this an ordinary level again? Its survival settings and arena points go (Undo brings them back).')) return void (on.checked = true);
    edit(() => delete l.survival);
  };
  out.push(field('survival level', on));
  if (!sv) {
    out.push(el('p', { className: 'hint' }, 'Waves made up as you play, stronger each time, until the player is down. The scenes become arenas: places to fight, each with points where enemies come on. Their events are not used.'));
    return out;
  }
  const n = (k: keyof SurvJ, o: { min?: number; step?: number; int?: boolean; placeholder: string }) =>
    num(() => sv[k] as number | undefined, (v) => put(sv, k as string, v === undefined ? undefined : o.int ? Math.round(v) : v), { min: o.min, step: o.step ?? 1, optional: true, placeholder: o.placeholder });
  out.push(
    el('p', { className: 'hint' }, `${sv.arenas.length} arena${sv.arenas.length === 1 ? '' : 's'}: ${sv.arenas.map((a) => a.scene).join(', ') || 'none'}. Tick "an arena" on a scene to add it.`),
    field('waves per arena', n('arena_waves', { min: 1, int: true, placeholder: '3' })),
    field('first wave strength', n('strength', { min: 0.5, step: 0.5, placeholder: '4' })),
    field('added each wave', n('growth', { min: 0.1, step: 0.1, placeholder: '1.5' })),
    el('p', { className: 'hint' }, 'Strength is counted in enemy costs: a wave of strength 4 is four enemies of cost 1, or two of cost 2.'),
    field('last wave', n('waves', { min: 1, int: true, placeholder: '99' })),
  );
  const enemies = of('enemy', 'target');
  const t = el('table', { className: 'pts' }, el('tr', {}, ...['enemy', 'often', 'cost', 'from wave', ''].map((h) => el('th', {}, h))));
  sv.enemies.forEach((e: EnemyJ, i) => {
    t.append(
      el(
        'tr',
        {},
        el('td', {}, pick(enemies, () => e.actor, (v) => (e.actor = v!))),
        el('td', {}, num(() => e.weight, (v) => put(e, 'weight', v), { min: 0.1, step: 0.5, optional: true, placeholder: '1' })),
        el('td', {}, num(() => e.cost, (v) => put(e, 'cost', v), { min: 0.1, step: 0.1, optional: true, placeholder: '1' })),
        el('td', {}, num(() => e.from_wave, (v) => put(e, 'from_wave', v === undefined ? undefined : Math.max(1, Math.round(v))), { min: 1, step: 1, optional: true, placeholder: '1' })),
        el('td', {}, sv.enemies.length > 1 ? btn('✕', () => edit(() => sv.enemies.splice(i, 1)), 'Take it out') : ''),
      ),
    );
  });
  out.push(el('h4', {}, 'Enemies'), t);
  const unused = enemies.filter((a) => !sv.enemies.some((e) => e.actor === a));
  if (unused.length) out.push(el('div', { className: 'row' }, btn('Add enemy', () => edit(() => sv.enemies.push({ actor: unused[0]!, weight: 1, cost: 1, from_wave: 2 })))));
  out.push(el('p', { className: 'hint' }, 'Often: how often it is picked against the others. Cost: its share of a wave, so a tough one brings fewer with it. Flyers (movement fly) make the air raids.'));
  out.push(
    field('bosses', idList(of('boss', 'enemy'), () => sv.bosses, (v) => put(sv, 'bosses', v), 'none')),
    field('boss every', n('boss_every', { min: 2, int: true, placeholder: '5' }), el('span', { className: 'hint' }, 'waves')),
    field("don't shoot", idList(of('friendly'), () => sv.friendlies, (v) => put(sv, 'friendlies', v), 'none (no crowd waves)')),
    field('barrels', idList(of('object'), () => sv.objects, (v) => put(sv, 'objects', v), 'none (no powder kegs)')),
    field('supply', pick(ids().pickups, () => sv.supply, (v) => put(sv, 'supply', v), { optional: true })),
    field('supply every', n('supply_every', { min: 1, int: true, placeholder: '3' }), el('span', { className: 'hint' }, 'waves')),
    el('p', { className: 'hint' }, 'Play to try it: every run is different.'),
  );
  return out;
}

function camForm(k: CamKey): Node[] {
  return [
    el('h3', {}, 'Camera key'),
    field('time (s)', num(() => k.t, (v) => (k.t = v!), { min: 0 })),
    field('x', num(() => k.x, (v) => (k.x = v!), { step: 0.01 })),
    field('y', num(() => k.y, (v) => (k.y = v!), { step: 0.01 })),
    field('zoom', num(() => k.zoom, (v) => put(k, 'zoom', v), { step: 0.05, min: 0.1, optional: true, placeholder: '1' })),
    field('easing', pick(EASE, () => k.easing ?? 'linear', (v) => put(k, 'easing', v === 'linear' ? undefined : v))),
    el('p', { className: 'hint' }, 'x and y are where the picture center looks, 0.5 straight ahead. Easing shapes the move into this key.'),
    el('div', { className: 'row' }, btn('Go to', () => ((playhead = k.t), refresh())), scene().camera.length > 1 ? btn('Delete', deleteSelection) : ''),
  ];
}

// ---------- The pack's HUD (manifest hud and status_bar) ----------

/** The inspector shows the pack's HUD settings instead of the scene. */
let hudMode = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the manifest as JSON, edited in place
let manifestJ: any = null;
/** Undo for the manifest, apart from each level's. */
const manifestHist = { undo: [] as string[], redo: [] as string[] };

// ---------- Songs ----------
// A pack's songs are MIDI files under assets/music, listed in assets/audio.json music. Their settings are
// pack files of their own, saved with the pack but outside a level's undo.

type SongJ = { file: string; volume?: number; start?: number; title?: string; author?: string };
const AUDIO = 'assets/audio.json';
let songCtx: AudioContext | null = null;
let songPlayer: MusicPlayer | null = null;
/** The song being previewed, or null. */
let previewing: string | null = null;

/** A song of the pack's own, or else of the core library. */
const songOf = (id: string): SongJ | undefined => readAudio().music?.[id] ?? (pack?.audio?.music?.[id] as SongJ | undefined);
function readAudio(): { music?: Record<string, SongJ> } & Record<string, unknown> {
  return readJson(files, AUDIO) ?? {};
}
function writeJson(path: string, j: unknown) {
  writeFile0(path, enc.encode(JSON.stringify(j, null, 2) + '\n'));
}
/** Changes a song's settings in assets/audio.json, then checks the pack again. */
function editSong(id: string, fn: (s: SongJ) => void) {
  const a = readAudio();
  // A core song changed here becomes the pack's own copy, which wins over core's.
  const s = a.music?.[id] ?? (songOf(id) && ((a.music ??= {})[id] = structuredClone(songOf(id)!)));
  if (!s) return;
  fn(s);
  writeJson(AUDIO, a);
  if (previewing === id) previewSong(id, true);
  validateSoon();
}
/** Plays a song from its start point in the editor, or stops it. */
function previewSong(id: string | null, restart = false) {
  songPlayer?.stop();
  if (!id || (previewing === id && !restart)) {
    previewing = null;
    return refresh();
  }
  const s = songOf(id), bytes = s && view().get(s.file);
  if (!bytes) return;
  try {
    songCtx ??= new AudioContext();
    void songCtx.resume();
    songPlayer ??= new MusicPlayer(songCtx, songCtx.destination);
    songPlayer.play(readMidi(bytes), s.volume ?? 1, s.start ?? 0);
    previewing = id;
  } catch (e) {
    setStatus(`Could not play ${s.file}: ${e instanceof Error ? e.message : e}`);
  }
  refresh();
}
/** The level's song: play it here, and its volume, start point, title and composer. */
function songForm(id: string | undefined): Node[] {
  const s = id ? songOf(id) : undefined;
  if (!id || !s) return [];
  const play = btn(previewing === id ? '■ Stop' : '▶ Play', () => previewSong(id), 'Hear the song as the level plays it, from its start point');
  if (previewing === id) play.classList.add('on');
  return [
    field('', play, el('span', { className: 'hint' }, s.file)),
    field('song volume', num(() => s.volume, (v) => editSong(id, (x) => put(x, 'volume', v)), { min: 0, max: 1, step: 0.05, optional: true, placeholder: '1' })),
    field('song start (s)', num(() => s.start, (v) => editSong(id, (x) => put(x, 'start', v || undefined)), { min: 0, step: 1, optional: true, placeholder: '0' })),
    el('p', { className: 'hint' }, 'Where the song starts, and starts again when it loops: skips a quiet intro.'),
    field('song title', txt(() => s.title, (v) => editSong(id, (x) => put(x, 'title', v)), { optional: true })),
    field('composer', txt(() => s.author, (v) => editSong(id, (x) => put(x, 'author', v)), { optional: true })),
  ];
}
/** Adds a MIDI file to the pack as a song: the file, its audio.json entry and its credit, and plays it in this level. */
async function addSong(f: File) {
  if (!level) return;
  const bytes = new Uint8Array(await f.arrayBuffer());
  let len: number;
  try {
    len = readMidi(bytes).duration;
  } catch (e) {
    return alert(`${f.name} is not a MIDI file this game can play: ${e instanceof Error ? e.message : e}`);
  }
  const a = readAudio(), music = (a.music ??= {});
  const base = toId(f.name.replace(/\.midi?$/i, '')) || 'song';
  const typed = prompt('Id for the song (lowercase letters, digits, hyphens and underscores):', freeId(Object.keys(music), base));
  if (typed === null) return;
  const id = toId(typed.trim());
  if (!ID_RE.test(id)) return alert('The id needs at least one character.');
  if (music[id]) return alert(`The pack already has a song ${id}.`);
  const author = prompt("Who made the song? (the pack's credits list it)", '');
  if (author === null || !author.trim()) return;
  const license = prompt('Its license: an SPDX identifier such as CC0-1.0, CC-BY-4.0 or BSD-3-Clause.', 'CC0-1.0');
  if (license === null || !license.trim()) return;
  const title = base.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const file = `assets/music/${id}.mid`;
  for (const p of addAsset(files, file, bytes, { author: author.trim(), license: license.trim(), origin: 'human', attribution: `Music "${title}" by ${author.trim()}` })) dirty.add(p);
  music[id] = { file, volume: 1, title, author: author.trim() };
  writeJson(AUDIO, a);
  readManifest();
  pack = checkPack().pack ?? pack;
  edit(() => put(level!, 'music', id));
  setStatus(`Added ${file} (${Math.round(len)} s). Set its volume and start point under Level.`);
}
$<HTMLInputElement>('songInput').onchange = (e) => {
  const i = e.target as HTMLInputElement;
  const f = i.files?.[0];
  i.value = '';
  if (f) addSong(f).catch((x) => setStatus(`Could not add the song: ${x}`));
};

// ---------- Your own files (pictures, sounds, 3D models) ----------

const LICENSES = ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'BSD-3-Clause', 'MIT', 'GPL-3.0-or-later'];

/** Shares of strong red and green in a picture, or null if it does not decode. */
async function pictureTint(bytes: Uint8Array): Promise<{ red: number; green: number } | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    // A picture is measured at most 512 pixels across: enough to see a share of its colors.
    const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    const g = c.getContext('2d')!;
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return tintShare(g.getImageData(0, 0, c.width, c.height).data);
  } catch {
    return null;
  }
}

/** The Add file dialog: each file's place in the pack (and a sound's id), and one credit for them all. */
async function openAddFiles(list: File[]) {
  if (!files.has('manifest.json')) return setStatus('Open a pack first.');
  readManifest();
  const sfx = new Set(Object.keys(pack?.audio?.sfx ?? {}));
  const rows: { f: File; bytes: Uint8Array; path: HTMLInputElement; id?: HTMLInputElement }[] = [];
  const body: Node[] = [];
  const skipped: string[] = [];
  for (const f of list) {
    const path = assetPath(f.name);
    if (!path) {
      skipped.push(f.name);
      continue;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const kind = assetKind(f.name)!;
    const pathIn = el('input', { type: 'text', value: path, style: 'width:100%' });
    const row: (typeof rows)[number] = { f, bytes, path: pathIn };
    const notes = el('div', { className: 'hint' });
    const note = () => {
      const p = pathIn.value.trim();
      notes.textContent = !validAssetPath(p) ? 'Needs a path under assets/ in lowercase letters, digits, hyphens and underscores, ending in its file type.' : files.has(p) ? 'Replaces the pack’s own file of that name.' : core.has(p) ? 'Replaces the core library’s file of that name, for this pack only.' : '';
    };
    pathIn.oninput = note;
    note();
    const parts: Node[] = [el('b', {}, f.name), el('span', { className: 'hint' }, `  ${kind}, ${Math.ceil(bytes.length / 1024)} KB`), field('goes to', pathIn), notes];
    if (kind === 'sound') {
      let id = baseId(f.name);
      for (let k = 2; sfx.has(id) && !(pack?.audio?.sfx?.[id]?.file === path); k++) id = `${baseId(f.name)}-${k}`;
      sfx.add(id);
      row.id = el('input', { type: 'text', value: id, maxLength: 48 });
      row.id.oninput = () => (row.id!.value = toId(row.id!.value));
      parts.push(field('sound id', row.id), el('div', { className: 'hint' }, 'Actors, weapons and sound events name it by this id.'));
    }
    if (kind === 'image') {
      const t = await pictureTint(bytes);
      if (!t) parts.push(el('div', { className: 'warnline' }, 'This picture does not open: it may be damaged, or a type the browser cannot read.'));
      else if (t.red > 0.005 || t.green > 0.005) parts.push(el('div', { className: 'warnline' }, `${Math.round(100 * Math.max(t.red, t.green))}% of it is strong ${t.red >= t.green ? 'red' : 'green'}. The laser detector reads red and green as shots, so tone those colors down before using it in play.`));
    }
    if (kind === 'model') parts.push(el('div', { className: 'hint' }, 'A 3D model draws an actor or pickup in world levels in place of its sprite. Name it as an actor’s model: see docs/enemy-models.md.'));
    rows.push(row);
    body.push(el('div', { className: 'afile' }, ...parts));
  }
  if (!rows.length) return setStatus(`Not a type the pack takes: ${skipped.join(', ')}. Add PNG, WebP or JPEG pictures, OGG, MP3 or WAV sounds, or GLB models.`);
  const author = el('input', { type: 'text', value: settings()?.getItem('dfl-editor-author') ?? '', placeholder: 'your name, or who made it' });
  const license = el('input', { type: 'text', value: 'CC0-1.0' });
  license.setAttribute('list', 'licenses');
  const origin = el('select');
  for (const [v, t] of [['human', 'a person'], ['ai', 'AI'], ['unknown', 'not known']]) origin.append(el('option', { value: v }, t!));
  const source = el('input', { type: 'text', placeholder: 'a link or a name (optional)' });
  const msg = el('p', { className: 'warn' });
  const dlg = el(
    'div',
    { className: 'dlg' },
    el(
      'div',
      { className: 'card' },
      el('h1', {}, rows.length === 1 ? 'Add a file' : `Add ${rows.length} files`),
      el('p', {}, 'Use only art and sound you made or have the right to share. The credit goes in the manifest, which the game shows with the pack.'),
      skipped.length ? el('p', { className: 'warn' }, `Left out (not a type the pack takes): ${skipped.join(', ')}`) : '',
      ...body,
      el('h3', {}, 'Credit'),
      field('author', author),
      field('license', license, el('datalist', { id: 'licenses' }, ...LICENSES.map((l) => el('option', { value: l })))),
      field('made by', origin),
      field('from', source),
      msg,
      el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { className: 'primary', textContent: 'Add', onclick: () => done() }), el('button', { textContent: 'Cancel', onclick: () => dlg.remove() })),
    ),
  );
  const done = () => {
    const paths = rows.map((r) => r.path.value.trim());
    const bad = paths.find((p) => !validAssetPath(p));
    if (bad !== undefined) return (msg.textContent = `${bad || '(empty)'}: needs a path under assets/ ending in its file type, in lowercase letters, digits, hyphens and underscores.`);
    if (new Set(paths).size < paths.length) return (msg.textContent = 'Two files would go to the same place.');
    if (paths.some((p, i) => assetKind(p) !== assetKind(rows[i]!.f.name))) return (msg.textContent = 'Keep each file’s own type at the end of its path.');
    const ids = rows.filter((r) => r.id).map((r) => r.id!.value);
    if (ids.some((x) => !ID_RE.test(x))) return (msg.textContent = 'Each sound needs an id.');
    if (new Set(ids).size < ids.length) return (msg.textContent = 'Two sounds have the same id.');
    if (!author.value.trim()) return (msg.textContent = 'Say who made it.');
    if (!license.value.trim()) return (msg.textContent = 'Give its license.');
    try {
      settings()?.setItem('dfl-editor-author', author.value.trim());
    } catch {
      // Only forgotten.
    }
    const credit = { author: author.value.trim(), license: license.value.trim(), origin: origin.value as 'human' | 'ai' | 'unknown', source: source.value.trim() || undefined };
    rows.forEach((r, i) => {
      for (const p of addAsset(files, paths[i]!, r.bytes, credit, r.id?.value)) dirty.add(p);
    });
    dlg.remove();
    void reloadPack().then(() => setStatus(`Added ${paths.join(', ')}.${dir ? ' Save to write them to the folder.' : ''}`));
  };
  document.body.append(dlg);
  (author.value ? (rows[0]!.id ?? rows[0]!.path) : author).focus();
}
$('addFile').onclick = () => {
  if (!files.has('manifest.json')) return setStatus('Open a pack first.');
  const i = $<HTMLInputElement>('assetInput');
  i.accept = ASSET_ACCEPT;
  i.click();
};
$<HTMLInputElement>('assetInput').onchange = (e) => {
  const i = e.target as HTMLInputElement;
  const list = [...(i.files ?? [])];
  i.value = '';
  if (list.length) openAddFiles(list).catch((x) => setStatus(`Could not add the files: ${x}`));
};

// ---------- New actor ----------

/** A file's credit, from the pack's manifest or else the core library's. */
function creditOf(file: string): Credit | undefined {
  for (const src of [files, core]) {
    const e = (readJson(src, 'manifest.json')?.assets as (Credit & { file: string })[] | undefined)?.find((x) => x.file === file);
    if (e) return { author: e.author, license: e.license, origin: e.origin ?? 'unknown', source: e.source };
  }
  return undefined;
}
/** An actor as it is, with its sheet, for the actor dialog. */
function existingActor(id: string): Existing | null {
  const v = view();
  const read = (p: string): Record<string, unknown> | null => readJson(v, p);
  const actorPath = [`actors/${id}.json`, ...[...v.keys()].filter((f) => /^actors\/[^/]+\.json$/.test(f))].find((f) => v.has(f) && read(f)?.id === id);
  const actor = actorPath && read(actorPath);
  if (!actorPath || !actor) return null;
  const sheetId = (actor.sprite as { sheet?: string } | undefined)?.sheet;
  const sheetPath = [...v.keys()].find((f) => /^assets\/sheets\/[^/]+\.json$/.test(f) && read(f)?.id === sheetId);
  const sharedWith = pack ? [...pack.actors.values()].filter((a) => a.id !== id && a.sprite.sheet === sheetId).map((a) => a.id) : [];
  return { actorPath, actor, sheetPath, sheet: (sheetPath && read(sheetPath)) || undefined, own: files.has(actorPath), sharedWith };
}
const actorCtx: ActorCtx = {
  view,
  images: () => images,
  credit: creditOf,
  defaultAuthor: () => settings()?.getItem('dfl-editor-author') ?? '',
  taken: (id) => !!pack?.actors.has(id) || view().has(`actors/${id}.json`),
  actors: () => (pack ? [...pack.actors.values()].filter((a) => a.kind !== 'projectile').map((a) => a.id).sort() : []),
  pickups: () => (pack?.pickups?.pickups.map((p) => p.id) ?? []).sort(),
  open: (t) => openForm(t),
  refs: () => ({ sfx: ids().sfx.sort(), particles: ids().particles.sort(), pickups: ids().pickups.sort(), projectiles: pack ? [...pack.actors.values()].filter((a) => a.kind === 'projectile').map((a) => a.id).sort() : [] }),
  save: (json, png, actorId, editing) => {
    if (png) for (const p of addAsset(files, png.path, png.bytes, png.credit)) dirty.add(p);
    // Only what changed is written: editing a core actor's zones copies the actor, not its sheet as well.
    const was = view();
    const changed = json.filter(([path, j]) => JSON.stringify(readJson(was, path)) !== JSON.stringify(j));
    for (const [path, j] of changed) writeJson(path, j);
    afterFormSave(json.map(([p]) => p), changed.length > 0 || !!png, actorId, editing, 'spawn');
  },
};
/** After the actor or pickup dialog saved: pictures and the pack check again, the palette, and a word on it. */
function afterFormSave(paths: string[], wrote: boolean, id: string, editing: boolean, type: 'spawn' | 'pickup') {
  void reloadPack().then((r) => {
    const there = type === 'spawn' ? r.pack?.actors.has(id) : r.pack?.pickups?.pickups.some((p) => p.id === id);
    if (!editing && there) setPlace({ type, id });
    refresh();
    const bad = r.messages.filter((m) => m.severity === 'error' && paths.includes(m.file));
    const what = editing ? (wrote ? `Saved ${id}` : `${id} is unchanged`) : `Added ${id}`;
    setStatus(bad.length ? `${what}, but the pack check finds problems in it: see the list.` : `${what}${editing ? '.' : ': click in the picture to place it.'}${dir && wrote ? ' Save to write it to the folder.' : ''}`);
  });
}
/**
 * After files were added or changed outside a level's own edits (Add file, the actor and pickup dialog, a
 * song): the manifest, the pictures and the pack check read again, and the palette and problems redrawn.
 */
async function reloadPack(): Promise<ReturnType<typeof checkPack>> {
  readManifest();
  images = (await decodeImages(view())).images;
  const r = checkPack();
  pack = r.pack ?? pack;
  messages = r.messages;
  buildPalette();
  renderProblems();
  refresh();
  return r;
}
/** A pickup as it is: its entry in the pack's own pickups.json, or else core's. */
function existingPickup(id: string): { entry: Record<string, unknown>; own: boolean } | null {
  for (const [src, own] of [[files, true], [core, false]] as const) {
    const e = (readJson(src, 'pickups.json')?.pickups as { id: string }[] | undefined)?.find((p) => p.id === id);
    if (e) return { entry: e as Record<string, unknown>, own };
  }
  return null;
}
const pickupCtx: PickupCtx = {
  view,
  images: () => images,
  credit: creditOf,
  defaultAuthor: () => settings()?.getItem('dfl-editor-author') ?? '',
  sheets: () => (pack ? [...pack.sheets.values()].map((s) => ({ id: s.id, anims: Object.keys(s.animations) })).sort((a, b) => a.id.localeCompare(b.id)) : []),
  drawFrame,
  frameSize: (sheet, anim) => {
    const s = pack?.sheets.get(sheet);
    if (!s || !(anim in s.animations)) return null;
    const f = frameOf(s, anim, 0);
    return { w: f.w, h: f.h };
  },
  weapons: () => ids().weapons,
  sfx: () => ids().sfx.sort(),
  particles: () => ids().particles.sort(),
  taken: (id) => !!pack?.pickups?.pickups.some((p) => p.id === id),
  actors: actorCtx.actors,
  pickups: actorCtx.pickups,
  open: (t) => openForm(t),
  save: (entry, sheet, png, id, editing) => {
    if (png) for (const p of addAsset(files, png.path, png.bytes, png.credit)) dirty.add(p);
    if (sheet) writeJson(sheet[0], sheet[1]);
    const own: Record<string, unknown> | null = readJson(files, 'pickups.json');
    const before = existingPickup(id)?.entry;
    const wrote = !!sheet || !!png || JSON.stringify(before) !== JSON.stringify(entry);
    if (wrote) writeJson('pickups.json', withPickup(own, entry));
    afterFormSave(['pickups.json', ...(sheet ? [sheet[0]] : [])], wrote, id, editing, 'pickup');
  },
};
/** Opens the actor or pickup dialog. */
function openForm(t: FormTarget) {
  if (t === 'new-actor') return openActorForm(actorCtx);
  if (t === 'new-pickup') return openPickupForm(pickupCtx);
  const [kind, id] = [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)];
  if (kind === 'actor') return editActor(id);
  const e = existingPickup(id);
  if (!e) return setStatus(`Could not find pickup ${id} in pickups.json.`);
  openPickupForm(pickupCtx, e);
}
$('newActor').onclick = () => {
  if (!files.has('manifest.json')) return setStatus('Open a pack first.');
  openActorForm(actorCtx);
};
/** Opens the actor dialog on an actor the pack has. */
function editActor(id: string) {
  const e = existingActor(id);
  if (!e) return setStatus(`Could not find the file of actor ${id}.`);
  openActorForm(actorCtx, e);
}

function readManifest() {
  manifestJ = readJson(files, 'manifest.json');
}
function writeManifest() {
  files.set('manifest.json', enc.encode(JSON.stringify(manifestJ, null, 2) + '\n'));
  dirty.add('manifest.json');
  validateSoon();
  refresh();
}
function editManifest(fn: () => void) {
  if (!manifestJ) return;
  const before = JSON.stringify(manifestJ);
  fn();
  // Drop an empty status_bar and its empty parts, so the file stays tidy.
  const sb = manifestJ.status_bar;
  if (sb) {
    if (sb.colors && !Object.keys(sb.colors).length) delete sb.colors;
    if (!Object.keys(sb).length) delete manifestJ.status_bar;
  }
  if (JSON.stringify(manifestJ) === before) return refresh();
  manifestHist.undo.push(before);
  manifestHist.redo.length = 0;
  writeManifest();
}
function manifestUndo(back: boolean) {
  const from = back ? manifestHist.undo : manifestHist.redo, to = back ? manifestHist.redo : manifestHist.undo;
  const snap = from.pop();
  if (snap === undefined || !manifestJ) return;
  to.push(JSON.stringify(manifestJ));
  manifestJ = JSON.parse(snap);
  writeManifest();
}
$('hudBtn').onclick = () => {
  hudMode = !hudMode;
  if (hudMode) {
    readManifest();
    sel = null;
  }
  refresh();
};

/** The status bar under the picture, with made-up numbers, as the pack sets it up. */
function drawBarPreview(c: CanvasRenderingContext2D, P: { x: number; y: number; w: number; h: number }, dpr: number) {
  const sb = pack?.manifest.status_bar;
  const g = pack?.weapons?.grenade;
  const mag = pack?.rules?.player?.magazine ?? 10;
  const hud = {
    health: 75, healthMax: 100, armor: 40, ammo: Math.ceil(mag * 0.7), magazine: mag, reloading: false, reloadProgress: 0, low: false, empty: false,
    score: 12450, combo: 0, comboMult: 1, holding: false, choosing: false, scene: '', timeLeft: 42, grenades: g ? Math.min(2, g.max_carried) : 0,
    grenadeMax: g?.max_carried ?? 0, grenadeArmed: false, weapon: null, standby: false, stageTime: null, tally: null, showHealth: true, shotsOnly: false, holdFire: false, boss: null, player: 0, players: 1, down: false,
  };
  drawStatusBar(c, hud, P, {
    armorMax: pack?.rules?.player?.armor_max ?? 100,
    clock: performance.now() / 1000,
    dpr,
    hurt: 0,
    grin: false,
    down: false,
    layout: barLayout(sb),
    colors: sb?.colors,
    face: sb?.face ? (want, r) => drawFaceIn(c, sb.face!.sheet, want, r) : undefined,
  });
}
function drawFaceIn(c: CanvasRenderingContext2D, sheetId: string, want: string[], r: { x: number; y: number; w: number; h: number }) {
  const sheet = pack?.sheets.get(sheetId);
  const img = sheet && images.get(sheet.image);
  const anim = sheet && want.find((a) => a in sheet.animations);
  if (!sheet || !img || !anim) return false;
  const fr = frameOf(sheet, anim, performance.now() / 1000);
  const k = Math.min(r.w / fr.w, r.h / fr.h), s = k >= 1 ? Math.floor(k) : k;
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(img, fr.x, fr.y, fr.w, fr.h, Math.round(r.x + (r.w - fr.w * s) / 2), Math.round(r.y + (r.h - fr.h * s) / 2), fr.w * s, fr.h * s);
  c.restore();
  return true;
}

const FACE_ANIMS = ['healthy', 'hurt', 'low', 'pain', 'grin', 'dead'];

function hudForm(): Node[] {
  if (!manifestJ) return [el('p', { className: 'warn' }, 'manifest.json could not be read.')];
  const m = manifestJ;
  const sb = (): BarConfig => (m.status_bar ??= {});
  const out: Node[] = [
    el('h3', {}, 'Pack HUD'),
    el('p', { className: 'hint' }, 'For every level in the pack. Undo works on these settings while this panel is open.'),
    field('HUD', pick(['overlay', 'status_bar'], () => m.hud ?? 'overlay', (v) => put(m, 'hud', v === 'overlay' ? undefined : v))),
  ];
  if ((m.hud ?? 'overlay') !== 'status_bar') {
    out.push(el('p', { className: 'hint' }, 'overlay draws health, rounds and the reload and grenade spots over the picture. Pick status_bar for a paneled bar under it.'));
    return out;
  }
  // Panels, left to right.
  const panels = (): NonNullable<BarConfig['panels']> => (sb().panels ??= DEFAULT_PANELS.map((p) => ({ ...p })));
  const list = (m.status_bar?.panels ?? DEFAULT_PANELS) as { type: (typeof BAR_PANELS)[number]; width?: number; label?: string }[];
  const total = list.reduce((n, p) => n + (p.width ?? 1), 0) || 1;
  out.push(el('h3', {}, 'Panels, left to right'));
  out.push(el('p', { className: 'hint' }, 'Widths are against each other: the bar is shared out between them. The ammo panel is the reload button and the grenade panel the grenade button.'));
  list.forEach((p, i) => {
    const share = Math.round((100 * (p.width ?? 1)) / total);
    const small = (p.type === 'ammo' || p.type === 'grenade') && (p.width ?? 1) / total < BUTTON_SHARE;
    out.push(
      el(
        'div',
        { className: 'row', style: 'margin:4px 0;align-items:center;gap:4px' },
        pick([...BAR_PANELS], () => p.type, (v) => (panels()[i]!.type = v as (typeof BAR_PANELS)[number])),
        num(() => p.width ?? 1, (v) => (panels()[i]!.width = v ?? 1), { step: 0.1, min: 0.2, max: 10 }),
        el('span', { className: 'hint', style: 'min-width:34px' }, `${share}%`),
        txt(() => p.label, (v) => put(panels()[i]!, 'label', v), { optional: true, placeholder: LABELS[p.type] || '(none)', maxLength: 12 }),
        btn('↑', () => edit(() => i > 0 && panels().splice(i - 1, 0, panels().splice(i, 1)[0]!)), 'Move left'),
        btn('↓', () => edit(() => i < list.length - 1 && panels().splice(i + 1, 0, panels().splice(i, 1)[0]!)), 'Move right'),
        btn('×', () => edit(() => list.length > 1 && panels().splice(i, 1)), 'Remove'),
      ),
    );
    if (small) out.push(el('span', { className: 'warnline' }, `This button is ${share}% of the bar: make it at least ${100 * BUTTON_SHARE}% so it is easy to hit.`));
  });
  const unused = BAR_PANELS.filter((t) => !list.some((p) => p.type === t));
  const row = el('div', { className: 'row', style: 'margin-top:6px' });
  if (unused.length && list.length < 8) {
    const s = el('select');
    for (const t of unused) s.append(el('option', { value: t }, t));
    row.append(s, btn('Add panel', () => edit(() => panels().push({ type: s.value as (typeof BAR_PANELS)[number], width: 1 }))));
  }
  if (m.status_bar?.panels) row.append(btn('Default panels', () => edit(() => delete sb().panels)));
  out.push(row);

  // Colors.
  out.push(el('h3', {}, 'Colors'));
  const names: Record<keyof typeof BAR_COLORS, string> = { digits: 'digits, top', digits_low: 'digits, bottom', label: 'labels', plate: 'bar', well: 'panels', accent: 'weapon pickup' };
  for (const k of Object.keys(BAR_COLORS) as (keyof typeof BAR_COLORS)[]) {
    out.push(field(names[k], colorIn(() => m.status_bar?.colors?.[k], (v) => put((sb().colors ??= {}), k, v), BAR_COLORS[k])));
  }

  // Face.
  out.push(el('h3', {}, 'Face'));
  out.push(field('sheet', pick(ids().sheets.map((x) => x.id), () => m.status_bar?.face?.sheet, (v) => put(sb(), 'face', v ? { sheet: v } : undefined), { optional: true })));
  const fs = m.status_bar?.face?.sheet && pack?.sheets.get(m.status_bar.face.sheet);
  if (fs) {
    const has = FACE_ANIMS.filter((a) => a in fs.animations), missing = FACE_ANIMS.filter((a) => !(a in fs.animations));
    out.push(el('p', { className: 'hint' }, `Has ${has.join(', ') || 'none of them'}.${missing.length ? ` Without ${missing.join(', ')}, it shows the nearest it has: low falls back to hurt, then healthy; pain, grin and dead to the face for the health.` : ''}`));
  } else out.push(el('p', { className: 'hint' }, 'Without a sheet, a drawn helmet. A face sheet needs a healthy animation, and may have hurt and low (by health), pain (just hit), grin (just picked something up) and dead.'));
  out.push(el('div', { className: 'row', style: 'margin-top:10px' }, btn('Done', () => ((hudMode = false), refresh()), 'Back to the scene')));
  return out;
}

/** What the inspector showed last, so a rebuild of the same form keeps its scroll. */
let inspShown: { sel: unknown; scene: number; hud: boolean } | null = null;
function renderInspector() {
  const same = inspShown && inspShown.sel === sel && inspShown.scene === sceneI && inspShown.hud === hudMode;
  const top = same ? insp.scrollTop : 0;
  inspShown = { sel, scene: sceneI, hud: hudMode };
  fillInspector();
  insp.scrollTop = top;
  // A prop just picked on the map: its row brought into view.
  if (scrollToProp) {
    scrollToProp = false;
    insp.querySelector('table.pts tr.sel')?.scrollIntoView({ block: 'nearest' });
  }
}
function fillInspector() {
  insp.innerHTML = '';
  if (hudMode) return void insp.append(...hudForm());
  if (!level) return;
  if (sel?.kind === 'event') {
    const e = sel.ev;
    insp.append(
      el('h3', { style: `color:${COLORS[e.type] ?? ''}` }, e.type.replace('_', ' ')),
      ...eventForm(e),
      el('div', { className: 'row', style: 'margin-top:10px' }, btn('Go to', () => ((playhead = e.t), refresh())), btn('Duplicate', duplicateSelection, 'Ctrl+D'), btn('Delete', deleteSelection, 'Del'), btn('Done', () => select(null), 'Esc')),
    );
    const i = scene().events.indexOf(e);
    const mine = messages.filter((m) => m.file === levelFile && (m.path.startsWith(`/scenes/${sceneI}/events/${i}/`) || m.path === `/scenes/${sceneI}/events/${i}`));
    for (const m of mine) insp.append(el('p', { className: m.severity === 'error' ? 'warn' : 'hint', style: m.severity === 'error' ? 'color:#ff7a6b' : '' }, `${m.severity}: ${m.text}`));
  } else if (sel?.kind === 'cam') insp.append(...camForm(sel.key));
  else if (sel?.kind === 'barrier') insp.append(...barrierForm(sel.b));
  else if (sel?.kind === 'spoint') insp.append(...spointForm(sel.i));
  else insp.append(...sceneForm());
}

// ---------- Problems ----------

let vTimer: ReturnType<typeof setTimeout> | undefined;
function validateSoon() {
  clearTimeout(vTimer);
  vTimer = setTimeout(() => {
    const r = checkPack();
    messages = r.messages;
    if (r.pack) {
      const had = !!pack;
      pack = r.pack;
      if (!had) buildPalette();
    }
    // Keep a scene check that is on show up to date with the edits.
    if (checked && checked.level === level && checked.scene === sceneI) runSceneCheck();
    renderProblems();
    renderInspector();
  }, 250);
}

/** The last scene check: for which level and scene, and what it found (null: the level is not a 3D one). */
let checked: { level: LevelJ; scene: number; issues: SceneIssue[] | null } | null = null;

/** Checks the open scene for enemies and pickups that cannot be shot, or stand inside things. */
function runSceneCheck() {
  if (!level) return;
  const parsed = schemas.level.safeParse(level);
  if (!level.world) checked = { level, scene: sceneI, issues: null };
  else if (!pack || !parsed.success) return setStatus('Fix the errors in this level first: the scene check needs a level the game can load.');
  else checked = { level, scene: sceneI, issues: checkScene(pack, parsed.data, sceneI, worldView()?.plan ?? null) };
}

function sceneCheckBox(): HTMLElement {
  const wrap = el('div', {});
  const b = el('button', { className: 'small', title: 'Look for enemies and pickups in this scene that cannot be shot: hidden behind props, off the picture, or standing inside a prop, rock, wall or building' }, 'Check scene');
  b.onclick = () => {
    runSceneCheck();
    renderProblems();
  };
  b.disabled = !level;
  wrap.append(el('div', { className: 'row' }, el('h3', { style: 'margin:0' }, 'Scene check'), b));
  if (!level || checked?.level !== level || checked.scene !== sceneI) return wrap;
  const issues = checked.issues;
  if (!issues) wrap.append(el('p', { className: 'hint' }, 'Only 3D (world) levels can be checked: a flat level has no props to hide behind.'));
  else if (!issues.length) wrap.append(el('p', { className: 'hint' }, `Scene ${sceneI + 1}: no problems found.`));
  for (const m of issues ?? []) {
    const ev = scene().events[m.event];
    const r = el('button', { className: `msg ${m.severity}` }, el('b', {}, m.severity), ' ', m.text, ' ', el('small', {}, `event ${m.event + 1}${ev ? `, ${ev.t.toFixed(1)} s` : ''}`));
    r.onclick = () => {
      if (!ev) return;
      sel = { kind: 'event', ev };
      playhead = ev.t;
      refresh();
    };
    wrap.append(r);
  }
  return wrap;
}

/** The last balance score: of which level (as it was then) and what it found, or why it could not be scored. */
let balanced: { level: LevelJ; json: string; report: BalanceReport | null; one?: BalanceReport | null; note?: string } | null = null;

/** Scores the open level for two players on a split screen (spec 6.9). */
function runBalance() {
  if (!level) return;
  const parsed = schemas.level.safeParse(level);
  if (!pack || !parsed.success) return setStatus('Fix the errors in this level first: the balance score needs a level the game can load.');
  const json = JSON.stringify(level);
  const p = { ...pack, levels: new Map(pack.levels).set(parsed.data.id, parsed.data) };
  const match = !!resolveRules(p.rules, parsed.data).match;
  if (!hasBalance(p, parsed.data)) {
    let one: BalanceReport | null;
    try {
      one = parsed.data.survival || match ? null : balanceReport(p, parsed.data.id, 1);
    } catch {
      one = null;
    }
    balanced = { level, json, report: null, one, note: parsed.data.survival ? 'A survival level is made fresh each run, so it has no fixed balance to score.' : match ? 'A match stage is for one player, so it has no balance score.' : 'This level does not play on a split screen, so it has no two-player score; its one-player layout is scored as a guide.' };
    return;
  }
  try {
    balanced = { level, json, report: balanceReport(p, parsed.data.id), one: balanceReport(p, parsed.data.id, 1) };
  } catch (e) {
    balanced = { level, json, report: null, note: `It could not be scored: ${(e as Error).message}` };
  }
}

const BAL_UNITS: Record<BalanceMetric, (n: number) => string> = {
  threat: (n) => `${Math.round(n)} s`,
  points: (n) => `${Math.round(n)}`,
  damage: (n) => `${Math.round(n)}`,
  peak: (n) => `${n}`,
  ammo: (n) => `${Math.round(n)}`,
  idle: (n) => `${Math.round(n)} s`,
  spread: (n) => `${Math.round(n)}`,
};
/** Left half and right half on the balance chart: blue and amber, never red or green. */
const BAL_COLORS = ['#5aa9ff', '#e0a030'] as const;

/** Enemies in each half through the level, a second a column: the left half above the line, the right half below. */
function balanceChart(r: BalanceReport): HTMLCanvasElement {
  const run = r.runs[1]!, n = run.timeline.left.length;
  const c = el('canvas', { title: 'Enemies on each half through the level (normal difficulty): left half above the line, right half below; ticks mark new scenes' });
  const W = 280, H = 70, dpr = devicePixelRatio || 1;
  c.width = W * dpr;
  c.height = H * dpr;
  c.style.width = `${W}px`;
  c.style.height = `${H}px`;
  const x = c.getContext('2d')!;
  x.scale(dpr, dpr);
  const top = Math.max(1, ...run.timeline.left, ...run.timeline.right), mid = H / 2, bw = W / Math.max(1, n);
  run.timeline.left.forEach((v, i) => {
    x.fillStyle = BAL_COLORS[0];
    x.fillRect(i * bw, mid - (v / top) * (mid - 2), Math.max(1, bw), (v / top) * (mid - 2));
    x.fillStyle = BAL_COLORS[1];
    x.fillRect(i * bw, mid, Math.max(1, bw), (run.timeline.right[i]! / top) * (mid - 2));
  });
  x.fillStyle = '#888';
  x.fillRect(0, mid, W, 1);
  run.scenes.forEach((s, i) => {
    if (i && s !== run.scenes[i - 1]) x.fillRect(i * bw, 0, 1, 6);
  });
  return c;
}

function balanceBox(): HTMLElement {
  const wrap = el('div', {});
  const b = el('button', { className: 'small', title: 'Play the level without players, on each difficulty, and compare what each half of a split screen gets: enemies, points, damage, rounds, waits and pickups (spec 6.9)' }, 'Score balance');
  b.onclick = () => {
    setStatus('Scoring the two-player balance…');
    setTimeout(() => {
      runBalance();
      setStatus(balanced?.report ? `Two-player balance: ${balanced.report.score} of 100, ${balanced.report.band}.` : '');
      renderProblems();
    }, 20);
  };
  b.disabled = !level;
  wrap.append(el('div', { className: 'row' }, el('h3', { style: 'margin:0' }, 'Two-player balance'), b));
  if (!level || balanced?.level !== level) return wrap;
  if (balanced.json !== JSON.stringify(level)) wrap.append(el('p', { className: 'hint' }, 'The level has changed since it was scored: score it again.'));
  const r = balanced.report;
  const go = (si: number | undefined, ei?: number) => {
    if (si === undefined || !level?.scenes[si]) return;
    sceneI = si;
    const ev = ei !== undefined ? scene().events[ei] : undefined;
    sel = ev ? { kind: 'event', ev } : null;
    if (ev) playhead = ev.t;
    refresh();
  };
  const oneLine = (one: BalanceReport) =>
    el('p', {}, `One player's layout: `, el('b', {}, `${one.score}`), ` (target ${BALANCE_TARGETS.oneLevel})`, one.score < BALANCE_TARGETS.oneLevel ? el('span', { className: 'bal-low' }, ' below target') : '', el('small', {}, ' — how evenly one player has to look both ways'));
  if (!r) {
    wrap.append(el('p', { className: 'hint' }, balanced.note ?? ''));
    if (balanced.one) wrap.append(oneLine(balanced.one));
    return wrap;
  }
  const by = r.runs.map((x) => `${x.difficulty} ${x.score}`).join(', ');
  wrap.append(el('p', {}, el('b', {}, `${r.score} of 100: ${r.band}`), ' ', el('small', {}, `(the lowest of ${by}; target ${BALANCE_TARGETS.level})`), r.score < BALANCE_TARGETS.level ? el('span', { className: 'bal-low' }, ' below target') : ''));
  // Each scene's score: under the target, marked; a click opens the scene.
  const chips = el('div', { className: 'row bal-scenes' }, el('small', {}, `Scenes (target ${BALANCE_TARGETS.scene}):`));
  for (const x of r.scenes) {
    const c = el('button', { className: `small${x.score < BALANCE_TARGETS.scene ? ' bal-low' : ''}`, title: `Scene ${x.scene + 1}: ${x.score} of 100` }, `${x.scene + 1}: ${x.score}`);
    c.onclick = () => go(x.scene);
    chips.append(c);
  }
  wrap.append(chips);
  if (balanced.one) wrap.append(oneLine(balanced.one));
  const m = r.runs[1]!.metrics;
  const t = el('table', { className: 'bal' }, el('tr', {}, el('th', {}, 'Normal'), el('th', {}, 'Left'), el('th', {}, 'Right'), el('th', {}, 'Even'), el('th', {}, 'Weight')));
  for (const k of Object.keys(BALANCE_WEIGHTS) as BalanceMetric[])
    t.append(el('tr', {}, el('td', {}, BALANCE_LABELS[k]), el('td', {}, BAL_UNITS[k](m[k].left)), el('td', {}, BAL_UNITS[k](m[k].right)), el('td', {}, `${Math.round(m[k].ratio * 100)}%`), el('td', {}, `${BALANCE_WEIGHTS[k]}`)));
  const key = (i: 0 | 1, text: string) => el('span', {}, el('span', { style: `display:inline-block;width:9px;height:9px;margin-right:3px;background:${BAL_COLORS[i]}` }), text);
  wrap.append(t, balanceChart(r), el('p', { className: 'hint', style: 'margin-top:0' }, 'Enemies through the level: ', key(0, 'left half'), ' above, ', key(1, 'right half'), ' below; ticks mark new scenes.'));
  const h = r.runs[1]!.halves;
  wrap.append(el('p', { className: 'hint' }, `Left half: ${Math.round(h[0].rounds)} rounds, ${h[0].reloads} reloads. Right half: ${Math.round(h[1].rounds)} rounds, ${h[1].reloads} reloads. A static estimate for two equally good players, with nobody shooting.`));
  for (const w of r.warnings) {
    const row = el('button', { className: 'msg warning' }, el('b', {}, 'warning'), ' ', w.text);
    row.onclick = () => go(w.scene);
    wrap.append(row);
  }
  for (const s of r.suggestions) {
    const row = el('button', { className: 'msg' }, el('b', {}, 'try'), ' ', s.text);
    row.onclick = () => go(s.scene, s.event);
    wrap.append(row);
  }
  if (!r.warnings.length) wrap.append(el('p', { className: 'hint' }, 'No warnings.'));
  return wrap;
}

function renderProblems() {
  const box = $('problems');
  box.innerHTML = '';
  box.append(sceneCheckBox(), balanceBox());
  const errs = messages.filter((m) => m.severity === 'error').length;
  const warns = messages.length - errs;
  box.append(el('h3', {}, errs || warns ? `Pack check: ${errs} error${errs === 1 ? '' : 's'}, ${warns} warning${warns === 1 ? '' : 's'}` : 'Pack check: no problems'));
  if (errs) box.append(el('p', { className: 'hint' }, 'The game will not load the pack until the errors are fixed.'));
  const sorted = [...messages].sort((a, b) => Number(b.file === levelFile) - Number(a.file === levelFile) || Number(b.severity === 'error') - Number(a.severity === 'error'));
  for (const m of sorted.slice(0, 200)) {
    const b = el('button', { className: `msg ${m.severity}` }, el('b', {}, m.severity), ' ', m.text, ' ', el('small', {}, `${m.file}${m.path}`));
    b.onclick = () => {
      if (m.file !== levelFile && /^levels\//.test(m.file) && files.has(m.file)) openLevel(m.file);
      if (m.file !== levelFile) return;
      const p = pointerTarget(m.path);
      if (!p || !level?.scenes[p.scene]) return;
      sceneI = p.scene;
      const s = scene();
      if (p.event !== undefined && s.events[p.event]) {
        sel = { kind: 'event', ev: s.events[p.event]! };
        playhead = s.events[p.event]!.t;
      } else if (p.camera !== undefined && s.camera[p.camera]) sel = { kind: 'cam', key: s.camera[p.camera]! };
      else if (p.barrier !== undefined && s.barriers?.[p.barrier]) sel = { kind: 'barrier', b: s.barriers[p.barrier]! };
      else sel = null;
      refresh();
    };
    box.append(b);
  }
}

// ---------- Saving, play-testing ----------

function setStatus(t: string) {
  $('status').textContent = t;
}

async function writeFile(path: string, data: Uint8Array) {
  const parts = path.split('/');
  let d = dir!;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const w = await (await d.getFileHandle(parts[parts.length - 1]!, { create: true })).createWritable();
  await w.write(data as BlobPart);
  await w.close();
}

const canPickFolder = () => 'showDirectoryPicker' in window;
async function save() {
  if (!dir) {
    if (!canPickFolder()) return setStatus('This browser cannot write to a folder: download the pack as a zip instead.');
    // A new or hosted pack, or a zip: pick a folder for it, and write all of it there.
    const d = await (window as unknown as { showDirectoryPicker: (o: { mode: string; id?: string }) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: 'readwrite', id: 'dfl-pack' });
    const some = !(await (d as unknown as { keys(): AsyncIterator<string> }).keys().next()).done;
    if (some && !confirm(`${d.name} is not empty. Write the pack into it? Files of the same name are replaced.`)) return;
    dir = d;
    for (const f of files.keys()) dirty.add(f);
    removed.clear();
    $('packName').textContent = `${packId} (folder)`;
  }
  for (const f of [...removed]) {
    const parts = f.split('/');
    try {
      let d = dir;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
      await d.removeEntry(parts[parts.length - 1]!);
    } catch {
      // Not in the folder (never saved there): nothing to delete.
    }
    removed.delete(f);
  }
  for (const f of [...dirty]) {
    await writeFile(f, files.get(f)!);
    dirty.delete(f);
  }
  fillLevels();
  setStatus(`Saved to ${dir.name} at ${new Date().toLocaleTimeString()}.`);
  updateButtons();
}
$('save').onclick = () => save().catch((e) => setStatus(`Could not save: ${e}`));
$('dlLevel').onclick = () => {
  if (!level) return;
  download(new Blob([files.get(levelFile)! as BlobPart], { type: 'application/json' }), `${level.id}.json`);
  dirty.delete(levelFile);
  setStatus(`Downloaded ${level.id}.json: put it in the pack's levels folder.`);
  fillLevels();
  updateButtons();
};
$('dlZip').onclick = () => {
  if (!files.size) return;
  download(zip(files, packId), `${packId}.zip`);
  dirty.clear();
  fillLevels();
  updateButtons();
};
// With the core items the pack uses: a pack that works on its own, in any copy of the game.
$('dlShare').onclick = () => {
  if (files.size) download(zip(withCore(files, core), packId), `${packId}-full.zip`);
};
$('playtest').onclick = async () => {
  if (!level) return;
  // Open the window now, while the click still allows it, and point it at the play page once the pack is stored.
  // Its own browser window, not a tab beside the editor, as big as the screen allows: it can go on another
  // monitor or the projector's screen. A later play-test uses the same window.
  const w = window.open('', 'dfl-playtest', `popup,width=${screen.availWidth},height=${screen.availHeight},left=0,top=0`);
  try {
    await savePlaytest({ files: [...files], level: level.id, scene: sceneI, label: `${level.name}, from scene ${scene().name ?? scene().id}` });
    const url = new URL('play.html?playtest', location.href).href;
    if (w) w.location.href = url;
    else location.href = url;
  } catch (e) {
    w?.close();
    setStatus(`Could not start the play-test: ${e}`);
  }
};

function updateButtons() {
  const h = level ? hist() : null;
  const uh = hudMode ? manifestHist : h;
  $<HTMLButtonElement>('undo').disabled = !uh?.undo.length;
  $<HTMLButtonElement>('redo').disabled = !uh?.redo.length;
  $('hudBtn').classList.toggle('on', hudMode);
  $<HTMLButtonElement>('hudBtn').disabled = !files.size;
  $<HTMLButtonElement>('save').disabled = dir ? !dirty.size && !removed.size : !files.size || !canPickFolder();
  $('save').textContent = dir || !files.size ? 'Save to folder' : 'Save to folder…';
  $<HTMLButtonElement>('save').title = dir ? 'Ctrl+S' : canPickFolder() ? 'Pick a folder for the pack and write it there (Ctrl+S)' : 'This browser cannot write to a folder: download the pack as a zip';
  for (const id of ['packBtn', 'campBtn', 'rulesBtn']) $<HTMLButtonElement>(id).disabled = !files.size;
  for (const id of ['dlLevel', 'playtest', 'addScene', 'dupScene', 'delScene', 'upScene', 'downScene', 'addEv']) $<HTMLButtonElement>(id).disabled = !level;
  $<HTMLButtonElement>('dlZip').disabled = !files.size;
  $<HTMLButtonElement>('dlShare').disabled = !files.size;
  $<HTMLButtonElement>('mapBtn').disabled = !level?.world;
  if (mapMode && !level?.world) setMap(false);
  $<HTMLButtonElement>('newLevel').disabled = !files.size;
  if (dirty.size && !$('status').textContent) setStatus('Unsaved changes');
}

addEventListener('beforeunload', (e) => {
  if (dirty.size || removed.size) e.preventDefault();
});

function refresh() {
  renderScenes();
  renderInspector();
  renderProblems();
  updateButtons();
}

// ---------- Keys, playback ----------

addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    return void (dir ? save().catch((x) => setStatus(`Could not save: ${x}`)) : $('dlLevel').click());
  }
  if (typing) return;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return undoRedo(!e.shiftKey);
  }
  if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    return undoRedo(false);
  }
  if (mod && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    return duplicateSelection();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && mapMode && mapView.deleteSelected()) return;
  if (e.key === 'Delete' || e.key === 'Backspace') return deleteSelection();
  if (e.key.toLowerCase() === 'm' && !mod && level?.world) return setMap(!mapMode);
  if (e.key === 'Enter' && mapMode && mapView.drawingWall !== null) return mapView.stopWall();
  if (e.key === 'Enter' && mapMode && mapView.drawingFloor !== null) return mapView.stopFloor();
  if (e.key === 'Escape') {
    if (travel) return playTravel(travel.from, travel.to);
    if (mapMode && mapView.drawingFloor !== null) return mapView.stopFloor();
    if (mapMode && mapView.drawingWall !== null) return mapView.stopWall();
    if (mapMode && mapView.placingVia) return void ((mapView.placingVia = null), refresh());
    if (mapMode && mapView.placing) return void ((mapView.placing = null), buildMapBar());
    if (place) return setPlace(null);
    return select(null);
  }
  if (e.key === ' ') {
    e.preventDefault();
    return togglePlay();
  }
  if (e.key === 'Home') playhead = 0;
  if ((e.key === 't' || e.key === 'T') && level?.world) {
    const links = sceneLinks(level.scenes as unknown as Parameters<typeof sceneLinks>[0]);
    const k = e.shiftKey ? links[sceneI]?.find((j) => level!.scenes[j]?.station) : links.findIndex((to, j) => to.includes(sceneI) && !!level!.scenes[j]!.station);
    if (travel) playTravel(travel.from, travel.to);
    else if (k !== undefined && k >= 0) playTravel(e.shiftKey ? sceneI : k, e.shiftKey ? k : sceneI);
    return;
  }
  if (e.key === 'ArrowLeft') playhead = Math.max(0, r3(playhead - (e.shiftKey ? 1 : 0.1)));
  if (e.key === 'ArrowRight') playhead = r3(playhead + (e.shiftKey ? 1 : 0.1));
});

function togglePlay() {
  playing = !playing;
  if (playing && travel) {
    travel = null;
    renderInspector();
  }
  $('play').textContent = playing ? 'Pause' : 'Play';
}
$('play').onclick = togglePlay;
$('toStart').onclick = () => (playhead = 0);

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (travel) {
    travel.t += dt;
    // It ends a moment after the camera arrives, or when another scene is opened.
    const shown = travel.from === sceneI || travel.to === sceneI;
    if (travel.t > travel.route.time + 0.8 || !shown) {
      travel = null;
      renderInspector();
    }
  }
  if (playing && level) {
    playhead += dt;
    if (playhead > sceneSpan(scene())) playhead = 0;
  }
  if (mapMode) mapView.draw();
  else drawView();
  drawTimeline();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Map ----------

/** Where something in a scene stands in the world, seen from above: its spot laid out in front of the scene's station. */
function groundOf(s: SceneJ, at: [number, number], depth: number): { x: number; z: number } | null {
  const frame = frameOf3(s);
  if (!frame) return null;
  const p = scenePoint(frame, at[0], at[1], depth);
  return { x: p[0], z: p[2] };
}
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * Moves something in a scene so it shows first at world (x, z) seen from above, at the same height (a flyer
 * keeps its height); its spawn place and path move with it. False, and nothing changed, where it cannot
 * stand: behind the station, nearer or farther than depth reaches, or off the scene's layout.
 */
function moveOnGround(s: SceneJ, e: Record<string, unknown>, x: number, z: number): boolean {
  const frame = frameOf3(s);
  if (!frame || !Array.isArray(e.at)) return false;
  const at = e.at as [number, number], d0 = (e.depth as number | undefined) ?? 0.5;
  const st = startOf(e), p0 = scenePoint(frame, st.at[0], st.at[1], st.depth);
  const dx = x - p0[0], dz = z - p0[2];
  const to = (sx: number, sy: number, sd: number) => {
    const p = scenePoint(frame, sx, sy, sd);
    const q = sceneOfWorld(frame, [p[0] + dx, p[1], p[2] + dz]);
    return q && q.x >= -0.5 && q.x <= 1.5 && q.y >= -0.5 && q.y <= 1.5 ? q : null;
  };
  const n = to(at[0], at[1], d0);
  const path = Array.isArray(e.path) ? (e.path as PathPt[]) : [];
  const depths = pathDepths(path, d0);
  const moved = path.map((pt, i) => to(pt.x, pt.y, depths[i]!));
  if (!n || moved.some((m) => !m)) return false;
  e.at = [r3(n.x), r4(n.y)];
  e.depth = r3(n.depth);
  path.forEach((pt, i) => {
    const m = moved[i]!;
    pt.x = r3(m.x);
    pt.y = r4(m.y);
    // Written out: a point without its own takes the one before's, which has moved by another amount.
    pt.depth = r3(m.depth);
  });
  return true;
}
/** An actor's path on the map: its points over the ground, and moving, adding and removing them there. */
function pathOnMap(s: SceneJ, e: Record<string, unknown>) {
  const frame = frameOf3(s), path = Array.isArray(e.path) ? (e.path as PathPt[]) : null;
  if (!frame || !path?.length || !Array.isArray(e.at)) return {};
  const d0 = () => (e.depth as number | undefined) ?? 0.5;
  /** The scene position over world (x, z) at height h; null where nothing can stand. */
  const at = (h: number, x: number, z: number) => {
    const q = sceneOfWorld(frame, [x, h, z]);
    return q && q.x >= -0.5 && q.x <= 1.5 && q.y >= -0.5 && q.y <= 1.5 ? q : null;
  };
  const world = (i: number) => scenePoint(frame, path[i]!.x, path[i]!.y, pathDepths(path, d0())[i]!);
  const put = (pt: PathPt, q: { x: number; y: number; depth: number }) => {
    pt.x = r3(q.x);
    pt.y = r4(q.y);
    pt.depth = r3(q.depth);
  };
  return {
    path: path.map((pt, i) => {
      const w = world(i);
      return { x: w[0], z: w[2], stop: !!pt.dwell };
    }),
    movePoint: (j: number, x: number, z: number) => {
      const pt = path[j]!, q = at(world(j)[1], x, z);
      if (!q) return false;
      pinDepths(path, d0());
      const a = e.at as [number, number];
      // The first point is where it starts: the spawn place moves with it when they are one place.
      if (j === 0 && Math.abs(a[0] - pt.x) < 1e-3 && Math.abs(a[1] - pt.y) < 1e-3 && Math.abs(pt.depth! - d0()) < 1e-3) {
        e.at = [r3(q.x), r4(q.y)];
        e.depth = r3(q.depth);
      }
      put(pt, q);
      return true;
    },
    addPoint: (j: number, x: number, z: number) => {
      const q = at((world(j)[1] + world(j + 1)[1]) / 2, x, z);
      if (!q) return false;
      pinDepths(path, d0());
      const a = path[j]!, b = path[j + 1]!;
      const pt: PathPt = { t: Math.round(((a.t + b.t) / 2) * 100) / 100, x: 0, y: 0 };
      put(pt, q);
      path.splice(j + 1, 0, pt);
      return true;
    },
    removePoint: (j: number) => {
      if (j === 0 || path.length < 2) return false;
      pinDepths(path, d0());
      path.splice(j, 1);
      return true;
    },
  };
}
const mapView = new MapView($<HTMLCanvasElement>('map'), {
  level: () => level,
  sceneIndex: () => sceneI,
  setScene: (i) => {
    sceneI = i;
    sel = null;
    playhead = 0;
    refresh();
  },
  snapshot: () => JSON.stringify(level),
  stationMoved: (i, before) => keepInWorld(i, JSON.parse(before) as LevelJ),
  commit: (before) => {
    commit(before);
    if (mapMode) buildMapBar();
  },
  refresh: () => {
    refresh();
    if (mapMode) buildMapBar();
  },
  // While something is dragged, the last plan: the set is rebuilt once the drag ends.
  plan: (fresh) => (fresh ? worldView() : world3)?.plan ?? null,
  camNow: () => (level?.world ? (travel ? routeCam(travel.route, Math.min(travel.t, travel.route.time)) : (viewAt(scene(), playhead).cam ?? null)) : null),
  marks: () => {
    if (!level?.world) return [];
    const s = scene();
    const out = [];
    for (const e of s.events) {
      // A choice's targets: each where it stands, picking the choice.
      if (e.type === 'choice') {
        const ev = e;
        for (const t of (e.targets as Target[] | undefined) ?? []) {
          const g = groundOf(s, t.at as [number, number], (t.depth as number | undefined) ?? 0.5);
          if (g) out.push({ ...g, color: COLORS.choice!, label: String(t.id), selected: sel?.kind === 'event' && sel.ev === e, pick: () => select({ kind: 'event', ev }), move: (x: number, z: number) => moveOnGround(s, t as unknown as Record<string, unknown>, x, z) });
        }
        continue;
      }
      // Spawns, pickups, and switches (triggers).
      if ((e.type !== 'spawn' && e.type !== 'pickup' && e.type !== 'trigger') || !Array.isArray(e.at)) continue;
      // Where it shows first: a path that starts at once starts it there.
      const st = startOf(e);
      const g = groundOf(s, st.at, st.depth);
      if (!g) continue;
      const ev = e;
      // An actor that explodes: where its blast reaches, from where it stands.
      const def = e.type === 'spawn' ? pack?.actors.get(String(e.actor)) : undefined, frame = frameOf3(s);
      const zone = def?.explode && frame ? blastZone(frame, (e.at as number[])[0]!, (e.at as number[])[1]!, (e.depth as number | undefined) ?? 0.5, def.explode.radius_m ?? def.explode.radius * def.sprite.height * sceneMeters(frame.fov)) : undefined;
      out.push({ ...g, color: COLORS[e.type]!, label: String(e.tag ?? e.actor ?? e.pickup ?? (e.type === 'trigger' ? e.id : '') ?? ''), selected: sel?.kind === 'event' && sel.ev === e, pick: () => select({ kind: 'event', ev }), move: (x: number, z: number) => moveOnGround(s, ev, x, z), ...(zone ? { zone } : {}), ...pathOnMap(s, ev) });
    }
    return out;
  },
});
/** The prop whose row in the inspector was last brought into view. */
let scrolledProp: number | null = null;
let scrollToProp = false;
let mapMode = false;
function setMap(on: boolean) {
  mapMode = on;
  $('map').hidden = !on;
  $('view').hidden = on;
  $('mapBar').hidden = !on;
  $('mapBtn').classList.toggle('on', on);
  if (on) buildMapBar();
  else [mapView.placing, mapView.placingVia] = [null, null];
  if (level) refresh();
}
/** The map's toolbar: a button per prop type to place one, and Fit. */
function buildMapBar() {
  const bar = $('mapBar');
  bar.replaceChildren(
    btn('Fit', () => mapView.fit(), 'Frame the whole level'),
    btn('+', () => mapView.zoomBy(1.4), 'Zoom in (or the wheel, or pinch)'),
    btn('−', () => mapView.zoomBy(1 / 1.4), 'Zoom out'),
    ...WORLD_PROPS.map((t) => {
      const b = btn(`+ ${t}`, () => {
        mapView.placing = mapView.placing === t ? null : t;
        buildMapBar();
      }, `Click on the map to place a ${t}; hold Shift to place more`);
      b.className = `small${mapView.placing === t ? ' on' : ''}`;
      return b;
    }),
    ...wallButtons(),
    ...floorButtons(),
    el('span', { className: 'hint' }, 'Drag to move (stations, via points, props, actors and pickups, path points) · double-click a path: add a point, or remove one · the dot ahead turns · double-click a way or wall: add a point, or remove one · Shift: fine · wheel: zoom · Del: remove prop or wall'),
  );
  for (const b of bar.querySelectorAll('button')) b.classList.add('small');
}
/** The map's wall tools: start editing the set's walls, draw one, change the selected one, or go back to the kit's. */
function wallButtons(): HTMLElement[] {
  const w = level?.world as WorldJ | undefined;
  if (!w) return [];
  const drawing = mapView.drawingWall !== null;
  const draw = btn(drawing ? 'Stop wall' : '+ wall', () => (drawing ? mapView.stopWall() : mapView.drawWall()), 'Click on the map to add the points of a new wall, in order: the solid side is on the right');
  if (drawing) draw.classList.add('on');
  if (!w.walls) return [btn('Edit walls', () => mapView.ownWalls(), "Copy the walls the set builds along the ways into the level, to move them by hand (they stop following the ways)"), draw];
  const out: HTMLElement[] = [draw];
  const sw = mapView.selectedWall !== null ? w.walls[mapView.selectedWall] : undefined;
  if (sw) {
    out.push(
      btn('Flip side', () => mapView.editWall('flip'), 'Put the solid side of the selected wall on the other side of its line'),
      btn(sw.closed ? 'Open loop' : 'Close loop', () => mapView.editWall('loop'), 'Join the last point of the selected wall back to its first, or open it again'),
      btn('Delete wall', () => mapView.deleteSelected(), 'Remove the selected wall (Del)'),
    );
  }
  out.push(btn('Auto walls', () => mapView.autoWalls(), "Drop the level's own walls: the set builds its walls along the ways again"));
  return out;
}
/**
 * The map's area tools, for the base kit. Floors: the type for a new area (and of the selected one), draw
 * one, delete it. Lights: the same with the effect, flicker or glow.
 */
function floorButtons(): HTMLElement[] {
  const w = level?.world as WorldJ | undefined;
  if (w?.kit !== 'base') return [];
  const drawing = (l: AreaLayer) => mapView.drawingFloor !== null && mapView.areaLayer === l;
  const type = el('select', { title: 'Type of the selected floor area, and of the next one drawn' });
  for (const t of FLOOR_TYPES) type.append(el('option', { value: t }, t));
  type.value = mapView.floorType;
  type.onchange = () => mapView.setFloorType(type.value);
  const draw = btn(drawing('floors') ? 'Stop floor' : '+ floor', () => (drawing('floors') ? mapView.stopFloor() : mapView.drawFloor('floors')), 'Click on the map to add the corners of a floor area, in order');
  if (drawing('floors')) draw.classList.add('on');
  const fx = el('select', { title: 'Effect of the selected light area, and of the next one drawn: flicker, a failing light that dips dark now and then; glow, a slow swell between dim and full' });
  for (const t of LIGHT_EFFECTS) fx.append(el('option', { value: t }, t));
  fx.value = mapView.lightEffect;
  fx.onchange = () => mapView.setLightEffect(fx.value);
  const lite = btn(drawing('lights') ? 'Stop lights' : '+ lights', () => (drawing('lights') ? mapView.stopFloor() : mapView.drawFloor('lights')), "Click on the map to add the corners of an area where the lights flicker or glow, in order");
  if (drawing('lights')) lite.classList.add('on');
  const out: HTMLElement[] = [type, draw];
  if (mapView.selectedFloorArea()) out.push(btn('Delete floor', () => mapView.deleteSelected(), 'Remove the selected floor area (Del)'));
  out.push(fx, lite);
  if (mapView.selectedLight()) out.push(btn('Delete lights', () => mapView.deleteSelected(), 'Remove the selected light area (Del)'));
  return out;
}
$('mapBtn').onclick = () => setMap(!mapMode);
// For tests and the console, like the play page's window.dfl.
(window as unknown as { dflEditor: unknown }).dflEditor = { get level() { return level; }, get sceneIndex() { return sceneI; }, map: mapView, undo: () => undoRedo(true), selectEvent: (i: number) => select({ kind: 'event', ev: scene().events[i]! }) };

refresh();
initOpen().catch(openErr);
