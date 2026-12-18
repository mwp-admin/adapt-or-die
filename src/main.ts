import * as THREE from 'three';
import { BUILD, buildLabel } from './build';
import { ActionController, type AdaptationDef, type Character, type CharacterDef, ContentStore, formatError, missingBehaviours, registry, type SkillAction, SlotController } from './core';
import { dataFiles } from './core/content/dataFiles';
import type { RoomType } from './core/content/schema';
import { installDebugPanel } from './debug';
import { CameraDirector } from './game/camera/CameraDirector';
import { CameraShake } from './game/camera/CameraShake';
import { fadeWall, occlusionOpacity, wallOpacity } from './game/render/WallFade';
import { IsoCamera } from './game/camera/IsoCamera';
import { CombatWorld } from './game/combat/CombatWorld';
import { HealthComponent } from './game/combat/HealthComponent';
import { hitWeight, playerHitstop } from './game/combat/hitWeight';
import { HitstopComponent, stepCharacter } from './game/combat/HitstopComponent';
import { attachBrain } from './game/ai/brains';
import './game/ai/boss'; // registers the `boss` brain
import { fits } from './core/adapt/generate';
import { RARITIES, triggerChance, type Rarity } from './core/adapt/rarity';
import { registerCombatEffects } from './game/effects';
import { StatusComponent } from './game/effects/status';
import { StatusLook } from './game/render/StatusLook';
import { Footsteps } from './audio/Footsteps';
import { SfxEngine } from './audio/SfxEngine';
import { Soundscape, type MusicScene } from './audio/Soundscape';
import { parseKeepAlive } from './audio/audioReport';
import { createWebAudioBackend } from './audio/WebAudioBackend';
import { DnaSystem, dropOnDeath } from './game/dna/DnaSystem';
import { Shop } from './game/shop';
import { dealStarter, dealStock, type StockContext, type StockItem } from './game/stock';
import { shaperInReach } from './game/shaper';
import { FixedLoop } from './game/FixedLoop';
import { Run, resetPlayer } from './game/run';
import { applyBonuses } from './game/perks';
import { boltGeometry } from './game/render/ArcBolt';
import { feverParam, feverScale, feverText, bossExtras, rollElite, type EliteSpec, type FeverScale } from './game/fever';
import { Chain, depthScale } from './game/chain';
import { AdaptMoment } from './game/adaptMoment';
import { ChamberFight } from './game/encounter/ChamberFight';
import { placePack, rollPacks, type PackSpec } from './game/encounter/packs';
import { AIInput } from './game/input/AIInput';
import { BUTTONS, type InputComponent } from './game/input/Input';
import { PlayerInput } from './game/input/PlayerInput';
import { buildBody, disposeBody, FALLBACK_MODEL, primaryMaterial, snapshotMaterials, tintBody } from './game/render/Model';
import { PerfProbe } from './debug/perf';
import { CharacterWarmup } from './game/render/Warmup';
import { Pool, type Pooled } from './game/render/Pool';
import { ProgramPin } from './game/render/ProgramPin';
import { glbFiles, loadGlbs } from './game/render/GlbLoader';
import { Environment, wantsLowFx } from './game/render/Environment';
import { CellLook, resolveLooks } from './game/render/CellLook';
import { Animator } from './game/render/Animator';
import { ClipPlayer } from './game/render/ClipPlayer';
import { HeldWeapon } from './game/render/HeldWeapon';
import { Fx } from './game/render/Fx';
import { DnaOrbs } from './game/render/DnaOrbs';
import { Particles } from './game/render/Particles';
import { Hazards } from './game/render/Hazards';
import { MoverComponent } from './game/MoverComponent';
import { RigidbodyComponent } from './game/RigidbodyComponent';
import { AimRing } from './game/render/AimRing';
import { installAudioReportKey } from './ui/audioReportKey';
import { Reticle } from './ui/reticle';
import { AimPreview } from './game/render/AimPreview';
import { pendingProjectile, previewShots } from './game/combat/arrowPreview';
import { Trails } from './game/render/Trails';
import { Smear } from './game/render/Smear';
import { aimProjectile, buildProjectile, disposeProjectile } from './game/render/ProjectileLook';
import { WeaponFx } from './game/render/WeaponFx';
import { Turntable } from './game/render/Turntable';
import { buildDeathCard, fill } from './game/deathCard';
import { alertPulse, blinkHidden, edgeMark, LowHpWarning } from './game/readability';
import { Hints, type Hint } from './game/hints';
import { PhysicsWorld, type AABB, type Cylinder } from './game/physics/World';
import { inSector } from './game/combat/geometry';
import { chamberAt, chamberRect, generateLevel, hash, sizedTune, levelFree, LevelRuntime, minimapRooms, canTeleport, teleportTargets, rng, type Chamber, type LevelDef } from './world/level';
import { floorLayout, LevelView, type LevelFx } from './world/level/LevelView';
import type { DressingSpot } from './world/level/dressing';
import { type Body, spawnCharacter } from './game/spawn';
import { movementStats } from './game/stats';
import { equip, WEAPONS, weaponKit } from './game/weapons';
import { registerCharge } from './game/tags/charge';
import { registerMovementTags } from './game/tags/movement';
import { installHud } from './ui/theme';
import { createBanner, createEdgeArrows, createHpBar, createHurtFlash, createTargetBar, createVignette, createMeter, createOffer, createSystemsHud, createVeil, type ShopView } from './ui/dom';
import { createDeathScreen } from './ui/RunRecap';
import { createStartOverlay } from './ui/TitleCard';
import { InputDevice } from './ui/inputDevice';
import { Prompts } from './ui/promptModel';
import { createTips } from './ui/Tips';
import { attachPromptInput } from './ui/promptInput';
import { padReader } from './ui/menuModel';
import { type AbilitySource, createAbilityBar } from './ui/AbilityBar';
import { TargetTracker } from './ui/targetModel';
import { SystemsFeed } from './ui/systemsFeed';
import { BossBar, type BossEventSource } from './ui/BossBar';
import { Minimap } from './ui/Minimap';
import { MapOverlay } from './ui/MapOverlay';
import { SceneManager, type SceneParams } from './app/SceneManager';
import { setBiomeTint, tinted } from './game/render/biomeTint';
import { floaterKind, setFloaters } from './game/render/floaters';
import { initStyle } from './game/render/StyleLook';
import { MapScene } from './scenes/MapScene';
import { prettifyId } from './meta';
import { oreResources, type RunSetup, runSetup } from './meta/runSetup';
import { createRunTag } from './ui/IncursionCard';
import { BodyMap } from './ui/BodyMap';
import { FixedLoop as HubLoop } from './game/FixedLoop';
import { getMeta, getTown, perkBonuses, resetSave, type PerkDef, type Town } from './meta';
import { splitLoot } from './meta/town';
import { masteryOf } from './meta/schema';
import { OrePouch } from './game/ore/OrePouch';
import { OreView } from './game/render/OreView';
import { OreDrops } from './game/render/OreDrops';
import { createOrePouchHud } from './ui/OrePouch';
import { SettingsStore } from './meta/settings';
import { createMenus } from './ui/menus';
import { applyCursorRule, uiNeedsMouse } from './ui/cursorRule';
import { RunScene } from './scenes/RunScene';
import { TownScene } from './scenes/TownScene';
import { TownInput } from './scenes/townInput';
import { DummyKeeper, townKeepIn, townPillars, townSolids, type TownCombat } from './scenes/townSandbox';
import townLayout from './scenes/town.layout.json';
import { createPrompt, PanelHost } from './ui/BuildingPanel';
import { createInventory } from './ui/Inventory';

const loaded = ContentStore.load(dataFiles);
if (!loaded.store) throw new Error(`data/ failed to load:\n${loaded.errors.map(formatError).join('\n')}`);
const store = loaded.store;
const content = store.content;
// Authored bodies (`model.glb`) load before anything spawns; a missing file leaves that character procedural.
// `?oldknight` puts the previous knight (player.json `altModels.oldknight`) on the player, to compare the two; only that body's file is fetched.
const oldKnight = content.characters.get('player')!.altModels.oldknight;
if (oldKnight && new URLSearchParams(location.search).has('oldknight')) content.characters.get('player')!.model = oldKnight;
// `?oldboss` puts the previous Colony Colossus (colony_colossus.json `altModels.oldboss`) on the boss, to compare the two.
const oldBoss = content.characters.get('colony_colossus')?.altModels.oldboss;
if (oldBoss && new URLSearchParams(location.search).has('oldboss')) content.characters.get('colony_colossus')!.model = oldBoss;
// `?oldgerms` shows the germs without their code skeletons (the mesh and the procedural pose only), to compare the two looks.
if (new URLSearchParams(location.search).has('oldgerms')) {
  for (const c of content.characters.values()) {
    if (!c.model?.glb?.rig) continue;
    delete c.model.glb.rig;
    delete c.model.glb.clipNames;
    delete c.model.anim; // the rigged germs' lighter soft-body numbers
  }
}
// The town boots on the player's GLB and the held weapons; the germs' and the boss's load behind it (the gate to a run waits for them).
// A boot straight into a run (?autostart, ?debug) loads everything first, as the fight needs it at once.
// `?nopreload` turns both this and the town warm-up off (the load and first-room numbers before the change).
const bootQuery = new URLSearchParams(location.search);
const deferCharacters = !bootQuery.has('autostart') && !bootQuery.has('debug') && !bootQuery.has('nopreload');
const characterFiles = glbFiles(content.characters.values());
const playerFile = content.characters.get('player')?.model?.glb?.file;
const glbT0 = performance.now();
await loadGlbs([
  ...(deferCharacters ? characterFiles.filter((f) => f === playerFile) : characterFiles),
  ...WEAPONS.flatMap((w) => (w.held ? [w.held.file] : [])),
]);
const glbLoadMs = performance.now() - glbT0;
let charactersLoaded = !deferCharacters;
if (deferCharacters) void loadGlbs(characterFiles).then(() => (charactersLoaded = true));
const debug = installDebugPanel({ store, files: dataFiles, live: true });
const cameraJson = content.tuning.camera;
const configJson = content.config;

// One level per run, from a seed: ?seed=N replays one, otherwise every run is new (the seed is on screen in ?debug).
const params = new URLSearchParams(location.search);
const seedParam = params.get('seed');
let forcedSeed: number | null = null;
const newSeed = (): number => {
  const seed = forcedSeed ?? (Math.random() * 0xffffffff) >>> 0;
  forcedSeed = null;
  return seed;
};
/** the incursion this run is in (null for a run that did not come from the map) */
let runInfo: RunSetup | null = null;
/** where the run is in its chain of legs (a boss kill may lead on to another site): the depth scales the germs and the boss */
const chain = new Chain();
const depthNow = () => depthScale(store.content.tuning.chain, chain.depth);
/** the Heart's Fever this run was started with (fixed until the next run starts): germs, elites, the boss and the ore yield read it */
let runFever: FeverScale = feverScale(content.tuning.fever, feverParam(content.tuning.fever, bootQuery.get('fever'))); // ?fever=hp,elite,rage (or N = the first N) for a run that skips the town (?autostart, ?debug); a run from the town takes the Heart's
/** the town and body map are on (not ?autostart / ?debug, the sandbox) */
const hubOn = !params.has('autostart') && !params.has('debug');
/** where ore goes in a level: the run's resources, as its card listed them (every resource in the sandbox, which has no incursion) */
const oreSpec = () => ({ tune: store.content.tuning.ore, resources: oreResources(runInfo, [...getMeta().resources.keys()], hubOn) });
let level: LevelDef = generateLevel(content.rooms, content.tuning.level, seedParam !== null ? Number(seedParam) >>> 0 : newSeed(), oreSpec());
const world = new PhysicsWorld();
world.groundY = 0;

// Sound: procedural WebAudio presets (data/tuning/sfx.json). The context starts on the first click / key.
const MUTE_KEY = 'adapt-or-die.muted';
// The player's settings (pause / title menu): each one scales the tuned data, so 100% is "as tuned".
const settings = new SettingsStore(
  (() => {
    try {
      return localStorage;
    } catch {
      return null;
    }
  })(),
);
HitstopComponent.enabled = settings.value.hitstop;
settings.onChange((s) => (HitstopComponent.enabled = s.hitstop));
const sfx = new SfxEngine({
  tuning: () => store.content.tuning.sfx,
  volume: () => store.content.config.volume * settings.value.master,
  // the ambient bed (heartbeat, blood flow) is sound effects as far as the player is concerned: it follows the Effects slider
  busVolume: (bus) => store.content.config[`${bus}Volume`] * (bus === 'music' ? settings.value.music : settings.value.sfx),
  createBackend: () => createWebAudioBackend(import.meta.env.BASE_URL, parseKeepAlive(location.search)), // ?ka=<dBFS|off> ?kafreq=<Hz>: keep-alive experiments
  muted: (() => {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  })(),
  onMuteChange: (muted) => {
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* private mode: the mute just doesn't persist */
    }
  },
});
// The music and the ambient bed (data/tuning/music.json) ride on the same engine: mute, volumes and voice caps apply.
// `?oldmusic` leaves out the recorded tracks: the synth music plays in the run, as before.
const oldMusic = new URLSearchParams(location.search).has('oldmusic');
const soundscape = new Soundscape(sfx, () => (oldMusic ? { ...store.content.tuning.music, loops: undefined } : store.content.tuning.music));
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => sfx.unlock(), { capture: true });
// Coming back to the tab (or the window) is the moment the browser may have suspended the audio: wake it.
addEventListener('focus', () => sfx.wake());
addEventListener('pageshow', () => sfx.wake());
document.addEventListener('visibilitychange', () => !document.hidden && sfx.wake());

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
/** every combat visual (bodies, smears, particles, numbers, drops) hangs under this root: the town hangs it in its own scene while its sandbox is up (src/scenes/townSandbox) */
const combatRoot = new THREE.Group();
scene.add(combatRoot);
/** the white ground ring and direction arrow round the knight: where the skills go (mouse or pad) */
const aimRing = new AimRing(content.tuning.aim.arrowScale);
/** the big crosshair standing in for the OS cursor while you play (menus get the OS cursor back) */
const reticle = new Reticle(content.tuning.aim.reticle);
combatRoot.add(aimRing);
/** the bow's charge line: where the arrow will go, to the wall it would hit, and the germs on the way */
const aimPreview = new AimPreview();
combatRoot.add(aimPreview);
const perf = new PerfProbe(renderer, scene);
/** shader programs stay compiled once drawn: per-event materials (spawn rings, ghosts, flashes) would compile again every wave */
const programPin = new ProgramPin(renderer);
perf.glbLoadMs = glbLoadMs;
perf.warmPending = () => (warmup ? warmup.pending : -1);
perf.pool = () => ({ ...lookPool.stats, idle: lookPool.total });
window.__perf = perf;
window.__aim = { ring: aimRing, preview: aimPreview };
const iso = new IsoCamera(innerWidth / innerHeight, cameraJson);
const shake = new CameraShake();
// Look-ahead, chamber framing, the boss intro pan and the kill micro-zoom (data/tuning/camera.json `feel`); presentation only.
const director = new CameraDirector(
  () => store.content.tuning.camera.feel,
  () => store.content.tuning.camera.aimLead,
);
const buttonsHeld = new Set<string>();
initStyle(() => store.content.tuning.style, location.search); // ?style=b1: the flat cel look (data/tuning/style.json)
// Lights, shadows, post, tissue floor and drifting life (data/tuning/scene.json). ?lowfx turns the heavy parts off (automatic
// on a software renderer, like headless CI); ?fx keeps them on.
const env = new Environment({
  scene,
  renderer,
  camera: iso.camera,
  floor: floorLayout(level, store.content.tuning.dressing),
  cfg: () => tinted(store.content.tuning.scene), // a run's biome leans the look toward its colour (src/game/render/biomeTint)
  lowfx: wantsLowFx(location.search, renderer),
  floaters: floaterKind, // the run's region: red cells, air bubbles or electric clouds (data/meta/incursions `floaters`)
});

