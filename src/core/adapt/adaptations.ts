// The adaptation runtime for one character: owns adaptations (with ranks) and turns
// them into rewrites, binds, mods and procs. Scope rule: it only listens to its own
// character's event bus and only touches its own skills and effects, so a germ's
// projectile is never seen by the player's Mitosis.
import { Component, type Character } from '../character';
import { mergeExtends, type ContentStore } from '../content/loader';
import type { CharacterDef, EffectDef, ProcDef, Rarity, SkillDef, SlotDef, SlotName } from '../content/schema';
import { EVENTS } from '../content/schema';
import { effectTags, makeEffectContext, type GameEvent, type SpawnEffect, type Vec3 } from '../effects';
import { num, type Vars } from '../expr';
import type { Registry } from '../registry';
import { matchTags } from '../tags';
import { collectMods, modEffect, modValue, type ResolvedMod } from './mods';
import { powerOf, triggerChance } from './rarity';
import { resolveRank } from './rank';
import { buildSkill, buildSlot, type Owned } from './rewrite';

/** What procs need to know about the world. ivy implements it on top of her physics. */
export interface WorldQueries {
  position(ch: Character): Vec3;
  /** unit, horizontal */
  aim(ch: Character): Vec3;
  facing(ch: Character): Vec3;
  nearestEnemy(ch: Character, from: Vec3, exclude?: Character): { ch: Character; pos: Vec3 } | null;
  /** A living enemy within `range` of `from`, picked with `roll` (0..1); null when none is that close. */
  randomEnemy(ch: Character, from: Vec3, range: number, roll: number, exclude?: Character): { ch: Character; pos: Vec3 } | null;
}

export interface AdaptationsOptions {
  store: Pick<ContentStore, 'content' | 'onChange'>;
  def: CharacterDef;
  registry: Registry;
  world: WorldQueries;
  /** 0..1; injectable for tests */
  random?: () => number;
}

interface ProcRuntime {
  key: string;
  adaptation: string;
  rank: number;
  rarity?: Rarity;
  rule: ProcDef;
}
interface ProcState {
  seen: number;
  readyAt: number;
}

const EVENT_SET = new Set<string>(EVENTS);
/** events nested this deep inside one another (a proc's own event answered by a rule, answered by...) wait for the next frame */
const MAX_REENTRY = 32;

/** A proc that passed its rolls but found the frame's budget spent: it fires first thing next frame. */
interface QueuedFire {
  p: ProcRuntime;
  ev: GameEvent;
  depth: number;
  procTags: string[];
}

export class Adaptations extends Component {
  private ranks = new Map<string, number>();
  private skills = new Map<string, SkillDef>();
  /** skill id -> a partial skill laid over the file's (arrays by index, `{}` keeps an element): a weapon mastery, see `setSkillPatches` */
  private patches: Readonly<Record<string, unknown>> = {};
  private mods: ResolvedMod[] = [];
  private procs: ProcRuntime[] = [];
  private procState = new Map<string, ProcState>();
  private time = 0;
  private tickIn = 1;
  private depthGuard = 0;
  /** procs fired this frame (config.procBudget); the overflow waits here, oldest first, nothing is dropped */
  private firedThisFrame = 0;
  private queuedFires: QueuedFire[] = [];
  private queuedEvents: { type: string; payload: GameEvent }[] = [];
  private offs: (() => void)[] = [];

  constructor(private opts: AdaptationsOptions) {
    super();
    this.rebuild();
  }

  override onAdded(ch: Character): void {
    this.offs.push(ch.events.on('*', (type, payload) => this.onEvent(type, payload as GameEvent)));
    this.offs.push(this.opts.store.onChange(() => this.rebuild()));
  }

