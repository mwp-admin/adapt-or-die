import { ActionController, Component, type Character, num, type Registry } from '../../core';
import type { StatusDefTuning, StatusesTuning } from '../../core/content/schema';
import { HealthComponent } from '../combat/HealthComponent';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** Damage over time lands in ticks, not every frame: one `damaged` event per tick. */
export const STATUS_TICK = 0.5;
const EPS = 1e-6;
/** The tag a stun puts on the target while it cannot move or cast (a shock burst, a frozen-solid germ). */
export const STUNNED = 'stunned';

/** What a status needs from the fight: its data (data/tuning/statuses.json) and who stands next to whom. CombatWorld is one. */
export interface StatusHost {
  statuses(): StatusesTuning;
  /** living characters on `ch`'s team, `ch` not included: the germs a shock or a fire can reach */
  alliesOf(ch: Character): Character[];
}

/** Where a status came from: the applying effect's tags, and depth, so what it does later (`apply`, a DoT kill) can be chained on. */
export interface StatusSource {
  tags: readonly string[];
  depth?: number;
}

interface Active {
  remaining: number;
  dps: number;
  source: Character | null;
  untag: () => void;
  /** puts the move speed back (only when the status slowed it) */
  unslow: () => void;
  tickIn: number;
  /** ticks carry the `silent` tag: no floating number (puddles) */
  silent: boolean;
  /** tags of the effect that applied it */
  tags: readonly string[];
  depth: number;
  /** its data, when data/tuning/statuses.json lists it */
  def: StatusDefTuning | undefined;
  /** applications so far (poison stacks: the damage is dps x stacks) */
  stacks: number;
  /** seconds chilled so far (frozen: the slow ramps with it) */
  chill: number;
  /** the slow the chill holds right now (frozen), so it is only redone when it moves */
  chillK: number;
  /** seconds until the next shock burst (electrocuted) */
  burstIn: number;
  /** seconds of the current shock burst's stun still to run */
  stunLeft: number;
}

/** Timed statuses on a character (`infected`, `poisoned`, `frozen`): a tag while active, plus optional damage over time, slow, stun and spread (data/tuning/statuses.json). */
export class StatusComponent extends Component {
  private active = new Map<string, Active>();
  /** the stun the statuses hold right now: its tag, the walk held at 0 */
  private stun: { untag: () => void; unslow: () => void } | null = null;

  constructor(private host?: StatusHost) {
    super();
  }

  has(status: string): boolean {
    return this.active.has(status);
  }

  /** The statuses on the character now, in the order they landed. */
  names(): string[] {
    return [...this.active.keys()];
  }

  /** Applications stacked on `status` (0 when it is not on). */
  stacksOf(status: string): number {
    return this.active.get(status)?.stacks ?? 0;
  }

  /** Cannot move or cast right now (a shock burst, frozen solid). */
  get stunned(): boolean {
    return this.stun !== null;
  }

  /**
   * Applying again refreshes the duration and keeps the stronger dps; it never stacks a second copy (a `stacks` status adds a stack to its one copy; a chilling one chills further).
   * `slow` (0..1) multiplies the move speed while the status lasts (acid puddles: 0.5 = half speed).
   * `silent`: the damage ticks show no number (a puddle ticking on five germs would be a wall of 3s).
   * `from`: the applying effect. A fresh status (not a refresh) emits `apply` on the source with the effect's tags + the status name, and the status keeps those tags for its DoT kills.
   */
  apply(status: string, duration: number, dps: number, source: Character | null, slow = 1, silent = false, from?: StatusSource): void {
    const def = this.host?.statuses().statuses[status];
    const cur = this.active.get(status);
    if (cur) {
      cur.remaining = Math.max(cur.remaining, duration);
      cur.dps = Math.max(cur.dps, dps);
      if (def?.stacks) cur.stacks++;
      if (def?.slow) cur.chill += def.slow.perHit;
      return;
    }
    const mover = slow < 1 ? this.ch.find(MoverComponent) : undefined;
    const unslow = mover ? mover.slow(slow) : () => {};
    const tags = from?.tags ?? [];
    this.active.set(status, { remaining: duration, dps, source, untag: this.ch.tags.add(status), unslow, tickIn: STATUS_TICK, silent, tags, depth: from?.depth ?? 0, def, stacks: 1, chill: 0, chillK: 1, burstIn: 0, stunLeft: 0 });
    if (from) {
      const rb = this.ch.find(RigidbodyComponent);
      const pos = rb ? { x: rb.position.x, y: rb.position.y, z: rb.position.z } : undefined;
      source?.events.emit('apply', { tags: [...new Set([...tags, status])], depth: from.depth, target: this.ch, pos });
    }
  }

  override update(dt: number): void {
    const health = this.ch.find(HealthComponent);
    for (const [name, s] of this.active) {
      s.remaining -= dt;
      s.tickIn -= dt;
      if (s.def?.slow) this.chillStep(s, s.def.slow, dt);
      if (s.def?.stun) this.shockStep(name, s, s.def.stun, dt);
      while (s.tickIn <= EPS && s.dps > 0) {
        s.tickIn += STATUS_TICK;
        const was = health?.alive;
        health?.damage(s.dps * s.stacks * STATUS_TICK, { source: s.source, dir: { x: 0, z: 0 }, tags: s.silent ? ['status', 'dot', 'silent', name] : ['status', 'dot', name] });
        if (was && health && !health.alive) this.reportKill(s.source, name, s.tags);
      }
      if (health && !health.alive && s.def?.spreadOnDeath) this.spread(name, s, s.def.spreadOnDeath.reach, s.def.spreadOnDeath.duration);
      if (s.remaining <= EPS || (health && !health.alive)) this.end(name);
    }
    this.holdStun();
  }