// Swing arcs: a curved smear (data/tuning/smear.json); any other area vfx is a flat wedge that fades out.
// Soft additive sprites from the VFX atlas (data/tuning/particles.json): hits, kills, dashes, pickups and the adapt burst.
// weaponfx.json brings its own recipes (trail flashes, bow looses, arrow impacts); they join the atlas recipes
// interact.json adds the cyst, door, orb and pad ones
const particleTuning = { ...store.content.tuning.particles, recipes: { ...store.content.tuning.particles.recipes, ...store.content.tuning.weaponfx.recipes, ...store.content.tuning.interact.recipes } };
const particles = new Particles(combatRoot, particleTuning, { lowfx: wantsLowFx(location.search, renderer) });
const statusLook = new StatusLook(() => store.content.tuning.statuses, (recipe, at, o) => particles.emit(recipe, at, o), (name) => void sfx.play(name));
const fx = new Fx(combatRoot, {
  particles,
  killPop: () => store.content.tuning.killpop,
  telegraph: () => store.content.tuning.telegraph,
  tells: () => store.content.tuning.tells,
  afterimage: () => store.content.tuning.afterimage,
  hitFlash: () => store.content.tuning.readability.hitFlash,
  germHitFlash: () => store.content.tuning.readability.germHitFlash,
  hitFeel: () => store.content.tuning.hitfeel,
  numbers: () => settings.value.numbers,
  light: !wantsLowFx(location.search, renderer),
});
if (!wantsLowFx(location.search, renderer)) fx.warm(renderer, iso.camera);
const trails = new Trails(combatRoot, () => store.content.tuning.trails);
const smear = new Smear(combatRoot, () => store.content.tuning.smear);
// The weapon in the hand: blade trails, spear jabs, bow nock and recoil, switch flourish (data/tuning/weaponfx.json)
const weaponFx = new WeaponFx(combatRoot, () => store.content.tuning.weaponfx, particles, (name) => void sfx.play(name));
const hints = new Hints(() => store.content.tuning.hints);
/** a tip waits for the WAVE / CLEARED banner to go before it shows (same screen height) */
let pendingHint: { ch: Character; hint: Hint } | null = null;
const viewDir = new THREE.Vector3();
const lookAt = new THREE.Vector3();
const flashes: { holder: THREE.Group; age: number; life?: number }[] = [];
const FLASH_TIME = 0.18;
const FLASH_OPACITY = 0.85;
const combat = new CombatWorld({
  shake: (amount) => shake.add(amount * settings.value.shake),
  fx: (name, ch, info) => fx.play(name, ch, info),
  sfx: (name, info) => void sfx.play(name, info),
  vfx: (name, at, { radius, arc, yaw, color }) => {
    if (name === 'arc_bolt') {
      // an arc effect's bolt: a flat zigzag ribbon from the trigger point to the germ, gone with the flashes
      const mat = new THREE.MeshBasicMaterial({ color: color ?? '#ffffff', transparent: true, opacity: FLASH_OPACITY, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const holder = new THREE.Group();
      holder.position.set(at.x, at.y, at.z);
      holder.rotation.y = yaw;
      holder.add(new THREE.Mesh(boltGeometry(radius, store.content.tuning.arc.width), mat));
      combatRoot.add(holder);
      flashes.push({ holder, age: 0, life: store.content.tuning.arc.life });
      return;
    }
    if (name === 'arc_hit') return particles.emit('arc_hit', at, { color });
    if (smear.has(name)) {
      // the blade's sparks, air wisps and flash fly out ahead of the smear, in the swing's colour
      const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
      particles.emit('swing_burst', { x: at.x + f.x * radius * 0.6, y: at.y, z: at.z + f.z * radius * 0.6 }, { dir: f, color, scale: Math.max(0.7, radius / 2) });
      return smear.spawn(name, at, radius, arc, yaw, color);
    }
    const rad = THREE.MathUtils.degToRad(Math.min(arc, 360));
    // CircleGeometry lies in XY from +X. Rotating -90° about X sends -Y to +Z, so centre the wedge on -Y
    // to land it on the facing (+Z at yaw 0), the same sector inSector() hits.
    const geo = new THREE.CircleGeometry(radius, 32, -Math.PI / 2 - rad / 2, rad);
    const mat = new THREE.MeshBasicMaterial({ color: color ?? '#ffffff', transparent: true, opacity: FLASH_OPACITY, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.set(-Math.PI / 2, 0, 0);
    const holder = new THREE.Group();
    holder.position.set(at.x, at.y + 0.1, at.z);
    holder.rotation.y = yaw;
    holder.add(mesh);
    combatRoot.add(holder);
    flashes.push({ holder, age: 0 });
  },
}, () => store.content.tuning.hitfeel, () => store.content.tuning.statuses, () => store.content.tuning.arc);
registerMovementTags(registry, combat);
registerCombatEffects(registry, combat);
registerCharge(registry);

// Every effect type is registered now: data that names an unknown one fails here, at boot, not mid-fight.
const unknownEffects = store.requireEffectTypes(registry.effects.keys());
if (unknownEffects.length) throw new Error(`data/ uses unregistered effect types:\n${unknownEffects.map(formatError).join('\n')}`);

// A tag with data and no behaviour would silently do nothing (that is how Lunge and Charged Slam went dead).
const deadTags = missingBehaviours(content, registry.tags.keys());
if (deadTags.length) throw new Error(`data/ uses tags with no behaviour:\n${deadTags.join('\n')}`);

// --- DNA + adaptation picks ---------------------------------------------
const dna = new DnaSystem(() => store.content.tuning.dna);
installHud(content.tuning.hud);
const meter = createMeter();
const hpBar = createHpBar();
const targetBar = createTargetBar();
const target = new TargetTracker(); // the last germ the player hit (the bar under the boss bar, or alone at the top)
// Readability under a fixed camera: low-HP vignette + heartbeat, off-screen germ arrows, i-frame blink (data/tuning/readability.json).
const readability = () => store.content.tuning.readability;
const vignette = createVignette();
const hurtFlash = createHurtFlash();
const edgeArrows = createEdgeArrows();
const lowHp = new LowHpWarning(() => readability().lowHp);
const playerDef = store.content.characters.get('player')!;
const turntable = new Turntable(playerDef.model?.radius ?? 0.6, playerDef.model ?? FALLBACK_MODEL, () => store.content.tuning.deathcard.turntable);
const inputDevice = new InputDevice();
const deathScreen = createDeathScreen(inputDevice, turntable);
const banner = createBanner();
const offer = createOffer({ hover: () => void sfx.play('ui_click', { pitch: 1.5, volume: 0.35 }) });
const bossBar = new BossBar();
const minimap = new Minimap();
const mapOverlay = new MapOverlay();
const systemsHud = createSystemsHud();
const adaptationName = (id: string) => store.content.adaptations.get(id)?.name ?? id;
const feed = new SystemsFeed(adaptationName);

// Rolled adaptations (tuning/gen.json): made fresh for each offer; the picked ones join the content
// store so grant() and the HUD find them, and leave it on restart. Hot reload puts them back.
const rolled = new Map<string, AdaptationDef>();
let rolls = 0;
store.onChange((c) => {
  for (const [id, def] of rolled) c.adaptations.set(id, def);
});
function forgetRolled(): void {
  for (const id of rolled.keys()) store.content.adaptations.delete(id);
  rolled.clear();
}

/** The trigger chance an upgrade shows on its item (a boost has no trigger: nothing to show). */
const chanceOf = (def: AdaptationDef, rarity: Rarity, level: number): { chance?: number } => (def.rules.some((r) => 'proc' in r) && def.kind === 'proc' ? { chance: triggerChance(store.content.tuning.gen, rarity, level) } : {});

/** What the Gene Shaper can deal now: what the weapon and the owned upgrades can use, the owned upgrades, the presets not owned yet. */
function stockContext(): StockContext {
  const { dna: t, gen } = store.content.tuning;
  // What the weapon in the hands and the upgrades owned can use: an upgrade that needs more (swing boosts on a bow) is not rolled.
  const kit = weaponKit(WEAPONS[weaponIndex]!, store.content.skills);
  const owned = player.ad.owned().flatMap(({ id, rank }) => {
    const def = store.content.adaptations.get(id);
    return def ? [{ def, level: rank }] : [];
  });
  for (const o of owned) for (const tag of o.def.tags) kit.add(tag);
  const presets = [...store.content.adaptations.values()].filter((a) => a.rarity && a.offered && !rolled.has(a.id) && player.ad.rankOf(a.id) === 0 && fits(a.needs, kit));
  return { gen, choices: t.offer.choices, owned, presets, kit, rarities: allowedRarities(), rand: Math.random, nextId: () => `rolled_${++rolls}` };
}
/** The rarities the Gene Shaper may roll: what the Lab has unlocked (Common alone at Lab L0). ?rarities=all rolls every one, for testing. */
const allowedRarities = (): readonly Rarity[] => (params.get('rarities') === 'all' ? RARITIES : getTown().rarities());
const buildStock = (): StockItem[] => dealStock(stockContext());

// --- The Gene Shaper: DNA is a currency spent on cards (src/game/shop.ts) ------------------------------
const shop = new Shop(() => store.content.tuning.dna.shop, () => store.content.tuning.gen, buildStock, (id) => player.ad.rankOf(id));
/** the cards bought this visit: the adapt beat plays for the last one when the screen closes */
let boughtNow: { def: AdaptationDef; rankUp: boolean } | null = null;
/** the free pick of a new run is due (the first leg only); it opens on the first step once the world stands */
let starterDue = false;
// ?autostart / ?debug runs (e2e, bots, tuning) start playing at once; ?starter asks for the pick there, ?nostarter drops it anywhere.
const starterWanted = (): boolean => !params.has('nostarter') && (params.has('starter') || (!params.has('autostart') && !params.has('debug')));

/** An upgrade is taken (free or bought): it joins the cell, or gains a level if you own it. */
function takeCard(def: AdaptationDef): { rankUp: boolean } {
  sfx.event('cardPick');
  if (!store.content.adaptations.has(def.id)) {
    rolled.set(def.id, def);
    store.content.adaptations.set(def.id, def);
  }
  const rankUp = player.ad.rankOf(def.id) > 0;
  player.ad.grant(def.id);
  return { rankUp };
}

/** The first upgrade of a run is free: three Common upgrades, take exactly one. */
function openStarter(): void {
  starterDue = false;
  const choices = dealStarter(stockContext()).map((item) => ({ def: item.def, rank: 0, rarity: item.rarity, ...chanceOf(item.def, item.rarity, 1) }));
  banner.hide(); // the offer owns the screen
  sfx.event('cardAppear');
  offer.show(choices, (def) => {
    const { rankUp } = takeCard(def);
    playAdaptMoment(def, rankUp);
  });
}

const shopView = (): ShopView => ({
  balance: dna.balance,
  rerollCost: shop.rerollCost,
  cards: shop.slots.map(({ item, sold }) => {
    const level = player.ad.rankOf(item.def.id);
    // the chance it fires at the level you would have after buying
    return { def: item.def, rank: level, kind: item.kind, rarity: item.rarity, ...chanceOf(item.def, item.rarity, level + 1), price: shop.priceOf(item), sold };
  }),
});

function openShop(): void {
  if (offer.open || !level.shop) return;
  if (!shop.slots.length) shop.restock(); // the first level of an ?autostart boot has had no reset yet
  boughtNow = null;
  shaperNear = false;
  prompt.set(null);
  banner.hide();
  sfx.event('cardAppear');
  offer.shop(shopView(), {
    buy(i) {
      const r = shop.buy(i, dna);
      if (!r.ok) {
        if (r.reason === 'short') offer.pulse(i, false);
        if (r.reason === 'short') (sfx.event('shopDeny'), view.denyShaper());
        return;
      }
      const { rankUp } = takeCard(r.item.def);
      boughtNow = { def: r.item.def, rankUp };
      sfx.event('shopBuy');
      if (level.shop) particles.emit('shaper_buy', { x: level.shop.x, y: 0, z: level.shop.z }, { color: '#7ff0d4' });
      shake.add(0.12 * settings.value.shake);
      view.flareShaper();
      offer.refreshShop(shopView());
      offer.pulse(i, true);
    },
    reroll() {
      if (!shop.reroll(dna)) return void (sfx.event('shopDeny'), view.denyShaper());
      sfx.event('cardAppear');
      offer.refreshShop(shopView());
    },
    close: closeShop,
  });
}

/** The pouch's side note: the Gene Shaper has something you can buy. */
const shaperHint = (): string => (!inTown() && level.shop && shop.slots.some((c) => !c.sold && dna.canAfford(shop.priceOf(c.item))) ? 'Gene Shaper: you can afford an upgrade' : '');

let shaperNear = false;
let shaperPadWas = false;
const readShaperPad = padReader();
/** Beside the machine: the E prompt (X on a pad), and E opens the Gene Shaper (the capture listener below keeps it from also firing the special). */
function shaperStep(at: { x: number; z: number }): void {
  const near = !!level.shop && !covered() && shaperInReach(level, at.x, at.z, store.content.tuning.dna.shop.reach);
  const x = readShaperPad().some((p) => p.buttons[2]);
  if (near && x && !shaperPadWas) openShop();
  shaperPadWas = x;
  if (near === shaperNear) return;
  shaperNear = near;
  prompt.set(near ? (inputDevice.value === 'pad' ? 'X: Gene Shaper' : 'E: Gene Shaper') : null);
}
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyE' || e.repeat || !shaperNear || offer.open) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  openShop();
}, { capture: true });

function closeShop(): void {
  offer.hideShop();
  if (boughtNow) playAdaptMoment(boughtNow.def, boughtNow.rankUp);
  boughtNow = null;
}

/** The beat after a pick: slow-mo, the part grows in (or pulses on a rank-up), a ring burst, a chime, no damage (data/tuning/adapt.json). */
function playAdaptMoment(def: AdaptationDef, rankUp: boolean): void {
  const t = store.content.tuning.adapt;
  const risky = def.risk === 'risky';
  const base = def.look?.[0]?.color ?? t.fallbackColor;
  const color = risky ? '#' + new THREE.Color(base).lerp(new THREE.Color(t.risky.color), t.risky.mix).getHexString() : base;
  adapting.start();
  cellLook.play(def.id, rankUp ? 'pulse' : 'grow', () => store.content.tuning.adapt);
  fx.adaptBurst(player.ch, color, t.ring);
  sfx.event(risky ? t.risky.sfx : t.sfx);
}

// --- Characters ---------------------------------------------------------
interface Actor extends Body {
  view: THREE.Group;
  shadow: THREE.Mesh;
  /** undoes `despawn` (a dead player comes back on restart) */
  revive(): void;
  /** the body colour, for off-screen arrows */
  color: string;
  /** a Fever elite: the colour of its aura */
  elite?: string;
  anim: Animator;
  /** skeletal clips, for a GLB that carries them (tuning/clips.json) */
  clips?: ClipPlayer;
  /** the weapon in the hand, for a GLB with a `handBone` */
  held?: HeldWeapon;
  moveSpeed: number;
  /** the pooled body this actor wears (everything but the character); it goes back to the pool when the actor is removed */
  look: Look;
  /** the body breathes (`model.pulse`): called every frame with the clock */
  breathe?: (t: number) => void;
  /** the die skill has finished: a germ in this state is swept out of `actors` */
  gone: boolean;
}
const actors: Actor[] = [];
let frameNo = 0;

/** each spawn's body noise differs */
let modelSeed = 1;

/** A boss's adds drop dead with it: that is not a kill and leaves no DNA. */
const endedWithBoss = (killer: Character | null): boolean => killer !== null && killer === bossActor?.ch;

/** the boss of this run once its chamber has sealed (null before, and after a restart) */
let bossActor: Actor | null = null;
/** which phase the boss is in (index into its phases): the music lifts when it changes */
let bossPhase = 0;

/** What a character wears: the body, its soft body and clips, the contact shadow. Built once and reused (see `lookPool`); the character itself is cheap and built per spawn. */
interface Look extends Pooled {
  view: THREE.Group;
  body3d: THREE.Group;
  cell: THREE.Object3D;
  cellMat: THREE.MeshStandardMaterial;
  shadow: THREE.Mesh;
  anim: Animator;
  clips?: ClipPlayer;
  held?: HeldWeapon;
  /** materials back to how the build left them (a flash, a fade or a pop leaves marks) */
  restore(): void;
}

/** Idle looks, per character id (an elite is its own key: its size and tint are built in). */
const lookPool = new Pool<Look>(() => store.content.tuning.pool.keep);
store.onChange(() => lookPool.clear()); // a hot-reloaded model or tuning: the idle bodies are stale

const lookKey = (def: CharacterDef, elite: EliteSpec | null): string => (elite ? `${def.id}#${elite.size}/${elite.color}/${elite.mix}` : def.id);

/** Builds a look at body radius `r`: the one place a body, its soft body, clips and shadow are made. */
function buildLook(def: CharacterDef, r: number, elite: EliteSpec | null): Look {
  const view = new THREE.Group();
  // The hit squash scales this inner group (pivot at the feet), leaving `view` to swell/pop.
  const body3d = new THREE.Group();
  view.userData.squash = body3d;
  // Idle, lean, squash and stretch, attack tells and node wiggles (data/tuning/anim.json + model.anim).
  const anim = new Animator(view, body3d, () => store.content.tuning.anim, def.model?.anim, r, def.stats.moveSpeed, Math.random(), def.id);
  // Body + parts from the character's `model` data (game/render/Model.ts); each germ gets its own noise seed.
  const cell = buildBody(def.model ?? FALLBACK_MODEL, r, modelSeed++, body3d);
  if (elite) tintBody(cell, elite.color, elite.mix);
  const cellMat = primaryMaterial(cell);
  view.userData.color = def.model?.glb ? def.model.color : undefined; // GLB materials are textured: splats and gibs take the data colour
  anim.bindNodes();
  anim.bindJelly(cell);
  const ud = cell.userData as { clips?: THREE.AnimationClip[]; clipRoot?: THREE.Object3D; clipNames?: Record<string, string> };
  const clips = ud.clips && ud.clipRoot ? new ClipPlayer(ud.clipRoot, ud.clips, () => store.content.tuning.clips, ud.clipNames, def.model?.glb?.file) : undefined;
  const held = ud.clipRoot && def.model?.glb?.handBone ? new HeldWeapon(ud.clipRoot, def.model.glb.handBone) : undefined;
  const shadow = env.contactShadow(r);
  const restore = snapshotMaterials(view);
  return {
    key: lookKey(def, elite),
    view,
    body3d,
    cell,
    cellMat,
    shadow,
    anim,
    clips,
    held,
    restore,
    dispose() {
      clips?.dispose();
      disposeBody(view);
      shadow.geometry.dispose();
    },
  };
}

/** A look as new, ready to wait in the pool. */
function resetLook(look: Look): void {
  look.restore();
  look.anim.reset(Math.random());
  look.clips?.reset();
  look.cell.scale.setScalar(1);
  look.view.scale.setScalar(1);
  look.body3d.scale.setScalar(1);
  look.view.visible = look.shadow.visible = false;
}

/** A pooled look of this character, or a new one (a pool miss costs what every spawn used to). */
function takeLook(def: CharacterDef, r: number, elite: EliteSpec | null): { look: Look; pooled: boolean } {
  const look = lookPool.take(lookKey(def, elite));
  if (look) return { look, pooled: true };
  lookPool.built();
  return { look: buildLook(def, r, elite), pooled: false };
}

function spawn(def: CharacterDef, input: InputComponent, at: THREE.Vector3, elite: EliteSpec | null = null): Actor {
  const t0 = performance.now();
  const body = spawnCharacter(def, store, registry, input, world, at, combat);
  if (elite) {
    // a Fever elite: a bigger body (collision too), tinted before the fx bind so hit flashes fall back to the tint
    body.rb.stats.radius *= elite.size;
    body.rb.stats.height *= elite.size;
  }
  const r = body.rb.radius;
  const { look, pooled } = takeLook(def, r, elite);
  const { view, shadow, anim, clips, held, cell, cellMat } = look;
  view.position.copy(body.rb.position); // where the spawn effects (the emerge ring and dust) are drawn: a pooled body still holds its last spot
  combatRoot.add(view);
  fx.bind(body.ch, view);
  if (def.team !== 'player' && !def.tags.includes('dummy')) {
    // deeper legs of a chained run: tougher germs that hit harder, a tougher boss
    const boss = def.tags.includes('boss');
    const d = depthNow();
    const [hpMul, dmgMul] = boss ? [d.bossHp, d.bossDamage] : [d.germHp * runFever.germHp * (elite?.hp ?? 1), d.germDamage * (elite?.damage ?? 1)];
    const hp = body.ch.get(HealthComponent);
    if (hpMul !== 1) hp.scaleMax(hpMul);
    hp.damageMul = dmgMul;
  }
  if (def.team !== 'player' && !def.tags.includes('boss') && !def.tags.includes('dummy')) {
    fx.play('emerge', body.ch, {});
    sfx.play(def.voice.spawn ?? 'spawn'); // the voice is data: a brute rises heavier than a chaser
    if (elite) {
      // a Fever elite announces itself: a growl under the spawn voice and a red ring
      sfx.play('elite_spawn');
      particles.emit('elite_spawn', { x: at.x, y: 0, z: at.z }, { color: elite.color, scale: elite.size });
    }
  }
  if (input instanceof AIInput) attachBrain(input, body.ch, def, combat, { content: () => store.content, extraPatterns: (bossId, phaseId) => bossExtras(runFever, bossId, phaseId) });

  combatRoot.add(shadow);
  view.visible = shadow.visible = true;

  const pulse = def.model?.pulse;
  const actor: Actor = {
    ...body,
    breathe: pulse && ((t) => {
      const s = Math.sin(t * pulse.hz * Math.PI * 2);
      cell.scale.setScalar(1 + pulse.amount * s);
      cellMat.emissiveIntensity = (pulse.glow ?? 0) * (0.5 + 0.5 * s);
    }),
    view,
    shadow,
    anim,
    clips: clips || undefined,
    held,
    moveSpeed: Math.max(0.5, def.stats.moveSpeed),
    look,
    color: def.model?.color ?? '#cccccc',
    elite: elite?.color,
    gone: false,
    revive() {
      actor.gone = false;
      actor.clips?.reset();
      combat.add(body.ch);
      fx.bind(body.ch, view);
      view.visible = shadow.visible = true;
    },
  };
  actors.push(actor);
  combat.add(body.ch);
  const spawnHint = hints.onSpawn(def.id);
  if (spawnHint) pendingHint = { ch: body.ch, hint: spawnHint };
  // The `die` reaction (data) plays first; despawn fires when it has finished.
  // Germs drop their `dna` where they die; the magnet pulls it to the player.
  dropOnDeath(dna, body.ch, def, () => body.rb.position, endedWithBoss);
  body.ch.events.on('death', (e) => {
    if (def.team === 'player') return void sfx.event('playerDeath');
    if (!endedWithBoss(e.source)) run.countKill();
    if (def.voice.death) sfx.play(def.voice.death);
    else sfx.event('kill');
  });
  // Every hit reads, whatever dealt it: flash, squash, sparks, number (skills add hitstop/shake on top).
  body.ch.events.on('damaged', (e) => {
    if (e.tags.includes('silent')) return;
    const quiet = e.tags.some((t) => t === 'dot' || t === 'self');
    const weight = hitWeight(store.content.tuning.hitfeel, e.amount, !body.ch.get(HealthComponent).alive);
    fx.hit(body.ch, { amount: e.amount, dir: e.dir, onPlayer: def.team === 'player', quiet, mul: e.mul, weight });
    if (!quiet) anim.hit(e.dir, body.mover.facingAngle, Math.min(1.6, 0.6 + e.amount / 25));
    if (e.source === player.ch && e.amount > 0 && def.team !== 'player' && !def.tags.includes('boss')) target.hit(body.ch, def.name ?? def.id, body.ch.get(HealthComponent)); // bosses have their own bar
    if ((e.mul ?? 1) < 1) sfx.event('resist');
    if (!quiet && def.voice.hurt && body.ch.get(HealthComponent).alive) sfx.play(def.voice.hurt);
    const hint = hints.onDamaged({ onPlayer: def.team === 'player', byPlayer: e.source === player.ch, mul: e.mul });
    if (hint) pendingHint = { ch: body.ch, hint };
  });
  if (def.team === 'player')
    // a jump or a fall ends in a thud (a slam has its own impact sound)
    body.ch.events.on('landed', (e) => {
      const slamming = (player.ac.current as SkillAction | null)?.def.tags.includes('slam');
      if (e.fallHeight >= 0.5 && !slamming) sfx.play('land', { volume: Math.min(1, 0.55 + e.fallHeight * 0.15) });
    });
  if (def.team === 'player')
    body.ch.events.on('damaged', (e) => {
      if (e.tags.includes('dot')) return;
      sfx.event('hurt');
      // The cell takes the hit with the same caps as every other hitstop; a self-inflicted cost (tag `self`) neither freezes nor flashes.
      if (e.tags.includes('self')) return;
      const feel = store.content.tuning.hitfeel;
      const weight = hitWeight(feel, e.amount, !body.ch.get(HealthComponent).alive);
      body.ch.find(HitstopComponent)?.freeze(playerHitstop(feel, weight));
      hurtFlash.pulse(feel.player.edge.color, Math.min(1, feel.player.edge.peak * weight), feel.player.edge.time);
    });
  body.ch.events.on('despawn', () => {
    actor.gone = true;
    combat.remove(body.ch);
    fx.unbind(body.ch);
    view.visible = shadow.visible = false;
  });
  perf.spawned(def.id, performance.now() - t0, pooled);
  return actor;
}

// A boss's `summon` effect calls its adds through here (the same spawn the chamber packs use).
combat.summoner = (who, x, z) => {
  const def = content.characters.get(who);
  return def ? spawn(def, new AIInput(), new THREE.Vector3(x, 0.5, z)).ch : null;
};

/** Takes a character out of the fight for good (sandbox clear/restart). Not for use mid-step: the tick loop iterates `actors`. */
function removeActor(a: Actor): void {
  actors.splice(actors.indexOf(a), 1);
  combat.remove(a.ch);
  fx.unbind(a.ch);
  combatRoot.remove(a.view, a.shadow);
  a.off();
  cooling.push(a.look);
  settleLooks();
}

/** Looks whose body an effect (a pop, a flash) is still writing to: they wait here, then go back to the pool. */
const cooling: Look[] = [];
function settleLooks(): void {
  for (let i = cooling.length - 1; i >= 0; i--) {
    const look = cooling[i]!;
    if (fx.busy(look.view)) continue;
    cooling.splice(i, 1);
    resetLook(look);
    lookPool.give(look);
  }
}

/** The player, a boss and the germs nearest the player cast shadows (data scene.json `renderer.shadowActors`); the rest keep their contact disc. */
function markActorShadows(): void {
  const cap = store.content.tuning.scene.renderer.shadowActors;
  const px = player.rb.position.x;
  const pz = player.rb.position.z;
  // a germ that already casts counts as a little nearer, so two germs at the edge of the cut don't trade places every pass
  const rank = (a: Actor) => Math.hypot(a.rb.position.x - px, a.rb.position.z - pz) - (a.view.userData.casting ? 1.5 : 0);
  const germs = actors.filter((a) => a !== player && !a.gone && !a.ch.tags.has('boss')).sort((a, b) => rank(a) - rank(b));
  const casters = new Set<Actor>(germs.slice(0, cap));
  for (const a of actors) {
    const on = a === player || a.ch.tags.has('boss') || casters.has(a);
    if (!on && a.view.userData.casting === false) continue;
    a.view.userData.casting = on;
    env.markShadows(a.view, on); // casters are re-marked each pass: parts added later (a held weapon) join in
  }
}

// Projectiles and rings are drawn straight from the sim lists: one mesh each, created on first sight, dropped when the sim drops them.
const transientViews = new Map<object, THREE.Object3D>();
function syncTransients(): void {
  const live = new Set<object>();
  const mesh = (key: object, make: () => THREE.Object3D) => {
    live.add(key);
    let m = transientViews.get(key);
    if (!m) transientViews.set(key, (m = make()));
    return m;
  };
  for (const p of combat.transients.projectiles) {
    const look = typeof p.def.look === 'string' ? store.content.tuning.weaponfx.looks[p.def.look] : undefined;
    const m = mesh(p, () => {
      // an effect with a `look` (arrow, harpoon) is drawn as that, pointing along its flight; the rest are glowing balls
      const made = look ? buildProjectile(look, p.color ?? '#ffffff') : new THREE.Mesh(new THREE.SphereGeometry(p.size, 12, 8), new THREE.MeshBasicMaterial({ color: p.color ?? '#ffffff' }));
      combatRoot.add(made);
      return made;
    });
    m.position.set(p.x, p.y, p.z);
    if (look) aimProjectile(m, look, p.dir);
    // a homing glob wobbles like jelly
    else m.scale.setScalar(p.homing > 0 ? 1 + 0.12 * Math.sin(p.age * 9) : 1);
  }
  for (const r of combat.transients.rings) {
    if (r.delay > 0) continue;
    const m = mesh(r, () => {
      const color = r.color ?? '#ffffff';
      const flat = new THREE.Mesh(
        new THREE.RingGeometry(0.92, 1, 48),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
      );
      flat.rotation.x = -Math.PI / 2;
      if (r.height <= 0) {
        combatRoot.add(flat);
        return flat;
      }
      // a tall wave: a glowing open wall standing on the floor ring, so you can see exactly what you must dash through
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, 1, 56, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
      );
      wall.position.y = r.height / 2;
      const made = new THREE.Group();
      made.add(flat, wall);
      combatRoot.add(made);
      return made;
    });
    m.position.set(r.x, r.y + 0.08, r.z);
    const fade = 1 - r.front / r.radius;
    if (m instanceof THREE.Group) {
      const [flat, wall] = m.children as THREE.Mesh[];
      flat!.scale.setScalar(Math.max(0.01, r.front));
      wall!.scale.set(Math.max(0.01, r.front), r.height, Math.max(0.01, r.front));
      (flat!.material as THREE.MeshBasicMaterial).opacity = 0.9;
      (wall!.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.4 * fade;
    } else {
      m.scale.setScalar(Math.max(0.01, r.front));
      ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.7 * fade;
    }
  }
  for (const [key, m] of transientViews) {
    if (live.has(key)) continue;
    // a shot ends in a puff: where it hit, or where its range ran out
    const shot = key as { kind?: string; def?: { impactFx?: unknown }; range?: number; dir?: { x: number; z: number } };
    if (shot.kind === 'projectile') {
      const wf = store.content.tuning.weaponfx.impact;
      const spent = (shot.range ?? 1) <= 1e-6;
      const recipe = typeof shot.def?.impactFx === 'string' ? shot.def.impactFx : spent ? wf.minRecipe : wf.recipe;
      if (recipe) particles.emit(recipe, m.position, { dir: shot.dir });
    }
    combatRoot.remove(m);
    disposeProjectile(m);
    transientViews.delete(key);
  }
}

// Lobs (a shot in the air and the circle where it will land) and the puddles they leave.
const hazards = new Hazards(combatRoot, particles, (l) => l.ctx.ch.find(HealthComponent)?.team === 'player');

// DNA drops: glowing orbs tinted by the germ they came from, bobbing until the magnet takes them.
const dnaOrbs = new DnaOrbs(combatRoot, () => store.content.tuning.trails, () => store.content.tuning.interact);
dnaOrbs.onFx = (recipe, at, color) => particles.emit(recipe, at, { color });

// Ore: the pouch (pickups on the floor + what is carried), the pickups' look, and the HUD chips. The nodes' own view is per level (buildLevel).
const resourceDef = (id: string) => getMeta().resources.get(id);
const orePouch = new OrePouch(() => store.content.tuning.ore, resourceDef);
const oreDrops = new OreDrops(combatRoot, () => store.content.tuning.ore, (id) => resourceDef(id)?.color ?? '#cccccc');
oreDrops.onCollect = (_resource, at, color) => {
  const o = store.content.tuning.ore.pickup;
  particles.emit(o.collectFx, at, { color });
};
const orePouchHud = createOrePouchHud();
const oreInfo = (id: string) => {
  const d = resourceDef(id);
  return d ? { name: d.name, color: d.color } : undefined;
};

const ndc = new THREE.Vector2();
let cursorSeen = false;
renderer.domElement.addEventListener('mousemove', (e) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  cursorSeen = true;
});

const playerInput = new PlayerInput({
  element: renderer.domElement,
  cameraYaw: () => activeIso().yaw,
  cursorGround: () => (cursorSeen ? activeIso().groundPoint(ndc, player.rb.position.y) : null),
});
const player = spawn(content.characters.get('player')!, playerInput, new THREE.Vector3(level.playerSpawn.x, 0, level.playerSpawn.z));
iso.snapTo(player.rb.position);
debug.setPlayer(player.ch);

// Weapons (data/meta/weapons): one per run, picked only in the Armory (the save's loadout); the debug panel can swap it for testing.
// A pick rewrites the player's primary/secondary slots; DNA adaptations read the slots through the same def, so they apply to every weapon.
const playerLive = content.characters.get('player')!;
let playerBase = structuredClone(playerLive);
let weaponIndex = Math.max(0, WEAPONS.findIndex((w) => w.starter));
/** strikes landed per weapon this run: the recap names the one the run was fought with */
const weaponUses = new Map<string, number>();
const abilityBar = createAbilityBar();
/** the weapon slots and the ability bar are one piece of HUD: in a run, not in town or under a card */
const combatHud = {
  show: (v: boolean) => {
    abilityBar.show(v);
    targetBar.show(v);
    if (!v) target.clear();
  },
};
/** once a frame: the last-hit bar follows its germ, and sits right under the boss bar while there is one */
function targetHud(dt: number): void {
  syncMastery();
  target.step(dt);
  targetBar.setTop(bossBar.visible ? bossBar.bottom + 8 : null);
  targetBar.set(target.view());
}
/** the weapon whose mastery is laid over the player's skills ('' = none) */
let masteryOn = '';
/** The Armory's L3 perk of the weapon in the hands goes on (and off) the player's skills. Checked every frame, so a build, a pick or the debug panel all take effect. */
function syncMastery(): void {
  const weapon = WEAPONS[weaponIndex]!;
  const mastery = masteryOf(weapon, save.buildingLevel('armory'));
  const now = mastery ? weapon.id : '';
  if (now === masteryOn) return;
  masteryOn = now;
  player.ad.setSkillPatches(mastery?.skills ?? {});
}
const pickWeapon = (i: number, flourish = false) => {
  if (!WEAPONS[i]) return;
  const changed = i !== weaponIndex;
  weaponIndex = i;
  equip(playerLive, playerBase, WEAPONS[i]!);
  player.held?.set(WEAPONS[i]!.held);
  if (flourish && changed) {
    weaponFx.flourish(player.held, player.rb.position);
    player.clips?.cue('weapon_switch'); // the arm flicks with the weapon's own flourish
  }
  abilityBar.setWeapon(WEAPONS[i]!.hud);
};
pickWeapon(weaponIndex);
// Hot reload hands the def the file's slots again: put the weapon back in the hands.
store.onChange((c) => {
  playerBase = structuredClone(c.characters.get('player')!);
  equip(playerLive, playerBase, WEAPONS[weaponIndex]!);
  perkBase.moveSpeed = playerBase.stats.moveSpeed; // the plain numbers may have changed (hot reload, tune panel): the perk is applied over those
  perkBase.maxHp = playerBase.stats.maxHp;
  applyPerk(started && !inTown()); // the reload put the plain movement numbers back
});
const playerSlots = player.ch.get(SlotController);
// The Gym's perk (data/meta/perks): the one upgrade picked for the run, applied from the plain numbers when a run begins and taken off at home.
const perkBase = { maxHp: player.ch.get(HealthComponent).maxHp, moveSpeed: player.rb.stats.moveSpeed };
/** ?perk=<id> gives a run that skips the town (?autostart, ?debug) a perk without the Gym; a run from the town takes the saved pick */
const bootPerk = bootQuery.get('perk');
const perkOf = (): PerkDef | undefined => (bootPerk && !hub.on ? getMeta().perks.get(bootPerk) : save.perk());
const applyPerk = (on: boolean): void => {
  const b = perkBonuses(on ? perkOf() : undefined);
  applyBonuses({ health: player.ch.get(HealthComponent), stats: player.rb.stats, slots: playerSlots, dna, base: perkBase }, b);
};
const abilitySource: AbilitySource = {
  slot: (n) => player.ad.slot(n),
  cooldownLeft: (id) => playerSlots.cooldownLeft(id),
  held: (n) => player.input.held(n),
  action: () => (player.ac.current as SkillAction | null)?.id ?? null,
  charge: () => (player.ac.current as SkillAction | null)?.vars.charge ?? 0,
};
feed.attach(player.ch);
player.ch.events.on('chargeFull', () => fx.chargeFullPop(player.ch));

// You become what you eat: each adaptation owned grows a part on the cell (`look` in its data).
const playerBody = player.view.userData.squash as THREE.Object3D;
const cellLook = new CellLook(playerBody, player.rb.radius, primaryMaterial(playerBody.children[0]!));
const syncLook = () => cellLook.set(resolveLooks(player.ad.owned(), store.content.adaptations));
player.ch.events.on('adaptationChanged', syncLook);
store.onChange(syncLook);

// --- The level: chambers, corridors, doors, hazards, cysts, one germ pack per chamber ----------------------
const LOCK_SFX = 'waveStart';
let view: LevelView;
let oreView: OreView;
let runtime: LevelRuntime;
let packs = new Map<string, PackSpec>();
let fightNo = 0;
/** the chamber the player stands in, as the room beds hear it (null before the first chamber is entered: no bed) */
let soundRoom: { type: RoomType; palette: string } | null = null;
/** the boss a run fights when it did not come from the body map (?autostart, ?debug) */
const DEFAULT_BOSS = 'colony_colossus';

/** Builds everything of `level`: the meshes, the collision, the packs. Call `dropLevel` first when there is a level already. */
function buildLevel(keepPouch = false): void {
  const tune = store.content.tuning.level;
  env.setFloor(floorLayout(level, store.content.tuning.dressing));
  env.setMood(null, true);
  env.setLean(null, 0, true);
  view = new LevelView(level, tune, env, wantsLowFx(location.search, renderer), () => store.content.tuning.interact, store.content.tuning.dressing);
  view.onFx = levelFx;
  scene.add(view.group);
  oreView = new OreView(level.ore, () => store.content.tuning.ore, resourceDef);
  scene.add(oreView.group);
  // the next leg of a chain keeps the pouch (banked only at home); only what lay on the floor of the last level stays behind
  if (keepPouch) orePouch.clearFloor();
  else orePouch.reset();
  oreDrops.clear();
  orePouchHud.reset();
  if (keepPouch) orePouchHud.set(orePouch.carried, oreInfo);
  orePouchHud.show(true);
  runtime = new LevelRuntime(level, tune.door.lockInset);
  runtime.syncPhysics(world);
  packs = rollPacks(store.content.tuning.packs, level, rng(level.seed ^ hash('packs')), depthNow().extraPacks);
  fightNo = 0;
  iso.setRect(level.bounds);
  runtime.events.on('enter', ({ chamber, first }) => first && !run.over && startFight(chamber));
  // each room type leans the light (the boss chamber is darker and lit hot at the rim: scene.json atmosphere.moods), each tissue palette the fog
  runtime.events.on('enter', ({ chamber }) => (view.enter(chamber), (soundRoom = view.roomOf(chamber))));
  runtime.events.on('sealed', () => {
    // the boss chamber closes behind the player and the boss wakes: killing it is the win
    runtime.syncPhysics(world);
    view.setLocked((c) => runtime.isLocked(c));
    sfx.event(LOCK_SFX);
    if (!run.over) startBoss();
  });
  runtime.events.on('hazard', ({ hazard, damage }) => {
    const hp = player.ch.get(HealthComponent);
    const p = player.rb.position;
    const away = { x: p.x - hazard.x, z: p.z - hazard.z };
    const len = Math.hypot(away.x, away.z) || 1;
    // acid burns over time (no flinch, no stagger); a spike is a hit
    const acid = hazard.kind === 'acid';
    hp.damage(damage, { source: null, dir: { x: away.x / len, z: away.z / len }, tags: acid ? ['dot', 'hazard'] : ['hazard'] });
    if (acid) particles.emit('puddle_tick', { x: p.x, y: p.y + 0.2, z: p.z });
    else particles.emit('hit', { x: p.x, y: p.y + 0.3, z: p.z }, { color: store.content.tuning.level.hazard.spikes.tip });
  });
  runtime.events.on('ore', ({ node, index }) => {
    const ore = store.content.tuning.ore;
    const color = resourceDef(node.resource)?.color ?? '#cccccc';
    oreView.breakNode(index);
    runtime.syncPhysics(world); // the node stops being solid
    particles.emit(ore.breakFx, { x: node.x, y: node.size * 0.5, z: node.z }, { color });
    if (ore.breakSfx) sfx.play(ore.breakSfx);
    orePouch.breakNode(node);
  });
  runtime.events.on('chest', ({ chest, index, dna: orbs }) => {
    view.breakChest(index); // the sac swells, then bursts: `levelFx` plays the burst; the loot is thrown out after the swell
    runtime.syncPhysics(world);
    const color = store.content.tuning.level.chest.color;
    const swell = store.content.tuning.interact.chest.swell;
    for (let i = 0; i < orbs; i++) {
      const a = (i / orbs) * Math.PI * 2 + 0.5;
      dna.drop({ x: chest.x + Math.cos(a) * 1.1, y: 0.5, z: chest.z + Math.sin(a) * 1.1 }, 1, color);
      dnaOrbs.launch(dna.drops[dna.drops.length - 1]!, { x: chest.x, y: 0.6, z: chest.z }, swell);
    }
  });
}

/** What the level asks to be played: a cyst bursting, a door slamming or opening (data/tuning/interact.json). */
function levelFx(e: LevelFx): void {
  const it = store.content.tuning.interact;
  if (e.kind === 'chestBurst') {
    particles.emit(it.chest.burstFx, { x: e.x, y: e.y, z: e.z }, { color: store.content.tuning.level.chest.color });
    if (it.chest.burstSfx) sfx.play(it.chest.burstSfx);
    return;
  }
  // a doorway is a line: three bursts along it
  const alongZ = e.hz > e.hx;
  const half = alongZ ? e.hz : e.hx;
  for (const k of [-0.6, 0, 0.6]) {
    particles.emit(e.kind === 'doorClose' ? it.door.closeFx : it.door.openFx, { x: e.x + (alongZ ? 0 : k * half), y: 0.1, z: e.z + (alongZ ? k * half : 0) }, { color: e.color });
  }
  if (e.kind === 'doorClose' && it.door.closeSfx) sfx.play(it.door.closeSfx, { volume: 0.9 });
}

/** Takes the old level's meshes, walls and collision out of the world. */
function dropLevel(): void {
  soundRoom = null;
  runtime.removePhysics(world);
  view.dispose();
  oreView.dispose();
  env.disposeBoxes();
}

/** The boss chamber has sealed: the run's boss appears at the room's boss spot, its bar goes up, its death is the win. */
function startBoss(): void {
  const id = runInfo?.fightBoss ?? DEFAULT_BOSS;
  const def = content.characters.get(content.bosses.get(id)?.character ?? '');
  if (!def) return;
  const at = level.bossSpawn;
  const boss = (bossActor = spawn(def, new AIInput(), new THREE.Vector3(at.x, 0.5, at.z)));
  boss.clips?.cue('entrance'); // the chest-pound while it stands through its intro (data/bosses `intro`)
  director.startIntro(at.x, at.z, content.bosses.get(id)!.intro); // the view pans to it for the same seconds; any button skips
  bossPhase = 0;
  boss.ch.events.on('bossPhase', (b) => (bossPhase = b.phase));
  bossBar.track(boss.ch.events as BossEventSource, content.bosses.get(id)!.phases.slice(1).map((p) => p.hpBelow)); // Character events are loosely typed (an index signature); the boss ones are declared in game/ai/boss.ts
  banner.show(content.bosses.get(id)!.name.toUpperCase(), '#ff5566', { sub: 'BOSS', flash: true });
  boss.ch.events.on('death', () => {
    env.setMood(null);
    director.bossDefeated();
    director.punch('boss', settings.value.shake);
    if (run.over) return;
    run.win();
    chain.beat(runInfo?.incursion ?? null, runInfo?.boss ?? id);
    winAt = store.content.tuning.deathcard.winDelay;
  });
}

/** The player has walked into a fighting chamber: the doors close, the pack is ringed onto the floor. */
function startFight(chamber: Chamber): void {
  const pack = packs.get(chamber.id);
  if (!pack || runtime.isCleared(chamber.id)) return;
  runtime.lock(chamber.id);
  runtime.syncPhysics(world);
  view.setLocked((c) => runtime.isLocked(c));
  const at = player.rb.position;
  const slots = level.slots.filter((sl) => sl.chamber === chamber.id);
  const placed = placePack(pack.germs, slots, at, store.content.tuning.packs.minDist, (x, z) => levelFree(level, x, z, 1), Math.random);
  fight.start(chamber.id, placed, pack.hpMul);
}

/** The world half of a restart (the player's own reset is `resetPlayer`, called by `Run`): a new level, new fights. */
const resetWorld = () => {
  chain.reset(runInfo?.incursion ?? null);
  clearGerms();
  combat.transients.clear();
  hazards.clear();
  dna.reset();
  forgetRolled();
  feed.lines.length = 0;
  fight.reset();
  director.reset();
  winAt = -1;
  bossActor = null;
  bossPhase = 0;
  bossBar.detach();
  target.clear();
  hints.reset();
  pendingHint = null;
  weaponUses.clear();
  dropLevel();
  level = generateLevel(content.rooms, sizedTune(store.content.tuning.level, runInfo?.level), newSeed(), oreSpec());
  buildLevel();
  shop.restock(); // a new level, a new shelf
  starterDue = starterWanted();
  player.revive();
  player.rb.teleport(new THREE.Vector3(level.playerSpawn.x, 0, level.playerSpawn.z));
  player.rb.velocity.set(0, 0, 0);
  iso.snapTo(player.rb.position);
  deathScreen.hide();
  banner.hide();
};
/**
 * The world half of the next leg of a chained run (`Run.nextLeg`): a new level, new fights, a deeper depth. The player is NOT reset:
 * HP, adaptations, DNA progress, the weapon and the ore pouch all come along; only the floor of the last level stays behind.
 */
const resetLeg = () => {
  chain.next(runInfo?.incursion ?? chain.visited[chain.visited.length - 1] ?? '', runtime.fightCount);
  clearGerms();
  combat.transients.clear();
  hazards.clear();
  dna.drops.length = 0;
  feed.lines.length = 0;
  fight.reset();
  director.reset();
  winAt = -1;
  bossActor = null;
  bossPhase = 0;
  bossBar.detach();
  target.clear();
  hints.reset();
  pendingHint = null;
  dropLevel();
  level = generateLevel(content.rooms, sizedTune(store.content.tuning.level, runInfo?.level), newSeed(), oreSpec());
  buildLevel(true);
  shop.restock(); // a new level, a new shelf (the pouch and the build come along; no free pick on a later leg)
  player.ch.get(ActionController).forceEnd('interrupted');
  player.ch.find(StatusComponent)?.clear();
  player.rb.teleport(new THREE.Vector3(level.playerSpawn.x, 0, level.playerSpawn.z));
  player.rb.velocity.set(0, 0, 0);
  iso.snapTo(player.rb.position);
  banner.hide();
};
const run = new Run(player.ch, resetWorld, resetLeg);
const adapting = new AdaptMoment(player.ch, () => store.content.tuning.adapt);
run.onRestarted(() => {
  adapting.end();
  soundscape.reset();
});
run.onLeg(() => {
  adapting.end();
  soundscape.reset();
});
/** seconds until the win summary shows (the boss chamber has just closed); -1 = not winning */
let winAt = -1;

// Chamber fights (data/tuning/packs.json). Tells are rings on the floor; the germ appears when the tell runs out.
const germCount = () => actors.filter((a) => a !== player && !a.gone && a.ch.get(HealthComponent).alive).length;
const fight = new ChamberFight(() => store.content.tuning.packs.spawnTell, {
  spawn(id, x, z, hpMul) {
    const def = content.characters.get(id);
    if (!def) return;
    const a = spawn(def, new AIInput(), new THREE.Vector3(x, 0.5, z), rollElite(runFever, Math.random()));
    if (hpMul !== 1) a.ch.get(HealthComponent).scaleMax(hpMul);
    player.ch.events.emit('spawn', { target: a.ch, id });
  },
  alive: germCount,
  active: () => !run.over && !deathScreen.open,
  started: (_chamber, total) => {
    fightNo++;
    if (!offer.open) banner.show(`CHAMBER ${fightNo}`);
    sfx.event(LOCK_SFX);
    player.ch.events.emit('waveStart', { wave: fightNo, total });
  },
  cleared: (chamber) => {
    runtime.clear(chamber);
    runtime.syncPhysics(world);
    view.setLocked((c) => runtime.isLocked(c));
    run.chambers++;
    if (!offer.open) banner.show('CLEARED', '#6fd', { sub: 'DOORS OPEN', flash: true });
    sfx.event('waveClear');
    const door = store.content.tuning.sfx.town?.door; // the sting, then the doors
    if (door) sfx.play(door, { delay: 0.3, volume: 0.7 });
    player.ch.events.emit('cleared', { wave: fightNo });
    director.punch('clear', settings.value.shake); // the last germ's kill leans the view in
  },
});

// Spawn tells: a ring that shrinks onto the spot.
const tellViews = new Map<object, THREE.Mesh>();
const tellGeo = new THREE.RingGeometry(0.85, 1, 32);
/** one material for every ring: a wave makes a ring per germ, and a material per ring freed its shader when the wave was over */
const tellMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
function syncTells(): void {
  const total = store.content.tuning.packs.spawnTell;
  const live = new Set<object>(fight.pending);
  if (fight.pending.length) tellMat.color.set(store.content.tuning.tells.colors[store.content.tuning.tells.spawn.ring.tier] ?? '#ffb020');
  for (const p of fight.pending) {
    let m = tellViews.get(p);
    if (!m) {
      m = new THREE.Mesh(tellGeo, tellMat);
      m.rotation.x = -Math.PI / 2;
      combatRoot.add(m);
      tellViews.set(p, m);
    }
    m.position.set(p.x, 0.06, p.z);
    m.scale.setScalar(0.6 + 1.4 * Math.max(0, p.left / total));
  }
  for (const [key, m] of tellViews) {
    if (live.has(key)) continue;
    combatRoot.remove(m);
    tellViews.delete(key);
  }
}

/** The run HUD (bars, minimap, weapon slots, ability bar) as one piece: on in a run, off under the recap card. */
const runHud = (v: boolean): void => (meter.show(v), hpBar.show(v), combatHud.show(v), minimap.show(v));

/** The bloodstream card between two legs of a chained run is up (the sim waits under it). */
let bloodstream: BodyMap | null = null;
const closeBloodstream = (): void => {
  bloodstream?.destroy();
  bloodstream = null;
};
const depthText = (tpl: string, depth: number): string => fill(tpl, { depth });
/** "Lung Infection · Alveoli · boss: Colony Colossus", and the depth once the chain is past its first leg. */
const feverTag = (): string => feverText(store.content.tuning.fever.tag, runFever.names, store.content.tuning.fever.sep);
/** the Gym perk this run was started with: "Vitality (+30 max HP)" */
const perkTag = (): string => {
  const p = perkOf();
  return p ? `${p.name} (${p.text})` : '';
};
const runTagText = (): string | null => {
  const site = runInfo ? `${runInfo.name} · boss: ${prettifyId(runInfo.boss)}${chain.depth > 1 ? ` · ${depthText(store.content.tuning.chain.depthTag, chain.depth)}` : ''}` : '';
  const parts = [site, runFever.on.length ? feverTag() : '', perkTag()].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
};

/** The boss is down and the win beat has played: the bloodstream opens, and the player picks the next site or goes home. */
function endLeg(): void {
  if (!player.ch.get(HealthComponent).alive) return showSummary(true); // died in the win beat: nothing to carry on with
  const t = store.content.tuning.chain;
  runHud(false);
  orePouchHud.show(false);
  banner.hide();
  save.rerollSites(); // every body part offers new sites for this leg
  // the same map as the town's, every body part open; its way out is "Return home" and its title says how deep the next leg goes
  const town = Object.create(save, { incursionOpen: { value: () => true } }) as Town;
  bloodstream = new BodyMap(town, startNextLeg, goHome, { title: t.mapTitle, sub: depthText(t.mapSub, chain.depth + 1), homeLabel: t.homeLabel });
  document.body.appendChild(bloodstream.root);
  sfx.event('uiClick');
}

/** A site was picked on the bloodstream card: the next leg starts there, one depth down. HP, build and the pouch come along. */
function startNextLeg(incursion: string, siteId: string): void {
  closeBloodstream();
  runInfo = runSetup(save, incursion, siteId);
  setBiomeTint(runInfo.tint);
  setFloaters(runInfo.floaters);
  run.nextLeg(); // resetLeg: a new level in the site, depth + 1
  runTag.set(runTagText());
  runHud(true);
  orePouchHud.show(true);
  playerInput.clearStartPress(); // the click that picked the site is not an attack
  banner.show(depthText(store.content.tuning.chain.depthBanner, chain.depth), '#6fd', { sub: runInfo.name.toUpperCase(), flash: true });
  sfx.event('waveClear');
}

/** "Return home" on the bloodstream card: the run ends as a win, the recap shows the whole chain and the town banks the pouch. */
function goHome(): void {
  closeBloodstream();
  showSummary(true);
}

/** The run summary: the death card, or the win card when the boss chamber was reached. */
function showSummary(won: boolean): void {
  if (hub.on) recordRun(won); // the town keeps the count and the best result, win or death
  const cfg = store.content.tuning.deathcard;
  const owned = player.ad.owned();
  turntable.set(resolveLooks(owned, store.content.adaptations));
  // the haul as the town will settle it (the same split `finishRun` made); a run that did not come from the map banks nothing, but shows the same numbers
  const haul = splitLoot(orePouch.carried, won, getMeta().config.keepOnDeath);
  const ore = Object.keys(orePouch.carried).map((id) => ({ id, name: resourceDef(id)?.name ?? id, color: resourceDef(id)?.color ?? '#cccccc', kept: haul.kept[id] ?? 0, lost: haul.lost[id] ?? 0 }));
  orePouchHud.show(false);
  const mostUsed = [...weaponUses].reduce<[string, number] | null>((a, b) => (!a || b[1] > a[1] ? b : a), null);
  runHud(false); // the recap owns the screen; Retry brings the run HUD back
  deathScreen.show(
    buildDeathCard(cfg, { time: run.time, won, chambers: run.chambers, totalChambers: chain.chambersBefore + runtime.fightCount, depth: chain.depth, kills: run.kills, dna: dna.collected, weapon: mostUsed?.[0] ?? WEAPONS[weaponIndex]?.name ?? null, ore }, owned, store.content.adaptations),
    {
      retryLabel: cfg.retryLabel,
      townLabel: cfg.townLabel,
      hintKb: cfg.hintKb,
      hintPad: cfg.hintPad,
      inputDelay: cfg.inputDelay,
      retry: () => (sfx.event('uiClick'), run.restart(), runSteps.reset(), runHud(true)),
      town: hub.on ? () => (sfx.event('uiClick'), goTown()) : undefined,
    },
  );
}
run.onDeath(() => showSummary(false));
buildLevel();

// A swing or an arrow that reaches a cyst chips it; three bursts it into DNA. Same for ore nodes.
type Reach = (at: { x: number; z: number; size: number }) => boolean;
/** Chip the cysts and ore nodes `reach` says were hit; true if it touched any standing one. */
const chipStructures = (reach: Reach): boolean => {
  let struck = false;
  const { hit } = runtime.hitChests(reach);
  for (const i of hit) {
    struck = true;
    const c = level.chests[i]!;
    if (!runtime.chests.intact(i)) continue; // the last hit is the burst's, not a chip
    view.hitChest(i);
    const { hitFx, hitSfx } = store.content.tuning.interact.chest;
    particles.emit(hitFx, { x: c.x, y: 0.7, z: c.z }, { color: store.content.tuning.level.chest.color });
    if (hitSfx) sfx.play(hitSfx);
  }
  const ore = store.content.tuning.ore;
  const oreHit = runtime.hitOre(reach);
  for (const i of oreHit.hit) {
    struck = true;
    const n = level.ore[i]!;
    if (!runtime.ore.intact(i)) continue; // the last hit is the break's, not a chip
    oreView.hit(i);
    particles.emit(ore.hitFx, { x: n.x, y: n.size * 0.55, z: n.z }, { color: resourceDef(n.resource)?.color ?? '#cccccc' });
    if (ore.hitSfx) sfx.play(ore.hitSfx);
  }
  return struck;
};
combat.onStrike = (strike) => {
  if (strike.owner !== player.ch || run.over) return;
  const used = WEAPONS[weaponIndex]?.name;
  if (used) weaponUses.set(used, (weaponUses.get(used) ?? 0) + 1);
  chipStructures((c) => inSector(strike.origin, strike.facing, strike.radius, strike.arc, c, c.size * 0.6));
};
// shots stop at the same wall boxes the bodies collide with
combat.walls = () => world.boxes;
combat.pillars = () => world.cylinders;
combat.arena = () => (runtime.sealed ? level.sealRect : null); // a boss's rock rain falls on the sealed chamber
// the player's arrows and other shots chip them too, and stop there
combat.onProjectile = (p) => {
  if (p.ctx.ch !== player.ch || run.over) return false;
  return chipStructures((c) => Math.hypot(c.x - p.x, c.z - p.z) <= c.size * 0.6 + p.size);
};
const clearGerms = () => {
  for (const a of actors.filter((x) => x !== player)) removeActor(a);
};
const sandboxSpawn = (id: string) => {
  const def = content.characters.get(id);
  if (!def) return;
  // The cursor's floor point if it is free floor; in front of the player otherwise (or if the mouse never entered the canvas).
  const hit = cursorSeen ? iso.groundPoint(ndc, 0) : null;
  const at = hit ?? new THREE.Vector3(player.rb.position.x, 0, player.rb.position.z + 3);
  const free = levelFree(level, at.x, at.z, 1);
  spawn(def, new AIInput(), free ? new THREE.Vector3(at.x, 0.5, at.z) : new THREE.Vector3(player.rb.position.x, 0.5, player.rb.position.z + 2));
};
debug.setSandbox({
  spawn: sandboxSpawn,
  clear: () => {
    clearGerms();
    fight.pending.length = 0;
  },
  restart: () => run.restart(),
  count: () => actors.length,
  weapons: { list: () => WEAPONS.map((w) => ({ id: w.id, name: w.name })), current: () => WEAPONS[weaponIndex]!.id, pick: (id) => pickWeapon(WEAPONS.findIndex((w) => w.id === id), true) },
});

// Exposed for the Playwright smoke test and the debug panel.
declare global {
  interface Window {
    __perf?: PerfProbe;
    /** the aim ring and the bow's aim line (e2e and the debug read-out) */
    __aim?: { ring: AimRing; preview: AimPreview };
    __game?: { player: { x: number; z: number }; actors: Actor[]; dna: DnaSystem; run: Run; chain: Chain; killPlayer(): void; playerView(): { visible: boolean; scale: number; opacity: number }; sfx: SfxEngine; hurtPlayer(amount: number, self?: boolean): void; hp(): number; holdPlayerTag(tag: string): () => void; grantPlayer(id: string): void; spawnGerm(id: string): void; applyStatus(index: number, status: string): void; statusOf(index: number): { names: string[]; stunned: boolean; stacks: number; speed: number } | null; env: Environment; particles: Particles; iso: IsoCamera; fight: ChamberFight; level(): { def: LevelDef; runtime: LevelRuntime; packs: Map<string, PackSpec>; dressing: readonly DressingSpot[] }; teleport(x: number, z: number): void; killGerms(): void; boss(): { hp: number; max: number; alive: boolean } | null; music(): { scene: string; tracks: Record<string, number>; beds: Record<string, number>; duck: number }; hurtBoss(amount: number): void; hurtGerm(index: number, amount: number): void; germ(index: number): { hp: number; max: number; damageMul: number } | null; owned(): string[]; nextSeed(seed: number): void; ore(): { nodes: LevelDef['ore']; intact(index: number): boolean; carried: Record<string, number>; onFloor: number; shown: number; bank(won: boolean): Record<string, number> }; dummy(): { x: number; z: number; hp: number; max: number } | null; weapon(): string; mastery(): string; equipWeapon(id: string): boolean };
  }
}
window.__game = {
  player: { x: player.rb.position.x, z: player.rb.position.z },
  actors,
  dna,
  run,
  chain,
  killPlayer: () => void player.ch.get(HealthComponent).damage(1e6, { source: null, dir: { x: 0, z: 0 }, tags: [] }),
  hurtPlayer: (amount, self = false) => void player.ch.get(HealthComponent).damage(amount, { source: null, dir: { x: 1, z: 0 }, tags: self ? ['self'] : [] }),
  hp: () => player.ch.get(HealthComponent).hp,
  holdPlayerTag: (tag) => player.ch.tags.add(tag),
  grantPlayer: (id) => void player.ad.grant(id),
  spawnGerm: sandboxSpawn,
  /** puts a debuff (data/tuning/statuses.json) on the actor at `index`, as if a player effect landed it (tests, ?debug) */
  applyStatus: (index, status) => {
    const a = actors[index];
    const data = store.content.tuning.statuses.statuses[status];
    if (!a || !data) return;
    const comp = a.ch.find(StatusComponent) ?? a.ch.add(new StatusComponent(combat));
    comp.apply(status, data.duration, data.dps, player.ch, 1, false, { tags: ['debug'], depth: 1 });
  },
  statusOf: (index) => {
    const a = actors[index];
    const comp = a?.ch.find(StatusComponent);
    return a && comp ? { names: comp.names(), stunned: comp.stunned, stacks: Math.max(0, ...comp.names().map((n) => comp.stacksOf(n))), speed: a.mover.speedMul } : null;
  },
  sfx,
  env,
  particles,
  iso,
  fight,
  level: () => ({ def: level, runtime, packs, dressing: view.dressing?.spots ?? [] }),
  /** puts the player somewhere (tests and the debug panel); the camera follows by itself */
  teleport: (x, z) => {
    player.rb.teleport(new THREE.Vector3(x, 0, z));
    player.rb.velocity.set(0, 0, 0);
  },
  /** the boss's health and phase, null while there is none (tests and the debug panel) */
  boss: () => (bossActor ? { hp: bossActor.ch.get(HealthComponent).hp, max: bossActor.ch.get(HealthComponent).maxHp, alive: bossActor.ch.get(HealthComponent).alive } : null),
  music: () => soundscape.status(),
  hurtBoss: (amount) => void bossActor?.ch.get(HealthComponent).damage(amount, { source: player.ch, dir: { x: 0, z: 1 }, tags: [] }),
  /** hits the germ at `actors[index]` (shots and tests) */
  owned: () => player.ad.owned().map((o) => o.id),
  germ: (index) => {
    const h = actors[index]?.ch.get(HealthComponent);
    return h ? { hp: h.hp, max: h.maxHp, damageMul: h.damageMul } : null;
  },
  hurtGerm: (index, amount) => void actors[index]?.ch.get(HealthComponent).damage(amount, { source: player.ch, dir: { x: 0, z: 1 }, tags: [] }),
  /** every germ dies at once (tests walk a run without fighting it) */
  killGerms: () => actors.filter((a) => a !== player).forEach((a) => void a.ch.get(HealthComponent).damage(1e6, { source: player.ch, dir: { x: 0, z: 1 }, tags: [] })),
  /** the next run's level (the one `restart` makes) */
  nextSeed: (seed) => void (forcedSeed = seed >>> 0),
  /** the run's ore: the nodes, which still stand, what the pouch holds, the pickups on the floor (and drawn) */
  ore: () => ({ nodes: level.ore, intact: (i) => runtime.ore.intact(i), carried: orePouch.carried, onFloor: orePouch.drops.length, shown: oreDrops.count, bank: (won) => splitLoot(orePouch.carried, won, getMeta().config.keepOnDeath).kept }),
  /** the town's training dummy: where it stands and its health, null outside the town */
  weapon: () => WEAPONS[weaponIndex]!.id,
  /** the weapon whose Armory L3 mastery is on the player's skills ('' = none) */
  mastery: () => masteryOn,
  /** what the Armory panel does: puts an unlocked weapon in the save's loadout and in the hands (tests start a run with one) */
  equipWeapon: (id) => {
    const i = WEAPONS.findIndex((w) => w.id === id);
    if (i < 0 || !save.equip('weapon', id)) return false;
    pickWeapon(i);
    return true;
  },
  dummy: () => {
    if (!dummy) return null;
    const h = dummy.actor.ch.get(HealthComponent);
    return { x: dummy.actor.rb.position.x, z: dummy.actor.rb.position.z, hp: h.hp, max: h.maxHp };
  },
  playerView: () => {
    let opacity = 1; // the dimmest material: the i-frame blink dims the cell instead of hiding it
    player.view.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) opacity = Math.min(opacity, x.opacity);
    });
    return { visible: player.view.visible, scale: player.view.scale.x, opacity };
  },
};