  override onRemoved(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  override update(dt: number): void {
    this.time += dt;
    this.firedThisFrame = 0;
    this.drainQueues();
    // `tick` once a second, for timed procs ("every 3 s": on tick, every 3). Only when someone listens.
    this.tickIn -= dt;
    if (this.tickIn <= 0) {
      this.tickIn += 1;
      if (this.procs.some((p) => p.rule.on === 'tick')) this.ch.events.emit('tick', { tags: ['tick'] });
    }
  }

  // ---- owning ----

  /** First grant = rank 1 (level 1); again = rank + 1, capped at maxRank. A shop upgrade (it has a rarity) has no cap. Returns the new rank. */
  grant(id: string): number {
    const def = this.opts.store.content.adaptations.get(id);
    if (!def) throw new Error(`adaptation "${id}" does not exist`);
    const next = (this.ranks.get(id) ?? 0) + 1;
    const rank = def.rarity ? next : Math.min(next, def.maxRank);
    this.ranks.set(id, rank);
    this.rebuild();
    this.ch.events.emit('adaptationChanged', { id, rank });
    return rank;
  }

  /** Removes it completely (debug toggle, curses). Skills and slots go back to what the rest says. */
  revoke(id: string): void {
    if (!this.ranks.delete(id)) return;
    for (const k of [...this.procState.keys()]) if (k.startsWith(`${id}#`)) this.procState.delete(k);
    this.rebuild();
    this.ch.events.emit('adaptationChanged', { id, rank: 0 });
  }

  /** Drops every adaptation (new run). Same events as revoking one by one. */
  clear(): void {
    for (const { id } of this.owned()) this.revoke(id);
    this.procState.clear();
  }

  rankOf(id: string): number {
    return this.ranks.get(id) ?? 0;
  }

  owned(): { id: string; rank: number }[] {
    return [...this.ranks].map(([id, rank]) => ({ id, rank }));
  }

  // ---- skills + slots (SkillSource) ----

  slot(name: SlotName): SlotDef | undefined {
    return buildSlot(name, this.opts.def.slots[name], this.ownedList());
  }

  /**
   * Lays partial skills over the files' (`extends` rules: objects by key, arrays by index) for everything cast from now on; `{}` takes them off.
   * The skill keeps its id, so its clips, sounds and tune entries stay. Adaptations apply on top.
   */
  setSkillPatches(patches: Readonly<Record<string, unknown>>): void {
    this.patches = patches;
    this.rebuild();
  }

  skill(id: string): SkillDef {
    const hit = this.skills.get(id);
    if (hit) return hit;
    const file = this.opts.store.content.skills.get(id);
    if (!file) throw new Error(`${this.opts.def.id}: skill "${id}" does not exist`);
    const base = id in this.patches ? (mergeExtends(file, this.patches[id]) as SkillDef) : file;
    const built = buildSkill(base, this.ownedList());
    this.skills.set(id, built);
    return built;
  }

  // ---- mods ----

  /** A character stat after mods whose `match` fits this character's tags. */
  stat(name: string, base: number): number {
    return modValue(this.mods, this.ch.tags.list(), name, base);
  }

  /**
   * The spawn pipeline: effects are modded (by tags) and then handed to the effect type.
   * Give this to SkillAction/SlotController as `spawn`; procs use it too.
   */
  readonly spawn: SpawnEffect = (def, ctx) => {
    const type = this.opts.registry.effects.get(def.type);
    if (!type) throw new Error(`effect type "${def.type}" is not registered`);
    type.spawn(ctx, modEffect(def, ctx.tags, ctx.vars, this.mods, type.defaults));
  };

  /** What `spawn` hands the effect type: `def` with its stats modded and its expressions read at `vars` (the bow's aim preview uses it, so it shows the real numbers). */
  resolveEffect(def: EffectDef, baseTags: readonly string[], vars: Vars): EffectDef {
    return modEffect(def, effectTags(def, baseTags), vars, this.mods, this.opts.registry.effects.get(def.type)?.defaults);
  }

  // ---- procs ----

  private onEvent(type: string, payload: GameEvent): void {
    if (this.depthGuard >= MAX_REENTRY) {
      this.queuedEvents.push({ type, payload });
      return;
    }
    this.depthGuard++;
    try {
      // The game emits cast/landed; jump, dash and land are derived so rules can name them.
      if (type === 'cast') {
        const tags = payload.tags ?? [];
        if (tags.includes('jump')) this.ch.events.emit('jump', { ...payload, tags });
        if (tags.includes('dash')) this.ch.events.emit('dash', { ...payload, tags });
      } else if (type === 'landed') {
        this.ch.events.emit('land', { ...payload, tags: ['land'] });
      }
      if (EVENT_SET.has(type)) this.runProcs(type, { ...payload, tags: payload.tags ?? [] });
    } finally {
      this.depthGuard--;
    }
  }

  private runProcs(type: string, ev: GameEvent): void {
    const depth = ev.depth ?? 0;
    const cfg = this.opts.store.content.config;
    for (const p of this.procs) {
      const r = p.rule;
      if (r.on !== type) continue;
      if (r.match && !matchTags(r.match, ev.tags)) continue;
      if (r.target && !(ev.target && matchTags(r.target, (t) => ev.target!.tags.has(t)))) continue;
      const vars = { rank: p.rank };
      if (r.min && !Object.entries(r.min).every(([k, v]) => typeof ev[k] === 'number' && (ev[k] as number) >= num(v, vars))) continue;
      const procTags = ['proc', p.adaptation, ...effectTags(r.spawn, [])];
      const state = this.stateOf(p.key);
      const cooldown = Math.max(0, modValue(this.mods, procTags, 'cooldown', r.cooldown === undefined ? 0 : num(r.cooldown, vars)));
      if (this.time < state.readyAt) continue;
      state.seen++;
      if (r.every && state.seen % r.every !== 0) continue;
      // a shop upgrade: the chance comes from its rarity and level, not from the rule
      const base = p.rarity ? triggerChance(this.opts.store.content.tuning.gen, p.rarity, p.rank) : r.chance === undefined ? 1 : num(r.chance, vars);
      const chance = Math.min(1, modValue(this.mods, procTags, 'chance', base) * cfg.procScale ** depth);
      const ok = (this.opts.random ?? Math.random)() < chance;
      // Every roll is reported (hit or miss) so the Systems HUD can show "Spore Shot 30% x".
      this.ch.events.emit('procRoll', { adaptation: p.adaptation, on: type, chance, ok, depth });
      if (!ok) continue;
      if (this.firedThisFrame >= cfg.procBudget) {
        // over the frame's budget: it still fires (and its cooldown starts now), a frame later
        this.queuedFires.push({ p, ev, depth, procTags });
        state.readyAt = this.time + cooldown;
        continue;
      }
      this.firedThisFrame++;
      if (this.fire(p, ev, depth, procTags)) state.readyAt = this.time + cooldown;
    }
  }

  /** Start of a frame: what the last frames could not afford, oldest first, up to the budget; the rest stays queued. */
  private drainQueues(): void {
    if (this.queuedEvents.length) {
      const events = this.queuedEvents;
      this.queuedEvents = [];
      for (const e of events) this.onEvent(e.type, e.payload);
    }
    if (!this.queuedFires.length) return;
    const budget = this.opts.store.content.config.procBudget;
    const fires = this.queuedFires;
    this.queuedFires = [];
    for (let i = 0; i < fires.length; i++) {
      if (this.firedThisFrame >= budget) {
        this.queuedFires = [...fires.slice(i), ...this.queuedFires];
        break;
      }
      this.firedThisFrame++;
      const q = fires[i]!;
      this.fire(q.p, q.ev, q.depth, q.procTags);
    }
  }

  private fire(p: ProcRuntime, ev: GameEvent, depth: number, procTags: string[]): boolean {
    const { world } = this.opts;
    const r = p.rule;
    const self = world.position(this.ch);
    // one random pick per proc, shared by `at`, `dir` and `to` (a bolt that starts and lands on the same germ)
    let picked: { pos: Vec3; target?: Character } | undefined;
    const random = () => (picked ??= this.randomTarget());
    let target = ev.target;
    let pos = r.at === 'target' ? (ev.target ? world.position(ev.target) : ev.pos ?? self) : r.at === 'event' ? ev.pos ?? self : self;
    if (r.at === 'randomEnemy') {
      pos = random().pos;
      target = random().target ?? target;
    }
    let dir: Vec3;
    switch (r.dir ?? 'aim') {
      case 'facing':
        dir = world.facing(this.ch);
        break;
      case 'event':
        dir = ev.dir ?? world.aim(this.ch);
        break;
      case 'nearestEnemy': {
        const e = world.nearestEnemy(this.ch, pos, ev.target);
        if (!e) return false; // nobody to send it to
        dir = unit({ x: e.pos.x - pos.x, y: 0, z: e.pos.z - pos.z }) ?? world.aim(this.ch);
        break;
      }
      case 'randomEnemy': {
        const to = random().pos;
        dir = unit({ x: to.x - pos.x, y: 0, z: to.z - pos.z }) ?? world.aim(this.ch);
        break;
      }
      default:
        dir = world.aim(this.ch);
    }
    let dest: Vec3 | undefined;
    if (r.to === 'target') dest = ev.target ? world.position(ev.target) : undefined;
    else if (r.to === 'event') dest = ev.pos;
    else if (r.to === 'nearestEnemy') dest = world.nearestEnemy(this.ch, pos, ev.target)?.pos;
    else if (r.to === 'randomEnemy') dest = random().pos;
    const effect = resolveRank(r.spawn, p.rank) as EffectDef;
    const init = { ch: this.ch, action: null, vars: { rank: p.rank }, baseTags: ['proc', p.adaptation], depth: depth + 1, origin: { pos, dir, target, ...(dest ? { dest } : {}) } };
    this.ch.events.emit('proc', { tags: procTags, depth: depth + 1, adaptation: p.adaptation, pos, dir, target });
    this.spawn(effect, makeEffectContext(init, effect, this.spawn));
    return true;
  }

  /** A random living enemy near the player (config.randomTarget.range), else a random point around the player. Draws from the same injectable random as chances. */
  private randomTarget(): { pos: Vec3; target?: Character } {
    const { range, pointMin, pointMax } = this.opts.store.content.config.randomTarget;
    const random = this.opts.random ?? Math.random;
    const self = this.opts.world.position(this.ch);
    const e = this.opts.world.randomEnemy(this.ch, self, range, random());
    if (e) return { pos: e.pos, target: e.ch };
    const angle = random() * Math.PI * 2;
    const dist = pointMin + (Math.max(pointMin, pointMax) - pointMin) * random();
    return { pos: { x: self.x + Math.sin(angle) * dist, y: self.y, z: self.z + Math.cos(angle) * dist } };
  }

  private stateOf(key: string): ProcState {
    let s = this.procState.get(key);
    if (!s) this.procState.set(key, (s = { seen: 0, readyAt: 0 }));
    return s;
  }

  // ---- rebuild ----

  private ownedList(): Owned[] {
    const out: Owned[] = [];
    for (const [id, rank] of this.ranks) {
      const def = this.opts.store.content.adaptations.get(id);
      if (def) out.push({ def, rank });
    }
    return out;
  }

  /** After grant/revoke/hot reload. Running actions keep their def; the next one is built fresh. */
  private rebuild(): void {
    const owned = this.ownedList();
    this.skills.clear();
    this.mods = collectMods(owned);
    const gen = this.opts.store.content.tuning.gen;
    // a shop upgrade hits harder with its rarity and level: one damage mod on everything its procs spawn (tagged with its id)
    for (const { def, rank } of owned) {
      if (def.rarity && def.rules.some((r) => 'proc' in r)) this.mods.push({ adaptation: def.id, match: [def.id, '!drawback'], add: {}, mul: { damage: powerOf(gen, def.rarity, rank) } });
    }
    this.procs = owned.flatMap(({ def, rank }) =>
      def.rules.flatMap((rule, i) => ('proc' in rule ? [{ key: `${def.id}#${i}`, adaptation: def.id, rank, ...(def.rarity && !rule.proc.spawn.tags?.includes('drawback') ? { rarity: def.rarity } : {}), rule: rule.proc }] : [])),
    );
  }
}

function unit(v: Vec3): Vec3 | null {
  const len = Math.hypot(v.x, v.y, v.z);
  return len < 1e-9 ? null : { x: v.x / len, y: v.y / len, z: v.z / len };
}