  /** Frozen: the walk slows from x`from` toward 0 as the chill builds; at full chill the target is frozen solid (stunned) until the status ends. */
  private chillStep(s: Active, slow: NonNullable<StatusDefTuning['slow']>, dt: number): void {
    s.chill += dt;
    const k = Math.max(0, slow.from * (1 - s.chill / slow.ramp));
    if (Math.abs(k - s.chillK) < 0.01 && !(k === 0 && s.chillK !== 0)) return;
    s.chillK = k;
    s.unslow();
    const mover = this.ch.find(MoverComponent);
    s.unslow = mover && k < 1 ? mover.slow(Math.max(k, 0.0001)) : () => {};
  }

  /** Electrocuted: every `every` s a burst stuns the target for `length` s and jumps to the germs it touches. */
  private shockStep(name: string, s: Active, stun: NonNullable<StatusDefTuning['stun']>, dt: number): void {
    s.burstIn -= dt;
    if (s.stunLeft > 0) s.stunLeft -= dt;
    if (s.burstIn > EPS) return;
    s.burstIn += stun.every;
    s.stunLeft = stun.length;
    if (s.def?.jump) this.spread(name, s, s.def.jump.reach, s.def.jump.duration);
  }

  /** Puts `name` on every ally that touches this body (within `reach` m of it) and does not have it yet. A fresh application each, so `apply` chains from it; a germ that already has it is left alone, so two germs never keep each other lit forever. */
  private spread(name: string, s: Active, reach: number, duration: number): void {
    const rb = this.ch.find(RigidbodyComponent);
    if (!rb || !this.host) return;
    for (const other of this.host.alliesOf(this.ch)) {
      const orb = other.find(RigidbodyComponent);
      if (!orb || Math.hypot(orb.position.x - rb.position.x, orb.position.z - rb.position.z) > rb.radius + orb.radius + reach) continue;
      const comp = other.find(StatusComponent) ?? other.add(new StatusComponent(this.host));
      if (comp.has(name)) continue;
      comp.apply(name, duration, s.dps, s.source, 1, s.silent, { tags: s.tags, depth: s.depth + 1 });
    }
  }

  /** Keeps the stun on while any status holds one: the `stunned` tag (no new casts), the walk at 0, and whatever it was doing cut short. */
  private holdStun(): void {
    let hold = false;
    for (const s of this.active.values()) if (s.stunLeft > 0 || (s.def?.slow && s.chillK <= 0)) hold = true;
    if (hold && !this.stun) {
      const mover = this.ch.find(MoverComponent);
      this.stun = { untag: this.ch.tags.add(STUNNED), unslow: mover ? mover.slow(0) : () => {} };
      const ac = this.ch.find(ActionController);
      ac?.current?.cut?.();
      ac?.forceEnd('interrupted');
    } else if (!hold && this.stun) {
      this.stun.untag();
      this.stun.unslow();
      this.stun = null;
    }
  }

  /**
   * A damage-over-time kill counts as the source's kill, so `kill` procs (Infection spreading) see it. It carries the applying effect's tags
   * (so a rule can match "a kill by my acid"), but starts a fresh chain at depth 0 like any kill: a poison that spreads on death is a loop by design, bounded by the germs.
   */
  private reportKill(source: Character | null, name: string, from: readonly string[]): void {
    const rb = this.ch.find(RigidbodyComponent);
    const pos = rb ? { x: rb.position.x, y: rb.position.y, z: rb.position.z } : undefined;
    source?.events.emit('kill', { target: this.ch, pos, dir: { x: 0, y: 0, z: 0 }, tags: [...new Set(['status', 'dot', name, ...from])] });
  }

  override onRemoved(): void {
    this.clear();
  }

  /** Ends every status now (run restart). */
  clear(): void {
    for (const name of [...this.active.keys()]) this.end(name);
    this.holdStun();
  }

  private end(name: string): void {
    const a = this.active.get(name);
    a?.untag();
    a?.unslow();
    this.active.delete(name);
  }
}

/**
 * `status`: puts a timed status (`status`, `duration`, optional `dps` and `slow`) on the hit target,
 * or on the owner when there is none. Adds a tag with the status name, so rules can match it.
 */
export function registerStatus(reg: Registry, host?: StatusHost): void {
  reg.registerEffect('status', {
    spawn(ctx, def) {
      const target = ctx.origin?.target ?? ctx.ch;
      if (!def.status || target.find(HealthComponent)?.alive === false) return;
      const data = host?.statuses().statuses[def.status];
      const comp = target.find(StatusComponent) ?? target.add(new StatusComponent(host));
      comp.apply(def.status, num((def.duration as number | undefined) ?? data?.duration ?? 3, ctx.vars), num((def.dps as number | undefined) ?? data?.dps ?? 0, ctx.vars), ctx.ch, def.slow === undefined ? 1 : num(def.slow as number, ctx.vars), false, ctx);
    },
  });
}

/** `damageSelf`: the owner takes `damage` (default 1). Curse drawbacks; never staggers (tag `self`). */
export function registerDamageSelf(reg: Registry): void {
  reg.registerEffect('damageSelf', {
    spawn(ctx, def) {
      ctx.ch.find(HealthComponent)?.damage(num((def.damage as number | undefined) ?? 1, ctx.vars), { source: null, dir: { x: 0, z: 0 }, tags: [...ctx.tags, 'self'] });
    },
  });
}