const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = buildLabel(BUILD);

// --- Loop ---------------------------------------------------------------
const runSteps = new Footsteps();
const loop = new FixedLoop(configJson.fixedHz, (dt) => {
  for (const a of actors) stepCharacter(a.ch, dt);
  combat.step(dt);
  const at = player.rb.position;
  const php = player.ch.get(HealthComponent);
  const steps = store.content.tuning.sfx.footsteps;
  if (steps && php.alive && !run.over && runSteps.step(dt, at.x, at.z, player.rb.grounded, steps)) sfx.play(steps.sfx);
  if (lowHp.step(dt, php.hp, php.maxHp, php.alive)) sfx.event('heartbeat');
  const got = dna.step(dt, { x: at.x, y: at.y + 0.5, z: at.z });
  if (got > 0) {
    sfx.event('pickup');
    trails.land({ x: at.x, y: at.y + 0.5, z: at.z });
    fx.pickup({ x: at.x, y: at.y, z: at.z });
    meter.flash(store.content.tuning.trails.land);
    player.ch.events.emit('eat', { tags: ['dna'], amount: got, pos: { x: at.x, y: at.y, z: at.z } });
  }
  if (!run.over) {
    const ore = store.content.tuning.ore.pickup;
    const picked = orePouch.step(dt, { x: at.x, z: at.z });
    if (picked.length) {
      if (ore.collectSfx) sfx.play(ore.collectSfx);
      for (const p of picked) getTown().discover(p.resource); // first pickup of a kind puts it in the inventory
      orePouchHud.set(orePouch.carried, oreInfo);
      inventory.refresh();
    }
  }
  // The free pick of a new run opens once the world stands. The Gene Shaper opens on E (X on a pad) beside its machine.
  if (starterDue && !offer.open && !run.over) openStarter();
  shaperStep(at);
  run.step(dt);
  if (!run.over) {
    runtime.track(at.x, at.z);
    minimap.update(level, minimapRooms(level, runtime.minimapState(), params.has('debug')));
    // an airborne cell clears the floor hazards
    if (php.alive && at.y < store.content.tuning.level.hazard.reach) runtime.stepHazards(dt, [{ id: 'player', x: at.x, z: at.z, radius: player.rb.radius * 0.7 }]);
  }
  fight.update(dt);
  if (winAt >= 0 && (winAt -= dt) < 0) endLeg();
  for (const a of actors.filter((x) => x.gone && x !== player)) removeActor(a);
});

