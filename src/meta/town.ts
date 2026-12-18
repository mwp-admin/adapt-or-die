// The town's rules: stash, buildings, Gym perk, blueprints, unlocks, loadout, run results.
// Pure state + methods (no DOM, no Three). Everything it decides comes from MetaContent (data/meta).
// UI and scenes call these methods and subscribe to `onChange`; they never edit `state` themselves.
import { Emitter } from '../core/events';
import type { MetaContent } from './loader';
import type { BlueprintDef, BonusStat, CostDef, PerkDef, ResourceDef, SaveDataT, SiteDef, UnlockKind, WeaponDef } from './schema';
import { SAVE_VERSION } from './schema';
import { MAX_SITES, rollSites, seededRng, seedOf } from './sites';

export type Loadout = SaveDataT['loadout'];
export type Bonuses = Record<BonusStat, number>;

/** What one perk adds to the stats (all 0 with none). */
export function perkBonuses(perk?: PerkDef): Bonuses {
  const out: Bonuses = { maxHp: 0, moveSpeed: 0, dashCharges: 0, attackSpeed: 0, dnaGain: 0, damageTaken: 0 };
  if (perk) out[perk.stat] += perk.amount;
  return out;
}

export type BuyResult =
  | { ok: true }
  | { ok: false; reason: 'unknown' | 'maxed' | 'locked' | 'notFound' | 'cantAfford'; missing?: CostDef };

/** 'hidden' = not found yet (not shown in the lab), 'found' = can be built, 'built' = in the DNA pool. */
export type BlueprintStatus = 'hidden' | 'found' | 'built';

export interface RunReport {
  incursion: string;
  won: boolean;
  /** how the run went, for the save's best-run record */
  kills?: number;
  seconds?: number;
  /** resources the player picked up during the run */
  loot: CostDef;
  /** blueprints picked up (elites, nodes). Kept even on death. The boss's own one is added by finishRun on a win. */
  blueprints?: string[];
  /** the boss that was fought; default is the one `bossFor(incursion)` rolled for this visit */
  boss?: string;
  /**
   * A chained run (the bloodstream): every boss beaten along the way, whatever the ending. They each drop their blueprint, and each
   * counts as a win of its body part. Without it a won run beat `boss` and a lost one beat nothing.
   */
  beaten?: { incursion: string; boss: string }[];
  /** the body part of every leg visited, in order (default: `incursion` once); each is a visit */
  visited?: string[];
  /** how deep the chain went (1 = a single leg) */
  depth?: number;
}

export interface RunReward {
  /** what went into the stash from the run's ore */
  kept: CostDef;
  /** the part of the run's ore a death left behind (nothing on a win) */
  lost: CostDef;
  /** building output (`produces`); no building uses it right now */
  produced: CostDef;
  /** blueprints found this run that were not found before (boss drops included) */
  blueprints: string[];
  /** everything added to the stash, summed */
  total: CostDef;
}

export interface Rng {
  (): number;
}

/** What a run's ore turns into: a win keeps all of it, a death keeps `keep` of each resource, rounded up (1 ore of 1 is kept). */
export function splitLoot(loot: CostDef, won: boolean, keep: number): { kept: CostDef; lost: CostDef } {
  const kept: CostDef = {};
  const lost: CostDef = {};
  for (const [r, n] of Object.entries(loot)) {
    const k = won ? n : Math.min(n, Math.ceil(n * keep));
    if (k > 0) kept[r] = k;
    if (n - k > 0) lost[r] = n - k;
  }
  return { kept, lost };
}

/** The building that sets the Fever (data/meta/buildings/heart.json). */
export const HEART = 'heart';
/** The part of the Fever data the town reads: which Heart level unlocks each switch. */
export interface FeverSwitches {
  switches: readonly { id: string; heartLevel: number }[];
}

export class Town {
  readonly changed = new Emitter<{ change: undefined }>();
  state: SaveDataT;

  constructor(readonly meta: MetaContent, state?: SaveDataT) {
    this.state = state ?? Town.freshState(meta);
  }

  static freshState(meta: MetaContent): SaveDataT {
    const c = meta.config;
    return {
      version: SAVE_VERSION,
      resources: { ...c.startResources },
      discovered: Object.keys(c.startResources),
      buildings: Object.fromEntries([...meta.buildings.keys()].map((id) => [id, 0])),
      blueprints: {},
      loadout: { ...c.startLoadout },
      flags: {},
      wins: {},
      runs: 0,
      visits: {},
      nextBoss: {},
      sites: {},
      siteSeed: 0,
      fever: {},
      best: { kills: 0, seconds: 0, depth: 0 },
    };
  }

