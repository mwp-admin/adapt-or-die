import { Component } from './core';
import { type Button, InputComponent } from './input/Input';
import { type FaceMode, MoverComponent } from './MoverComponent';
import { RigidbodyComponent } from './RigidbodyComponent';
import { type VelocityData, type VelocityTag, velocityTag } from './tags/velocity';

/** The subset of a skill file (DATA_FORMAT §5) this runner understands. */
export interface TempSkill {
  id: string;
  priority?: number;
  cooldown?: number;
  requires?: string[];
  states: TempState[];
}
interface TempState {
  name: string;
  duration: number;
  exitOn?: string[];
  steer?: number;
  gravity?: number;
  face?: FaceMode;
  interruptible?: boolean;
  tags?: Record<string, unknown>;
}

interface Run {
  skill: TempSkill;
  button: Button;
  index: number;
  t: number;
  cleanup: (() => void)[];
  velocity: VelocityTag | null;
  exit: Set<string>;
}

/**
 * TEMPORARY: runs the jump and dash skill files until rex's ActionController
 * lands, then this file is deleted. Same rules as the AC for what it covers:
 * one action at a time, priority/interruptible, requires, cooldown, input
 * buffer, exitOn release/landed/hitWall, and state overrides popped on end.
 * Sits where the AC will sit in the tick: after input, before Mover.
 */
export class TempMovesComponent extends Component {
  private run: Run | null = null;
  private buffered = new Map<Button, number>();
  private cooldowns = new Map<string, number>();
  private unsub: (() => void)[] = [];

  constructor(
    private slots: Partial<Record<Button, TempSkill>>,
    private inputBuffer: number,
  ) {
    super();
  }

  get current(): { id: string; state: string } | null {
    const r = this.run;
    return r ? { id: r.skill.id, state: r.skill.states[r.index]!.name } : null;
  }

  override onAdded(): void {
    for (const ev of ['landed', 'hitWall'] as const) {
      this.unsub.push(this.ch.events.on(ev, () => this.run?.exit.add(ev)));
    }
  }

  override onRemoved(): void {
    this.end('interrupted');
    for (const u of this.unsub.splice(0)) u();
  }

  override update(dt: number): void {
    const input = this.ch.get(InputComponent);
    for (const [id, left] of this.cooldowns) this.cooldowns.set(id, Math.max(0, left - dt));
    for (const [b, left] of this.buffered) {
      if (left - dt <= 0) this.buffered.delete(b);
      else this.buffered.set(b, left - dt);
    }
    for (const b of Object.keys(this.slots) as Button[]) if (input.down(b)) this.buffered.set(b, this.inputBuffer);

    if (this.run) this.tickState(dt, input);

    for (const b of this.buffered.keys()) {
      const skill = this.slots[b];
      if (skill && this.canStart(skill)) {
        this.buffered.delete(b);
        this.start(skill, b);
        break;
      }
    }
  }

  private canStart(skill: TempSkill): boolean {
    if ((this.cooldowns.get(skill.id) ?? 0) > 0) return false;
    if (skill.requires?.some((t) => (t.startsWith('!') ? this.ch.tags.has(t.slice(1)) : !this.ch.tags.has(t)))) return false;
    const r = this.run;
    if (!r) return true;
    const p = skill.priority ?? 0;
    const cur = r.skill.priority ?? 0;
    return p > cur || (p === cur && !!r.skill.states[r.index]!.interruptible);
  }

  private start(skill: TempSkill, button: Button): void {
    this.end('interrupted');
    this.cooldowns.set(skill.id, skill.cooldown ?? 0);
    this.run = { skill, button, index: -1, t: 0, cleanup: [], velocity: null, exit: new Set() };
    this.ch.events.emit('actionStart', { id: skill.id });
    this.enter(0);
  }

  private enter(index: number): void {
    const r = this.run!;
    this.leaveState();
    const st = r.skill.states[index];
    if (!st) {
      this.end('finished');
      return;
    }
    r.index = index;
    r.t = 0;
    r.exit.clear();
    const mover = this.ch.get(MoverComponent);
    const rb = this.ch.get(RigidbodyComponent);
    const o = this.ch.overrides;
    if (st.steer !== undefined) r.cleanup.push(o.push(mover, { steer: st.steer }));
    if (st.face !== undefined) r.cleanup.push(o.push(mover, { face: st.face }));
    if (st.gravity !== undefined) r.cleanup.push(o.push(rb, { gravityScale: st.gravity }));
    for (const [tag, data] of Object.entries(st.tags ?? {})) {
      if (tag === 'velocity') {
        r.velocity = velocityTag(data as VelocityData);
        r.velocity.start(this.ch);
      } else if (data) r.cleanup.push(this.ch.tags.add(tag));
    }
  }

  private tickState(dt: number, input: InputComponent): void {
    const r = this.run!;
    const st = r.skill.states[r.index]!;
    r.velocity?.update(this.ch, dt);
    r.t += dt;
    const exitOn = st.exitOn ?? [];
    const released = exitOn.includes('release') && !input.held(r.button);
    const evented = exitOn.some((e) => r.exit.has(e));
    if (r.t >= st.duration - 1e-9 || released || evented) this.enter(r.index + 1);
  }

  private leaveState(): void {
    const r = this.run;
    if (!r) return;
    r.velocity?.end(this.ch);
    r.velocity = null;
    for (const c of r.cleanup.splice(0).reverse()) c();
  }

  private end(reason: 'finished' | 'interrupted'): void {
    const r = this.run;
    if (!r) return;
    this.leaveState();
    this.run = null;
    this.ch.events.emit('actionEnd', { id: r.skill.id, reason });
  }
}