const hud = document.createElement('div');
hud.style.cssText =
  'position:fixed;left:8px;top:8px;font:12px/1.4 ui-monospace,monospace;color:#ddd;pointer-events:none;white-space:pre';
document.body.appendChild(hud);

// Title card: the sim waits for the first click / key / gamepad A. ?autostart (or ?debug) skips it for e2e and the debug panel.
hud.style.display = params.has('debug') ? 'block' : 'none'; // the developer read-out; the ~ panel has the same and more
let started = params.has('autostart') || params.has('debug') || params.has('town');
// First-run control prompts (src/ui/promptModel, data/tuning/prompts.json): each shows once, remembered in localStorage, reset in Settings.
const tips = new Prompts(() => store.content.tuning.prompts, (() => { try { return localStorage; } catch { return null; } })(), () => inputDevice.value);
const tipsView = createTips(tips, inputDevice);
// Pause menu and Settings (src/ui/menus): the title card opens Settings too; both keep their own keyboard / pad handling.
const menus = createMenus({
  settings,
  sound: (kind) => (kind === 'ok' ? sfx.event('uiClick') : void sfx.play('ui_click', { pitch: 1.5, volume: 0.35 })),
  hub: () => hub.on,
  inTown: () => inTown(),
  canPause: () => canPause(),
  onPause: (open) => {
    if (!open) playerInput.clearStartPress(); // the click / key that resumed is not an attack
  },
  restart: () => (run.restart(), runSteps.reset()),
  town: () => goTown(),
  onTitle: () => startOverlay?.open === true,
  resetTips: () => tips.reset(),
});
const pause = menus.pause;
const startOverlay = started
  ? null
  : createStartOverlay(matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window, inputDevice, () => store.content.tuning.prompts.controls, turntable, { openSettings: () => menus.settings.open(), blocked: () => menus.open });