  onChange(fn: () => void): () => void {
    return this.changed.on('change', fn);
  }
  private touch() {
    this.changed.emit('change', undefined);
  }

  // ---- stash -------------------------------------------------------------------------------------------------
  resource(id: string): number {
    return this.state.resources[id] ?? 0;
  }
  canAfford(cost: CostDef): boolean {
    return Object.keys(this.missing(cost)).length === 0;
  }
  /** What's still short for `cost` (empty when affordable). */
  missing(cost: CostDef): CostDef {
    const out: CostDef = {};
    for (const [r, n] of Object.entries(cost)) if (this.resource(r) < n) out[r] = n - this.resource(r);
    return out;
  }
  add(amounts: CostDef) {
    for (const [r, n] of Object.entries(amounts)) {
      if (!this.meta.resources.has(r)) throw new Error(`unknown resource "${r}"`);
      this.state.resources[r] = this.resource(r) + n;
      if (n > 0) this.markDiscovered(r);
    }
    this.touch();
  }
  /** Resources the player has ever held, in inventory order (data `order`, then id). Spent-down ones stay, at 0. */
  discoveredResources(): ResourceDef[] {
    return this.state.discovered
      .map((r) => this.meta.resources.get(r))
      .filter((r): r is ResourceDef => !!r)
      .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.id.localeCompare(b.id));
  }
  isDiscovered(id: string): boolean {
    return this.state.discovered.includes(id);
  }
  /** Marks a resource as found without giving any (a run pickup counts the moment it is collected). Ignores unknown ids. */
  discover(id: string) {
    if (this.meta.resources.has(id) && this.markDiscovered(id)) this.touch();
  }
  private markDiscovered(id: string): boolean {
    if (this.state.discovered.includes(id)) return false;
    this.state.discovered.push(id);
    return true;
  }
  private spend(cost: CostDef) {
    for (const [r, n] of Object.entries(cost)) this.state.resources[r] = this.resource(r) - n;
  }

  // ---- buildings ---------------------------------------------------------------------------------------------
  buildingLevel(id: string): number {
    return this.state.buildings[id] ?? 0;
  }
  maxBuildingLevel(id: string): number {
    return (this.meta.buildings.get(id)?.levels.length ?? 1) - 1;
  }
  /** The level the next purchase buys, or null when maxed. Panels show its cost/unlocks/text. */
  nextBuildingLevel(id: string) {
    const b = this.meta.buildings.get(id);
    const lvl = b?.levels[this.buildingLevel(id) + 1];
    return lvl ?? null;
  }
  /** The Fever switches the next run starts with: the saved ones the Heart has unlocked, in data order. */
  feverOn(tune: FeverSwitches): string[] {
    const heart = this.buildingLevel(HEART);
    return tune.switches.filter((s) => s.heartLevel <= heart && this.state.fever[s.id]).map((s) => s.id);
  }
  /** Switches one Fever switch on or off for the next run. A switch the Heart has not unlocked (or an unknown one) stays off. Returns what it ended up at. */
  setFever(tune: FeverSwitches, switchId: string, on: boolean): boolean {
    const sw = tune.switches.find((s) => s.id === switchId);
    const now = !!sw && sw.heartLevel <= this.buildingLevel(HEART) && on;
    if (sw && now !== !!this.state.fever[switchId]) {
      if (now) this.state.fever[switchId] = true;
      else delete this.state.fever[switchId];
      this.touch();
    }
    return now;
  }
  /** What the next level of a building still waits for (another building's level), or null when nothing does. `text` is "World Tree L1". */
  buildingRequirement(id: string): { building: string; level: number; text: string } | null {
    const req = this.nextBuildingLevel(id)?.requires;
    if (!req || this.meets(req)) return null;
    const [building, lvl] = req.split(':') as [string, string];
    return { building, level: Number(lvl), text: `${this.meta.buildings.get(building)?.name ?? building} L${lvl}` };
  }
  upgradeBuilding(id: string): BuyResult {
    const next = this.nextBuildingLevel(id);
    if (!this.meta.buildings.has(id)) return { ok: false, reason: 'unknown' };
    if (!next) return { ok: false, reason: 'maxed' };
    if (!this.meets(next.requires)) return { ok: false, reason: 'locked' };
    const missing = this.missing(next.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(next.cost);
    this.state.buildings[id] = this.buildingLevel(id) + 1;
    this.touch();
    return { ok: true };
  }

  // ---- requirements and unlocks ------------------------------------------------------------------------------
  /** "armory:1" is met when that building is at level 1 or higher. */
  meets(requirement: string | undefined): boolean {
    if (!requirement) return true;
    const [id, lvl] = requirement.split(':') as [string, string];
    return this.buildingLevel(id) >= Number(lvl);
  }
  /** Every unlock token currently held: start unlocks + all levels reached on every building. */
  unlocks(): Set<string> {
    const out = new Set<string>(this.meta.config.startUnlocks);
    for (const b of this.meta.buildings.values()) {
      for (let i = 0; i <= this.buildingLevel(b.id); i++) for (const u of b.levels[i]?.unlocks ?? []) out.add(u);
    }
    for (const w of this.meta.weapons.values()) if (w.starter) out.add(`weapon:${w.id}`);
    return out;
  }
  isUnlocked(kind: UnlockKind, id: string): boolean {
    return this.unlocks().has(`${kind}:${id}`);
  }
  unlockedIds(kind: UnlockKind): string[] {
    const p = `${kind}:`;
    return [...this.unlocks()].filter((u) => u.startsWith(p)).map((u) => u.slice(p.length));
  }

  // ---- perks (Gym) -------------------------------------------------------------------------------------
  /** Every Gym perk in panel order. */
  perks(): PerkDef[] {
    return [...this.meta.perks.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }
  /** A perk can be picked once the Gym level that offers it is built (and the World Tree level that Gym level needs, which is why it could be built). */
  perkOpen(id: string): boolean {
    const p = this.meta.perks.get(id);
    return !!p && this.meets(p.requires);
  }
  /** The perk the next run takes: the saved pick, as long as the Gym still offers it. */
  perk(): PerkDef | undefined {
    const id = this.state.loadout.perk;
    return id && this.perkOpen(id) ? this.meta.perks.get(id) : undefined;
  }
  /** Picks the perk for the next run (one at a time: it replaces the last pick); `null` clears it. False for an unknown or still locked perk. */
  pickPerk(id: string | null): boolean {
    if (id === null) delete this.state.loadout.perk;
    else if (this.perkOpen(id)) this.state.loadout.perk = id;
    else return false;
    this.touch();
    return true;
  }
  /** The picked perk as per-stat numbers (all 0 with none picked). The run adds these to the base stats. */
  bonuses(): Bonuses {
    return perkBonuses(this.perk());
  }

  // ---- blueprints (Lab) ---------------------------------------------------------------------------
  blueprintStatus(id: string): BlueprintStatus {
    const b = this.meta.blueprints.get(id);
    if (!b) return 'hidden';
    return b.starter ? 'built' : (this.state.blueprints[id] ?? 'hidden');
  }
  /** Every blueprint the lab panel lists: found or built, sorted by tier then name. Hidden ones are not shown. */
  blueprintList(): { def: BlueprintDef; status: 'found' | 'built'; locked: boolean }[] {
    return [...this.meta.blueprints.values()]
      .map((def) => ({ def, status: this.blueprintStatus(def.id) }))
      .filter((e): e is { def: BlueprintDef; status: 'found' | 'built' } => e.status !== 'hidden')
      .map((e) => ({ ...e, locked: !this.meets(e.def.requires) }))
      .sort((a, b) => a.def.tier - b.def.tier || a.def.name.localeCompare(b.def.name));
  }
  /** Mark a blueprint found (a drop). False when unknown or already found/built. Kept on death: it lives in the save. */
  findBlueprint(id: string): boolean {
    if (!this.meta.blueprints.has(id) || this.blueprintStatus(id) !== 'hidden') return false;
    this.state.blueprints[id] = 'found';
    this.touch();
    return true;
  }
  buildBlueprint(id: string): BuyResult {
    const b = this.meta.blueprints.get(id);
    if (!b) return { ok: false, reason: 'unknown' };
    const status = this.blueprintStatus(id);
    if (status === 'built') return { ok: false, reason: 'maxed' };
    if (status === 'hidden') return { ok: false, reason: 'notFound' };
    if (!this.meets(b.requires)) return { ok: false, reason: 'locked' };
    const missing = this.missing(b.cost);
    if (Object.keys(missing).length) return { ok: false, reason: 'cantAfford', missing };
    this.spend(b.cost);
    this.state.blueprints[id] = 'built';
    this.touch();
    return { ok: true };
  }
  private builtBlueprints(): BlueprintDef[] {
    return [...this.meta.blueprints.values()].filter((b) => this.blueprintStatus(b.id) === 'built');
  }
  /** Adaptation ids the run's DNA offer may draw from (starter pool + built blueprints). */
  adaptationPool(): string[] {
    return this.builtBlueprints().flatMap((b) => (b.adaptation ? [b.adaptation] : []));
  }
  /** Special skill ids a DNA pick may offer for the Q slot (built special blueprints). */
  specialPool(): string[] {
    return this.builtBlueprints().flatMap((b) => (b.special ? [b.special] : []));
  }
  /** A random blueprint that is not found yet (elite / node drop), lower tiers likelier. `tier` limits it to that tier. Null when nothing is left. */
  rollBlueprint(rng: Rng = Math.random, tier?: number): string | null {
    const left = [...this.meta.blueprints.values()].filter((b) => this.blueprintStatus(b.id) === 'hidden' && (tier === undefined || b.tier === tier));
    if (!left.length) return null;
    const weights = left.map((b) => 1 / b.tier);
    let r = rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < left.length; i++) {
      r -= weights[i]!;
      if (r < 0) return left[i]!.id;
    }
    return left[left.length - 1]!.id;
  }

  /** Sum of the `boosts[name]` of every building at its current level (levels are not cumulative). */
  boost(name: string): number {
    let out = 0;
    for (const b of this.meta.buildings.values()) out += b.levels[this.buildingLevel(b.id)]?.boosts[name] ?? 0;
    return out;
  }

  // ---- bosses (rolled per visit) ----------------------------------------------------------------------------
  /** Bosses of the incursion's pool that have a fight (config `implementedBosses`) and whose `requires` is met, in pool order. */
  unlockedBosses(incursion: string): string[] {
    return (this.meta.incursions.get(incursion)?.bosses ?? []).filter((b) => this.meta.config.implementedBosses.includes(b) && (this.meta.config.openWorld || this.meets(this.meta.bossMeta.get(b)?.requires)));
  }
  /**
   * The boss of this incursion's next visit. Rolled the first time it is asked (the body map card shows it before Go) and
   * kept in the save until the run is settled, so reopening the card never rerolls. A fresh visit 0 gets `firstBoss`.
   */
  bossFor(incursion: string, rng: Rng = Math.random): string | null {
    const inc = this.meta.incursions.get(incursion);
    if (!inc) return null;
    const pool = this.unlockedBosses(incursion);
    const kept = this.state.nextBoss[incursion];
    if (kept && pool.includes(kept)) return kept;
    const first = (this.state.visits[incursion] ?? 0) === 0 ? inc.firstBoss : undefined;
    const boss = first ?? pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
    if (!boss) return null;
    this.state.nextBoss[incursion] = boss;
    this.touch();
    return boss;
  }
  /** `bossFor` for views that only read (the incursion card): undefined when the incursion has no usable boss. */
  rolledBoss(incursion: string): string | undefined {
    return this.bossFor(incursion) ?? undefined;
  }
  /**
   * What a win against `boss` drops: its own blueprint, or one unfound blueprint of its tier. A tier boss falls back one tier
   * at a time when its tier has nothing left (or nothing yet), and drops nothing when no tier has (bosses drop no resources).
   */
  private bossDrop(boss: string, rng: Rng): string | null {
    const m = this.meta.bossMeta.get(boss);
    if (!m) return null;
    if (m.blueprint) return m.blueprint;
    if (!m.blueprintTier) return null;
    for (let tier = m.blueprintTier; tier >= 1; tier--) {
      const found = this.rollBlueprint(rng, tier);
      if (found) return found;
    }
    return null;
  }

  // ---- run sites (the zoomed body map) ----------------------------------------------------------------------
  /**
   * The sites of a body part: rolled the first time they are asked, then kept in the save until `rerollSites`, so reopening
   * the map or reloading shows the same ones. Every site carries its resources and its boss from the start (the card shows all of them).
   */
  sitesFor(incursion: string, rng: Rng = Math.random): SiteDef[] {
    const inc = this.meta.incursions.get(incursion);
    if (!inc) return [];
    const kept = this.state.sites[incursion];
    if (kept) return kept;
    if (!this.state.siteSeed) this.state.siteSeed = Math.floor(rng() * 0x7ffffffe) + 1;
    const first = (this.state.visits[incursion] ?? 0) === 0;
    const sites = rollSites(inc, this.unlockedBosses(incursion), MAX_SITES, seededRng(seedOf(incursion, this.state.siteSeed)), first);
    this.state.sites[incursion] = sites;
    this.touch();
    return sites;
  }
  site(id: string): SiteDef | undefined {
    for (const list of Object.values(this.state.sites)) {
      const s = list.find((x) => x.id === id);
      if (s) return s;
    }
    return undefined;
  }
  /** Back in town: every body part gets new sites (with a new seed) the next time its map is opened. */
  rerollSites(rng: Rng = Math.random) {
    this.state.sites = {};
    this.state.siteSeed = Math.floor(rng() * 0x7ffffffe) + 1;
    this.touch();
  }

  // ---- incursions --------------------------------------------------------------------------------------------
  /** An incursion is open when its requirement is met and, if a building level lists it, that level is reached. */
  incursionOpen(id: string): boolean {
    const inc = this.meta.incursions.get(id);
    if (!inc) return false;
    if (this.meta.config.openWorld) return true;
    if (!this.meets(inc.requires)) return false;
    const gated = [...this.meta.buildings.values()].some((b) => b.levels.some((l) => l.unlocks.includes(`incursion:${id}`)));
    return !gated || this.isUnlocked('incursion', id);
  }
  openIncursions(): string[] {
    // by threat so the body map and the pacing tests don't depend on file order
    return [...this.meta.incursions.values()]
      .filter((i) => this.incursionOpen(i.id))
      .sort((a, b) => a.threat - b.threat || a.id.localeCompare(b.id))
      .map((i) => i.id);
  }

  // ---- loadout -----------------------------------------------------------------------------------------------
  get loadout(): Readonly<Loadout> {
    return this.state.loadout;
  }
  /** The weapon owns its primary and secondary skills (see WeaponDef). Specials are not equipped: they come from DNA picks. */
  weapon(): WeaponDef {
    return this.meta.weapons.get(this.state.loadout.weapon)!;
  }
  /** Equip a weapon you have unlocked (a weapon is always equipped). */
  equip(slot: 'weapon', id: string): boolean {
    if (!this.isUnlocked(slot, id)) return false;
    this.state.loadout[slot] = id;
    this.touch();
    return true;
  }

  // ---- runs --------------------------------------------------------------------------------------------------
  /** Settle a finished run: win keeps all the ore + the boss's blueprint, death keeps `keepOnDeath` of each resource (rounded up) and all blueprints found. */
  finishRun(report: RunReport, rng: Rng = Math.random): RunReward {
    const inc = this.meta.incursions.get(report.incursion);
    if (!inc) throw new Error(`unknown incursion "${report.incursion}"`);
    const { kept, lost } = splitLoot(report.loot, report.won, this.meta.config.keepOnDeath);
    const produced = this.production();
    const bossId = report.boss ?? this.bossFor(inc.id, rng);
    const beaten = report.beaten ?? (report.won && bossId ? [{ incursion: inc.id, boss: bossId }] : []);
    const drops = beaten.flatMap((b) => this.bossDrop(b.boss, rng) ?? []);
    const total: CostDef = {};
    for (const part of [kept, produced]) for (const [r, n] of Object.entries(part)) total[r] = (total[r] ?? 0) + n;
    for (const [r, n] of Object.entries(total)) {
      this.state.resources[r] = this.resource(r) + n;
      if (n > 0) this.markDiscovered(r);
    }
    // everything picked up in the run was seen, kept or not
    for (const r of Object.keys(report.loot)) if (this.meta.resources.has(r)) this.markDiscovered(r);
    const blueprints = [...(report.blueprints ?? []), ...drops].filter((b, i, all) => all.indexOf(b) === i && this.findBlueprint(b));
    this.state.runs += 1;
    this.noteBest(report);
    for (const id of (report.visited ?? [inc.id]).filter((v) => this.meta.incursions.has(v))) {
      this.state.visits[id] = (this.state.visits[id] ?? 0) + 1;
      delete this.state.nextBoss[id];
    }
    for (const b of beaten.filter((x) => this.meta.incursions.has(x.incursion))) this.state.wins[b.incursion] = (this.state.wins[b.incursion] ?? 0) + 1;
    this.touch();
    return { kept, lost, produced, blueprints, total };
  }
  /** A run with no incursion (the prototype's open arena): counts the run and keeps the best result. No loot. */
  recordRun(result: { kills: number; seconds: number; depth?: number }) {
    this.state.runs += 1;
    this.noteBest(result);
    this.touch();
  }
  private noteBest(r: { kills?: number; seconds?: number; depth?: number }) {
    const best = this.state.best;
    best.depth = Math.max(best.depth, Math.floor(r.depth ?? 1));
    best.kills = Math.max(best.kills, Math.floor(r.kills ?? 0));
    best.seconds = Math.max(best.seconds, Math.floor(r.seconds ?? 0));
  }
  /** What the buildings pay out after a run, at their current levels. */
  production(): CostDef {
    const out: CostDef = {};
    for (const b of this.meta.buildings.values()) {
      const p = b.levels[this.buildingLevel(b.id)]?.produces;
      if (p) for (const [r, n] of Object.entries(p)) out[r] = (out[r] ?? 0) + n;
    }
    return out;
  }

  // ---- flags -------------------------------------------------------------------------------------------------
  flag(name: string): boolean {
    return this.state.flags[name] ?? false;
  }
  setFlag(name: string, value = true) {
    if (this.state.flags[name] === value) return;
    this.state.flags[name] = value;
    this.touch();
  }

  // ---- debug (kai's panel) -----------------------------------------------------------------------------------
  debugGive(amount = 100) {
    this.add(Object.fromEntries([...this.meta.resources.keys()].map((r) => [r, amount])));
  }
  debugUnlockAll() {
    for (const b of this.meta.buildings.values()) this.state.buildings[b.id] = b.levels.length - 1;
    for (const b of this.meta.blueprints.values()) this.state.blueprints[b.id] = 'built';
    this.touch();
  }
  /** Sets a resource count (floored, never below 0). Unknown ids are ignored. */
  debugSetResource(id: string, amount: number) {
    if (!this.meta.resources.has(id)) return;
    this.state.resources[id] = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
    if (this.state.resources[id] > 0) this.markDiscovered(id);
    this.touch();
  }
  /** Marks a resource found or not found (inventory shows found ones only). Unknown ids are ignored. */
  debugSetDiscovered(id: string, found: boolean) {
    if (!this.meta.resources.has(id)) return;
    if (found) this.markDiscovered(id);
    else this.state.discovered = this.state.discovered.filter((r) => r !== id);
    this.touch();
  }
  /** Every resource to the same count, with one save. */
  debugSetAllResources(amount: number) {
    const n = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
    for (const id of this.meta.resources.keys()) {
      this.state.resources[id] = n;
      if (n > 0) this.markDiscovered(id);
    }
    this.touch();
  }
  /** Sets a building's level, clamped to its levels (0 = ruined). Unknown ids are ignored. */
  debugSetBuilding(id: string, level: number) {
    if (!this.meta.buildings.has(id)) return;
    this.state.buildings[id] = Math.max(0, Math.min(this.maxBuildingLevel(id), Math.floor(Number.isFinite(level) ? level : 0)));
    this.touch();
  }
  debugReset() {
    this.state = Town.freshState(this.meta);
    this.touch();
  }
}

/** Roll a run's resource budget from an incursion's loot table (inclusive ranges). */
export function rollRunLoot(meta: MetaContent, incursionId: string, rng: Rng = Math.random): CostDef {
  const inc = meta.incursions.get(incursionId);
  if (!inc) throw new Error(`unknown incursion "${incursionId}"`);
  const out: CostDef = {};
  for (const [r, [lo, hi]] of Object.entries(inc.loot)) {
    const n = lo + Math.floor(rng() * (hi - lo + 1));
    if (n > 0) out[r] = n;
  }
  return out;
}

/** Split a loot budget into `slots` drops (germs, nodes): the sum is exactly the budget. Empty drops are `{}`. */
export function spreadLoot(budget: CostDef, slots: number, rng: Rng = Math.random): CostDef[] {
  const drops: CostDef[] = Array.from({ length: Math.max(0, slots) }, () => ({}));
  if (!drops.length) return drops;
  for (const [r, n] of Object.entries(budget)) {
    for (let i = 0; i < n; i++) {
      const d = drops[Math.min(drops.length - 1, Math.floor(rng() * drops.length))]!;
      d[r] = (d[r] ?? 0) + 1;
    }
  }
  return drops;
}
