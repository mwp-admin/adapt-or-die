import { Component, type Character, num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** Damage over time lands in ticks, not every frame: one `damaged` event per tick. */
export const STATUS_TICK = 0.5;
const EPS = 1e-6;

/** Where a status came from: the applying effect's tags, depth and ancestry, so what it does later (`apply`, a DoT kill) can be chained on. */
export interface StatusSource {
  tags: readonly string[];
  depth?: number;
  chain?: readonly string[];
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
}

/** Timed statuses on a character (`infected`, `burning`): a tag while active, plus optional damage over time. */
export class StatusComponent extends Component {
  private active = new Map<string, Active>();

  has(status: string): boolean {
    return this.active.has(status);
  }

  /**
   * Applying again refreshes the duration and keeps the stronger dps; it never stacks a second copy.
   * `slow` (0..1) multiplies the move speed while the status lasts (acid puddles: 0.5 = half speed).
   * `silent`: the damage ticks show no number (a puddle ticking on five germs would be a wall of 3s).
   * `from`: the applying effect. A fresh status (not a refresh) emits `apply` on the source with the effect's tags + the status name, and the status keeps those tags for its DoT kills.
   */
  apply(status: string, duration: number, dps: number, source: Character | null, slow = 1, silent = false, from?: StatusSource): void {
    const cur = this.active.get(status);
    if (cur) {
      cur.remaining = Math.max(cur.remaining, duration);
      cur.dps = Math.max(cur.dps, dps);
      return;
    }
    const mover = slow < 1 ? this.ch.find(MoverComponent) : undefined;
    const unslow = mover ? mover.slow(slow) : () => {};
    const tags = from?.tags ?? [];
    this.active.set(status, { remaining: duration, dps, source, untag: this.ch.tags.add(status), unslow, tickIn: STATUS_TICK, silent, tags });
    if (from) {
      const rb = this.ch.find(RigidbodyComponent);
      const pos = rb ? { x: rb.position.x, y: rb.position.y, z: rb.position.z } : undefined;
      source?.events.emit('apply', { tags: [...new Set([...tags, status])], depth: from.depth, chain: from.chain, target: this.ch, pos });
    }
  }

  override update(dt: number): void {
    const health = this.ch.find(HealthComponent);
    for (const [name, s] of this.active) {
      s.remaining -= dt;
      s.tickIn -= dt;
      while (s.tickIn <= EPS && s.dps > 0) {
        s.tickIn += STATUS_TICK;
        const was = health?.alive;
        health?.damage(s.dps * STATUS_TICK, { source: s.source, dir: { x: 0, z: 0 }, tags: s.silent ? ['status', 'dot', 'silent', name] : ['status', 'dot', name] });
        if (was && health && !health.alive) this.reportKill(s.source, name, s.tags);
      }
      if (s.remaining <= EPS || (health && !health.alive)) this.end(name);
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
export function registerStatus(reg: Registry): void {
  reg.registerEffect('status', {
    spawn(ctx, def) {
      const target = ctx.origin?.target ?? ctx.ch;
      if (!def.status || target.find(HealthComponent)?.alive === false) return;
      const comp = target.find(StatusComponent) ?? target.add(new StatusComponent());
      comp.apply(def.status, num((def.duration as number | undefined) ?? 3, ctx.vars), num((def.dps as number | undefined) ?? 0, ctx.vars), ctx.ch, def.slow === undefined ? 1 : num(def.slow as number, ctx.vars), false, ctx);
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