if (startOverlay) turntable.set([]); // the title card shows the plain cell, turning
if (startOverlay) {
  meter.show(false); // no HP bar / DNA meter behind the title card
  hpBar.show(false);
  combatHud.show(false);
}
startOverlay?.show(() => {
  started = true;
  meter.show(!inTown());
  hpBar.show(!inTown());
  combatHud.show(!inTown() || scenes.active?.id === 'town'); // the town shows the cooldowns too (you fight the dummy there)
  minimap.show(!inTown());
  sfx.unlock();
  sfx.event('uiClick');
  playerInput.clearStartPress();
});

// --- Hub: town <-> run ----------------------------------------------------
// Boot lands in the town (src/scenes/TownScene); its gate starts a run (the loop above), a finished run returns to the town.
// ?autostart and ?debug skip the town and drop straight into a run, as before (e2e, sandbox, tuning).
const hub = { on: hubOn };
const save = getTown();
debug.setSave({ town: save, reset: resetSave });
{
  // the weapon the save went home with (the Armory's pick) is the one in the hands
  const saved = WEAPONS.findIndex((w) => w.id === save.loadout.weapon);
  if (saved >= 0 && saved !== weaponIndex) pickWeapon(saved);
}
debug.setAudio(() => ({ ...sfx.diag(), music: soundscape.status() }));
const audioReport = (): string =>
  sfx.report({ userAgent: navigator.userAgent, url: location.href, visibility: document.visibilityState, focused: document.hasFocus(), now: new Date() });
debug.setAudioReport(audioReport);
installAudioReportKey(audioReport); // F9: copy the audio report (works without ?debug)
const scenes = new SceneManager({ town: save }, createVeil(), (id) => id !== 'run' || charactersLoaded);
const panels = new PanelHost(save, {
  device: () => (inputDevice.value === 'pad' ? 'pad' : 'keyboard'),
  onBuy: (id, result) => {
    const build = store.content.tuning.interact.build;
    sfx.play(result.ok ? build.sfx : build.denySfx);
    if (result.ok) townScene.celebrate(id);
  },
  onEquip: (id) => pickWeapon(WEAPONS.findIndex((w) => w.id === id), true),
  fever: () => store.content.tuning.fever,
  onFever: () => sfx.event('uiClick'),
  onPerk: (perkId) => sfx.event(perkId ? 'perkPick' : 'uiClick'),
});
const prompt = createPrompt();
const townInput = new TownInput();
townInput.padInteract = 2; // X: A is the dash, as in a run
// --- Town sandbox: the run's own combat on the town floor ---------------------------------------------
// The same player, weapons, dash, hits, fx and sfx as a run (this file's sim), played on the town's floor with a training dummy to hit
// (src/scenes/townSandbox). The town scene hangs `combatRoot` in its own scene while it is up and gives it back when it goes.
let townSolidBoxes: AABB[] = [];
let townPillarList: Cylinder[] = [];
let dummy: { actor: Actor; keeper: DummyKeeper } | null = null;
const townPlayerAt = new THREE.Vector3();
/** the cursor aims through the camera on screen: the town's in the town, the run's otherwise */
const activeIso = (): IsoCamera => (inTown() ? townScene.cameraRig : iso);
function spawnDummy(): void {
  const def = content.characters.get('training_dummy');
  if (!def) return;
  const d = townLayout.dummy;
  const actor = spawn(def, new AIInput(), new THREE.Vector3(d.x, 0.5, d.z));
  const keeper = new DummyKeeper(d.resetAfter);
  const hp = actor.ch.get(HealthComponent);
  // a hit that would leave it nearly dead refills it at once; otherwise it refills after `resetAfter` s without a hit
  actor.ch.events.on('damaged', () => {
    if (keeper.hit(hp.hp, hp.maxHp)) hp.revive();
  });
  dummy = { actor, keeper };
}
const townCombat: TownCombat = {
  root: combatRoot,
  enter(at) {
    runtime.removePhysics(world); // the last level's walls are not the town's
    townSolidBoxes = townSolids().map((b) => world.add(b));
    townPillarList = townPillars().map((c) => world.addCylinder(c));
    world.keepIn = townKeepIn();
    clearGerms();
    combat.transients.clear();
    hazards.clear();
    dna.reset();
    starterDue = false;
    oreDrops.clear();
    if (player.gone) player.revive();
    resetPlayer(player.ch); // the town plays the plain weapon: no adaptations or statuses left from a run
    if (started) combatHud.show(true); // cooldowns; the meter, minimap and HP bar stay hidden here
    player.rb.teleport(new THREE.Vector3(at.x, 0, at.z));
    player.rb.velocity.set(0, 0, 0);
    spawnDummy();
  },
  exit() {
    combatHud.show(false);
    world.boxes = world.boxes.filter((b) => !townSolidBoxes.includes(b));
    townSolidBoxes = [];
    world.cylinders = world.cylinders.filter((c) => !townPillarList.includes(c));
    townPillarList = [];
    world.keepIn = null;
    if (dummy) removeActor(dummy.actor);
    dummy = null;
    combat.transients.clear();
    hazards.clear();
    scene.add(combatRoot); // out of the town's scene, back under the run's
  },
  step(dt, active) {
    if (!active) return;
    for (const a of actors) stepCharacter(a.ch, dt);
    combat.step(dt);
    if (dummy?.keeper.step(dt)) dummy.actor.ch.get(HealthComponent).revive();
  },
  frame(alpha, dt, cam) {
    const now = performance.now();
    poseActors(alpha, dt, now);
    playerFx(dt, false, cam.camera);
    shake.update(dt, cam.shakeOffset);
    cellLook.update(dt);
    tickFlashes(dt);
    effectsView(dt, now / 1000, cam.camera);
    abilityBar.update(abilitySource, dt);
    targetHud(dt);
    dnaOrbs.sync(dna.drops, now / 1000, player.rb.position);
    townPlayerAt.lerpVectors(player.rb.prevPosition, player.rb.position, alpha);
    return { x: townPlayerAt.x, z: townPlayerAt.z };
  },
  position: () => ({ x: player.rb.position.x, z: player.rb.position.z }),
  teleport(x, z) {
    player.rb.teleport(new THREE.Vector3(x, 0, z));
    player.rb.velocity.set(0, 0, 0);
  },
  casters: () => (dummy ? [player.view, dummy.actor.view] : [player.view]),
};

const townScene = new TownScene({
  renderer,
  sceneTuning: () => store.content.tuning.scene,
  camera: cameraJson, // the town's own distance and follow are in town.layout.json `camera`
  lowfx: wantsLowFx(location.search, renderer),
  player: { model: playerDef.model ?? FALLBACK_MODEL, radius: playerDef.model?.radius ?? 0.6 },
  clips: () => store.content.tuning.clips,
  weapon: () => WEAPONS[weaponIndex]?.held,
  input: townInput,
  prompt: (text) => prompt.set(text && inputDevice.value === 'pad' ? text.replace(/^E:/, 'X:') : text), // the pad's X is the town's E (A dashes, as in a run)
  blocked: () => panels.open || inventory.open,
  interact: () => store.content.tuning.interact,
  particles: particleTuning,
  combat: townCombat,
});
const townSteps = new Footsteps();
/** the pad the town player stood on last tick (a sound plays when it changes to a new one) */
let lastPad: string | null = null;
const townLoop = new HubLoop(configJson.fixedHz, (dt) => {
  scenes.update(dt);
  if (scenes.active?.id !== 'town') return void (lastPad = null, townSteps.reset());
  const { sfx: cfg } = store.content.tuning;
  const at = townScene.position;
  if (cfg.footsteps && townSteps.step(dt, at.x, at.z, true, cfg.footsteps)) sfx.play(cfg.footsteps.sfx);
  const pad = townScene.near;
  if (pad && pad !== lastPad && cfg.town) sfx.play(cfg.town.pad);
  lastPad = pad;
});
/** town or body map: anything but the run. The arena sim and its HUD stay frozen/hidden. */
/** Which music plays: the town theme on the title card, in the town and on the map; a run's own; the boss's; or the sting of a run that just ended. */
const musicScene = (): MusicScene => {
  if (!started || inTown()) return 'town';
  if (run.state === 'won') return 'won';
  if (run.over || deathScreen.open) return 'dead';
  return bossActor?.ch.get(HealthComponent).alive ? 'boss' : 'run';
};
const inTown = (): boolean => hub.on && scenes.active !== null && scenes.active.id !== 'run';
const runTag = createRunTag();
orePouch.yieldMul = runFever.ore;
runTag.set(runTagText());

/** The one entry point for "a run starts": a fresh world, the run HUD on. */
function beginRun(params: SceneParams = {}): void {
  runInfo = typeof params.incursion === 'string' ? runSetup(save, params.incursion, typeof params.site === 'string' ? params.site : undefined) : null;
  setBiomeTint(runInfo?.tint ?? null);
  setFloaters(runInfo?.floaters ?? null);
  runFever = feverScale(store.content.tuning.fever, save.feverOn(store.content.tuning.fever));
  orePouch.yieldMul = runFever.ore;
  applyPerk(true); // before the restart: it refills HP to the perk's max
  run.restart();
  runTag.set(runTagText());
  if (runFever.on.length) banner.show(store.content.tuning.fever.banner, '#ff6a3a', { sub: feverTag().toUpperCase(), flash: true });
  runSteps.reset();
  meter.show(true);
  hpBar.show(true);
  combatHud.show(true);
  minimap.show(true);
  orePouchHud.show(true);
}
/** The one exit for "a run is over": back to the hub with the run HUD off. Every return from a run rolls new run sites (the boot into the town does not: a reload keeps the saved ones). */
function goTown(rerollSites = true): void {
  if (rerollSites) save.rerollSites();
  applyPerk(false);
  runTag.set(null);
  deathScreen.hide();
  banner.hide();
  bossBar.detach(); // a death or a quit mid-fight leaves the boss tracked and its bar up
  bossActor = null;
  bossPhase = 0;
  meter.show(false);
  hpBar.show(false);
  combatHud.show(false); // also clears the last-hit target bar
  minimap.show(false);
  orePouchHud.show(false);
  systemsHud.toggle(false);
  edgeArrows.begin();
  edgeArrows.end();
  vignette.set(0, readability().lowHp.color);
  soundscape.update(0, { wave: 0, combat: false, playing: false, scene: 'town' });
  scenes.go('town');
}
/** A run ended: the town keeps the count and the best result (saved at once, so a reload on the death card loses nothing). */
function recordRun(won: boolean): void {
  const result = { kills: run.kills, seconds: run.time, depth: chain.depth };
  // a chain settles as one run: every leg's visit and boss, the whole pouch (a win keeps it all, a death half)
  if (runInfo) save.finishRun({ incursion: runInfo.incursion, won, loot: orePouch.carried, boss: runInfo.boss, beaten: chain.beaten, visited: chain.visited, ...result });
  else save.recordRun(result);
}
// While the town is up, each character is drawn once off screen (render/Warmup.ts), so the first room's germs don't compile shaders mid-fight.
// Not on a straight-into-a-run boot (?autostart, ?debug) or with ?nopreload: tests and the sandbox keep their frame timing.
let warmup: CharacterWarmup | null = null;
/** The basic materials a wave draws besides the bodies: the spawn ring, flashes, trails and smears, ghosts, stains, sprites. One of each look, drawn once in the town so the first wave compiles none of them. */
function warmVariants(): THREE.Object3D {
  const group = new THREE.Group();
  const quad = new THREE.PlaneGeometry(0.1, 0.1);
  const coloured = quad.clone().setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 3));
  const flat = { transparent: true, depthWrite: false } as const;
  const mats: [THREE.BufferGeometry, THREE.Material][] = [
    [quad, tellMat],
    [quad, new THREE.MeshBasicMaterial()],
    [quad, new THREE.MeshBasicMaterial({ ...flat })],
    [quad, new THREE.MeshBasicMaterial({ ...flat, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })],
    [coloured, new THREE.MeshBasicMaterial({ ...flat, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, vertexColors: true })],
    [quad, new THREE.MeshBasicMaterial({ ...flat, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })],
  ];
  for (const [geo, mat] of mats) group.add(new THREE.Mesh(geo, mat));
  const dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  dot.needsUpdate = true;
  group.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, ...flat })));
  return group;
}

/** looks being built for the pool by the warm-up, by their view */
const warming = new Map<THREE.Object3D, Look>();
let nextWarm = 0;
let warmed = false; // the last frame ran a warm step, so its length says nothing about the machine
let calmMs = 16; // smoothed length of the frames that did not
/** A step compiles shaders in one long frame. Only on a machine that is drawing the town at ~25 fps or better: on a slow one (software GL, a weak laptop) the stall would eat the town's input. */
function warmStep(now: number, frameDt: number): void {
  if (!warmed) calmMs += (frameDt * 1000 - calmMs) * 0.2;
  warmed = false;
  if (!deferCharacters || !charactersLoaded || now < nextWarm || calmMs > 40) return;
  warmup ??= new CharacterWarmup(
    {
      scene,
      render: () => {
        // The kill light lives in combatRoot, which the town hangs in its own scene: put it back under the run's for this draw, so the
        // warmed programs have the light count the run has (a program is keyed by it; without the light every germ compiles again at the first wave).
        const light = fx.killLight;
        const home = light?.parent ?? null;
        if (light && home !== scene) scene.add(light);
        env.render();
        if (light && home && home !== scene) home.add(light);
      },
      copies: (def) => store.content.tuning.pool.prewarm[def.id] ?? 1,
      variants: warmVariants,
      keep: (_def, body) => {
        const look = warming.get(body);
        if (!look) return false;
        warming.delete(body);
        resetLook(look);
        lookPool.give(look);
        return true;
      },
      // a character with a pool is warmed by building its pooled bodies (drawn once each, then idle in the pool); the rest are pinned
      build: (def) => {
        if (store.content.tuning.pool.prewarm[def.id]) {
          const look = buildLook(def, movementStats(def).radius, null);
          warming.set(look.view, look);
          return look.view;
        }
        const view = new THREE.Group();
        const squash = new THREE.Group();
        view.add(squash);
        const r = def.model?.radius ?? 0.5;
        const anim = new Animator(view, squash, () => store.content.tuning.anim, def.model?.anim, r, def.stats.moveSpeed, 0, def.id);
        anim.bindJelly(buildBody(def.model ?? FALLBACK_MODEL, r, 0, squash));
        return view;
      },
    },
    content.characters.values(),
  );
  if (warmup.done) return;
  warmup.step();
  warmed = true;
  nextWarm = now + 200; // one character, a pause: the town stays playable while the rest warm
}
scenes.register(townScene);
const mapScene = new MapScene();
scenes.register(mapScene);
scenes.register(new RunScene({ start: beginRun }));
townScene.interact.on('interact', (id) => {
  const town = store.content.tuning.sfx.town;
  if (id === 'gate' && town) sfx.play(town.door);
  else sfx.event('uiClick');
  if (id === 'gate') scenes.go('map');
  else panels.show(id);
});
addEventListener('resize', () => townScene.resize(innerWidth, innerHeight));
declare global {
  interface Window {
    __hub?: { scene(): string; town: typeof save; townScene: TownScene; mapScene: MapScene; run(): RunSetup | null; enabled: boolean };
  }
}
window.__hub = { scene: () => scenes.active?.id ?? '', town: save, townScene, mapScene, run: () => runInfo, enabled: hub.on };
if (hub.on) goTown(false);
else if (started) {
  minimap.show(true); // ?autostart / ?debug: straight into a run
  if (bootPerk) {
    applyPerk(true);
    player.ch.get(HealthComponent).revive();
    runTag.set(runTagText());
  }
  shop.restock();
  starterDue = starterWanted(); // (only with ?starter there)
}

// Pause: Esc / P / gamepad Start, and on its own when the tab loses focus. Not during the title card or a pick.
startOverlay?.setMuted(sfx.muted);
pause.setMuted(sfx.muted);
// N mutes (works on the cards and in a pause too).
addEventListener('keydown', (e) => {
  if (e.repeat || e.code !== 'KeyN' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
  const muted = sfx.toggleMute();
  startOverlay?.setMuted(muted);
  pause.setMuted(muted);
});
const canMap = (): boolean => canPause() && !inTown() && !pause.open && bloodstream === null;
const teleportBlocked = (): boolean =>
  !canTeleport({ germsAlive: germCount(), fighting: fight.fighting, locked: !!runtime.chamber && runtime.isLocked(runtime.chamber.id), bossFight: !!bossActor?.ch.get(HealthComponent).alive });
const closeMap = (): void => mapOverlay.hide();
function openMap(): void {
  const rooms = minimapRooms(level, runtime.minimapState(), params.has('debug'));
  mapOverlay.show(level, rooms, teleportTargets(rooms), teleportBlocked());
}
mapOverlay.onClose = closeMap;
mapOverlay.onPick = (id) => {
  const c = level.chambers.find((ch) => ch.id === id);
  if (!c || teleportBlocked()) return;
  closeMap();
  player.rb.teleport(new THREE.Vector3(c.cx, 0, c.cz));
  player.rb.velocity.set(0, 0, 0);
  iso.snapTo(player.rb.position);
  void sfx.play('ui_click', { pitch: 0.6, volume: 0.6 });
  const fadeEl = document.createElement('div');
  fadeEl.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0.8;z-index:59;pointer-events:none;transition:opacity .35s';
  document.body.appendChild(fadeEl);
  requestAnimationFrame(() => (fadeEl.style.opacity = '0'));
  setTimeout(() => fadeEl.remove(), 450);
};
// M opens the level map (a run only); M / Esc closes it. Esc is swallowed here so it does not open the pause too.
addEventListener(
  'keydown',
  (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    if (mapOverlay.open && (e.code === 'KeyM' || e.code === 'Escape')) {
      closeMap();
      e.stopImmediatePropagation();
      e.preventDefault();
    } else if (e.code === 'KeyM' && canMap()) openMap();
  },
  true,
);
const canPause = (): boolean => started && (!inTown() || scenes.active?.id === 'town') && !inventory.open && !offer.open && !run.over && !deathScreen.open;
addEventListener('keydown', (e) => {
  if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
  if (pause.open) pause.set(false);
  else if (canPause()) pause.set(true);
  e.preventDefault();
});
// ?autostart / ?debug runs (e2e, bots, tuning) skip the auto-pause: headless and side-by-side windows lose focus.
const autoPause = (): boolean => !params.has('autostart') && !params.has('debug') && !inTown() && canPause(); // the town only pauses on Esc / Start
addEventListener('blur', () => autoPause() && pause.set(true));
document.addEventListener('visibilitychange', () => document.hidden && autoPause() && pause.set(true));

const lerped = new THREE.Vector3();
const projected = new THREE.Vector3();
function updateReadability(t: number): void {
  const cfg = readability();
  vignette.set(lowHp.alpha, cfg.lowHp.color);

  // The cell blinks while it can't be hurt: it dims, never hides, and a hit flash keeps it solid (Fx.dim).
  const hp = player.ch.get(HealthComponent);
  const steady = cfg.iframes.steadyTags.some((tag) => player.ch.tags.has(tag));
  const blink = hp.alive && !player.gone && !steady && cfg.iframes.tags.some((tag) => player.ch.tags.has(tag)) && blinkHidden(t, cfg.iframes.blinkHz);
  fx.dim(player.ch, blink ? cfg.iframes.dimOpacity : 1);

  // An arrow at the screen edge for every living germ that is off camera; it pulses red during a wind-up.
  const o = cfg.offscreen;
  const [w, h] = [innerWidth, innerHeight];
  edgeArrows.begin();
  for (const a of actors) {
    if (a === player || a.gone || !a.ch.get(HealthComponent).alive) continue;
    projected.set(a.rb.position.x, a.rb.position.y + 0.5, a.rb.position.z).project(iso.camera);
    // behind the camera the projection mirrors; point away from it instead
    const k = projected.z > 1 ? -1 : 1;
    const m = edgeMark(((k * projected.x + 1) / 2) * w, ((1 - k * projected.y) / 2) * h, w, h, o.inset);
    if (!m) continue;
    const base = a.color;
    const winding = fx.isTelegraphing(a.ch);
    const pulse = winding ? alertPulse(t, o.alertPulseHz) : 0;
    edgeArrows.mark(m.x, m.y, m.angle, o.size, winding && pulse > 0.5 ? o.alertColor : base, o.opacity, winding ? 1 + 0.35 * pulse : 1);
  }
  edgeArrows.end();
}
/** Something is over the game (title, a menu, a card, a banner, the map), so a control prompt steps aside and its clock waits. */
// The inventory (I / Tab / pad Select): in the town and in a run, never over the title, a menu, a card, the map or a finished run. The sim waits while it is open.
// runLoot is the run's pouch (picked up, not banked yet); the ore nodes (R2) feed it. In the town it is banked already, so nothing shows.
const inventory = createInventory(save, {
  canOpen: () => started && !menus.open && !offer.open && !deathScreen.open && !banner.visible && !panels.open && !(hub.on && scenes.active?.id === 'map') && (inTown() || !run.over),
  runLoot: () => (inTown() ? {} : orePouch.carried),
  sound: (kind) => void sfx.play('ui_click', { pitch: kind === 'close' ? 1.2 : 1.5, volume: 0.35 }),
});
save.onChange(() => inventory.refresh());
const covered = (): boolean => !started || menus.open || inventory.open || offer.open || deathScreen.open || banner.visible || panels.open || (hub.on && scenes.active?.id === 'map') || (!inTown() && run.over);
const padInput = attachPromptInput((a) => tips.did(a), covered);
/** One rule for the mouse: hidden over the game while you play, back whenever a UI needs it (src/ui/cursorRule). The aim ring shows under the same rule, and while the knight lives. */
function updateAim(alpha: number): void {
  const needsMouse = uiNeedsMouse({
    title: !started,
    menu: menus.open,
    inventory: inventory.open,
    offer: offer.open,
    death: deathScreen.open,
    panel: panels.open,
    map: (hub.on && scenes.active?.id === 'map') || bloodstream !== null,
    recap: !inTown() && run.over,
    debug: debug.visible || !!window.__tune?.visible,
  });
  applyCursorRule(document.body, needsMouse);
  reticle.update(needsMouse);
  const p = player.rb;
  const x = p.prevPosition.x + (p.position.x - p.prevPosition.x) * alpha;
  const z = p.prevPosition.z + (p.position.z - p.prevPosition.z) * alpha;
  const alive = player.ch.get(HealthComponent).alive && !player.gone;
  const playing = !needsMouse && alive;
  const floor = inTown() ? 0 : world.surfaceBelow(lerped);
  aimRing.update(x, floor, z, playerInput.axis('aim'), playing);
  // While a charged shot is drawn: its lines, from the same numbers (mods, charge, wall sweep, fan) the arrow is loosed with.
  const action = player.ac.current as SkillAction | null;
  const effect = playing && action ? pendingProjectile(action.def, action.stateIndex) : null;
  if (!effect || !action) return aimPreview.hide();
  const f = player.ch.get(MoverComponent).facing;
  const targets = combat.enemiesOf(player.ch).map((c) => ({ x: c.get(RigidbodyComponent).position.x, z: c.get(RigidbodyComponent).position.z, r: c.get(RigidbodyComponent).radius }));
  const shot = player.ad.resolveEffect(effect, action.tags, action.vars);
  const lines = previewShots(shot, action.vars, { x, y: p.position.y, z }, { x: f.x, z: f.y }, combat.walls?.() ?? [], combat.pillars?.() ?? [], targets);
  aimPreview.update(lines, targets, floor);
}
const readOnboardPads = padReader();
function onboard(dt: number): void {
  const pads = readOnboardPads();
  inputDevice.poll(pads);
  padInput.poll(pads);
  const town = hub.on && scenes.active?.id === 'town';
  tips.update(dt, {
    scene: town ? 'town' : 'run',
    blocked: covered(),
    flags: { always: true, fighting: !town && fight.fighting, hasSpecial: !town && player.ad.slot('special') !== undefined, nearPad: town && townScene.near !== null },
  });
  tipsView.sync(covered());
}
/** The flat swing wedges fade out and go. */
function tickFlashes(dt: number): void {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const f = flashes[i]!;
    f.age += dt;
    const { holder } = f;
    const m = holder.children[0] as THREE.Mesh;
    const life = f.life ?? FLASH_TIME;
    (m.material as THREE.MeshBasicMaterial).opacity = FLASH_OPACITY * Math.max(0, 1 - f.age / life);
    if (f.age >= life) {
      combatRoot.remove(holder);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      flashes.splice(i, 1);
    }
  }
}

/** What draws the shots, rings, lobs and puddles the sim throws, and their trails, the swing smears and the spawn tells. */
function effectsView(dt: number, t: number, cam: THREE.Camera): void {
  syncTransients();
  hazards.sync(combat.transients.lobs, combat.transients.zones, dt, t);
  trails.track('projectile', [...combat.transients.projectiles, ...combat.transients.lobs], dt, cam);
  trails.update(dt);
  smear.update(dt);
  syncTells();
}

/** The player's weapon (trail, pose, glow, nocked arrows), charge ring and tips, then the fx and particle clocks. Call after `poseActors`; `cam` is the camera the weapon glints toward. */
function playerFx(dt: number, frozen: boolean, cam: THREE.Camera): void {
  const held = player.ac.current as SkillAction | null;
  fx.setCharge(player.ch, held?.vars.charge ?? 0);
  // after the clips have posed the hand: the weapon's trail, pose, glow and nocked arrows
  player.view.updateMatrixWorld(true);
  const face = player.mover.facing;
  weaponFx.update(frozen ? 0 : dt, {
    held: player.held,
    facing: { x: face.x, z: face.y },
    origin: { x: player.rb.position.x, z: player.rb.position.z },
    toCamera: viewDir.subVectors(cam.position, player.view.position).normalize(),
    skill: held?.state ? { token: held, id: held.id, def: held.def, state: held.state.name, progress: held.stateProgress, charge: typeof held.vars.charge === 'number' ? held.vars.charge : 0 } : null,
  });
  if (pendingHint && !banner.visible) {
    fx.hint(pendingHint.ch, pendingHint.hint.text, pendingHint.hint.color, pendingHint.hint.life, pendingHint.hint.size, pendingHint.hint.height);
    pendingHint = null;
  }
  fx.update(dt);
  settleLooks();
  for (const a of actors) if (a.elite && !a.gone && Math.random() < dt * 3) particles.emit('elite_aura', { x: a.view.position.x, y: a.view.position.y, z: a.view.position.z }, { color: a.elite, scale: a.rb.radius / 0.55 });
  for (const a of actors) if (!a.gone) statusLook.step(dt, { ch: a.ch, x: a.view.position.x, y: a.view.position.y, z: a.view.position.z, mid: a.rb.stats.height / 2 });
  particles.update(dt);
}

/** Every body from the sim: interpolated spot, squash, clips, contact shadow. `dt` is the (slowed) frame time. */
function poseActors(alpha: number, dt: number, now: number): void {
  for (const a of actors) {
    lerped.lerpVectors(a.rb.prevPosition, a.rb.position, alpha);
    a.view.position.copy(lerped);
    a.view.rotation.y = a.mover.facingAngle;
    a.breathe?.(now / 1000);
    const turn = a.ac.current as SkillAction | null;
    a.anim.update(a.gone ? 0 : dt, {
      facing: a.mover.facingAngle,
      vx: a.rb.velocity.x,
      vy: a.rb.velocity.y,
      vz: a.rb.velocity.z,
      grounded: a.rb.grounded,
      state: turn?.state ? { name: turn.state.name, anim: turn.state.anim, progress: turn.stateProgress } : null,
    });
    a.clips?.update(a.gone ? 0 : dt, {
      speed: Math.hypot(a.rb.velocity.x, a.rb.velocity.z) / a.moveSpeed,
      grounded: a.rb.grounded,
      skill: turn ? { id: turn.id, def: turn.def, token: turn } : null,
      state: turn?.state?.name ?? null,
    });
    const ground = world.surfaceBelow(lerped);
    a.shadow.position.set(lerped.x, ground + 0.02, lerped.z);
    a.shadow.scale.setScalar(Math.max(0.4, 1 - (lerped.y - ground) * 0.12));
  }
}

let last = performance.now();

function frame(now: number) {
  const frameDt = Math.min(0.25, (now - last) / 1000);
  last = now;
  sfx.tick(now / 1000); // keeps the audio alive: resumes a suspended context, replaces a stalled one
  const pausePicks = offer.open; // a card screen (the free pick, the Gene Shaper) holds the sim
  startOverlay?.pollPad();
  deathScreen.pollPad(now);
  menus.pollPad(now);
  inventory.poll(now);
  onboard(frameDt);
  if (hub.on) scenes.flush();
  if (inTown()) {
    // the hub: its own scene and camera; the arena sim below stays frozen
    const alpha = started ? townLoop.advance(frameDt) : 1;
    warmStep(now, frameDt);
    updateAim(alpha);
    perf.render(() => scenes.render(alpha, frameDt));
    programPin.step();
    if (startOverlay?.open) turntable.render(frameDt);
    soundscape.update(frameDt, { wave: 0, combat: false, playing: false, scene: 'town' }); // the town theme (title card, town, map)
    requestAnimationFrame(frame);
    return;
  }
  const frozen = pausePicks || !started || pause.open || inventory.open || mapOverlay.open || bloodstream !== null;
  const slow = adapting.timeScale(); // the adapt moment's slow-mo (real time keeps the shake, camera and part animations going)
  if (!frozen) adapting.step(frameDt);
  const alpha = frozen ? 1 : loop.advance(frameDt * slow);

  poseActors(alpha, frameDt * slow, now);

  lerped.lerpVectors(player.rb.prevPosition, player.rb.position, alpha);
  updateAim(alpha);
  playerFx(frameDt * slow, frozen, iso.camera);
  soundscape.update(frameDt, {
    wave: run.chambers + (fight.fighting ? 1 : 0),
    combat: germCount() > 0 || fight.pending.length > 0,
    playing: started && !run.over && !deathScreen.open,
    scene: musicScene(),
    bossPhase,
    room: soundRoom,
  });
  cellLook.update(frameDt);
  shake.update(frameDt, iso.shakeOffset); // real time: shake plays through hitstop
  // A fresh press of any action button skips the boss intro pan (held-over buttons do not).
  let pressed = false;
  for (const b of BUTTONS) {
    if (playerInput.held(b) && !buttonsHeld.has(b)) pressed = true;
    if (playerInput.held(b)) buttonsHeld.add(b);
    else buttonsHeld.delete(b);
  }
  if (pressed || run.over) director.skipIntro();
  const zone = chamberAt(level, lerped.x, lerped.z);
  const move = playerInput.axis('move');
  const aim = playerInput.axis('aim');
  const look = director.update(frozen ? 0 : frameDt, { x: lerped.x, z: lerped.z, move, aim, zone: zone && { id: zone.id, kind: zone.kind, cx: zone.cx, cz: zone.cz } });
  iso.zoom = look.zoom;
  iso.update(frameDt, lookAt.set(look.x, lerped.y, look.z), undefined, look.follow);
  const fade = cameraJson.wallFade;
  const occ = content.tuning.scene.occlusion;
  const toCam = iso.towardCamera;
  for (const w of view.fadeables) {
    const wall = fade && w.box.kind === 'wall' ? wallOpacity(w.box, lerped, toCam, fade) : 1;
    const target = Math.min(wall, occlusionOpacity(w.box, iso.camera.position, lerped, occ));
    fadeWall(w.mesh, target, frameDt, occ.sharpness);
  }
  view.update(now / 1000, frameDt);
  oreView.update(now / 1000, frameDt);
  tickFlashes(frameDt);
  updateReadability(now / 1000);
  effectsView(frameDt, now / 1000, iso.camera);
  dnaOrbs.sync(dna.drops, now / 1000, player.rb.position);
  oreDrops.sync(orePouch.drops, now / 1000, player.rb.position);
  trails.track('dna', dna.drops, frameDt, iso.camera);
  env.update(frameDt, lerped);
  if ((frameNo++ & 15) === 0) markActorShadows();
  perf.render(() => env.render());
  programPin.step();
  if (deathScreen.open || startOverlay?.open) turntable.render(frameDt);

  const g = window.__game!;
  g.player.x = player.rb.position.x;
  g.player.z = player.rb.position.z;

  const v = player.rb.velocity;
  const action = player.ac.current as SkillAction | null;
  hud.textContent =
    `WASD move · Space dash · mouse aim (gamepad works too)\n` +
    `speed ${Math.hypot(v.x, v.z).toFixed(1)}  vy ${v.y.toFixed(1)}  ${action ? `${action.id}:${action.state?.name ?? ''}` : ''}\n` +
    `tags ${player.ch.tags.list().join(' ')}\n` +
    `seed ${level.seed}  chamber ${runtime.chamber?.id ?? '-'}  fights ${run.chambers}/${runtime.fightCount}${runtime.chamber && runtime.isLocked(runtime.chamber.id) ? ' LOCKED' : ''}  germs ${germCount()}${fight.pending.length ? `  (+${fight.pending.length} incoming)` : ''}`;
  const hp = player.ch.get(HealthComponent);
  hpBar.set(hp.hp, hp.maxHp);
  abilityBar.update(abilitySource, frameDt);
  targetHud(frameDt);
  meter.set(dna.balance, shaperHint());
  systemsHud.render({
    action: action ? `${action.id}:${action.state?.name ?? ''}` : '',
    tags: player.ch.tags.list(),
    owned: player.ad.owned().map(({ id, rank }) => {
      const def = store.content.adaptations.get(id);
      return { name: def?.name ?? id, rank, maxRank: def?.rarity ? rank : def?.maxRank ?? rank, kind: def?.kind ?? '' };
    }),
    feed: feed.lines,
  });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  env.resize(innerWidth, innerHeight);
  iso.camera.aspect = innerWidth / innerHeight;
  iso.camera.updateProjectionMatrix();
});
