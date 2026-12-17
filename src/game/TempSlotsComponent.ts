import { ActionController, Component, num, type Registry, type SkillDef, SkillAction, type SlotDef, type SlotName } from '../core';
import { InputComponent } from './input/Input';

/**
 * TEMPORARY: presses a slot's first `tap` skill into the ActionController,
 * with input buffer, cooldowns and `release`. Enough for jump and dash; no
 * combo/hold/airTap. Deleted when rex's slot input layer lands.
 */
export class TempSlotsComponent extends Component {
  private buffered = new Map<SlotName, number>();
  private cooldowns = new Map<string, number>();
  private started = new Map<SlotName, SkillAction>();

  constructor(
    private slots: Partial<Record<SlotName, SlotDef>>,
    private skills: ReadonlyMap<string, SkillDef>,
    private registry: Registry,
    private inputBuffer: number,
  ) {
    super();
  }

  override update(dt: number): void {
    const input = this.ch.get(InputComponent);
    const ac = this.ch.get(ActionController);
    for (const [id, left] of this.cooldowns) this.cooldowns.set(id, Math.max(0, left - dt));
    for (const [s, left] of this.buffered) {
      if (left - dt <= 0) this.buffered.delete(s);
      else this.buffered.set(s, left - dt);
    }

    for (const s of Object.keys(this.slots) as SlotName[]) {
      if (input.down(s)) this.buffered.set(s, this.inputBuffer);
      const a = this.started.get(s);
      if (a && (input.up(s) || !input.held(s))) {
        a.signal('release');
        this.started.delete(s);
      }
    }

    for (const s of this.buffered.keys()) {
      const id = this.slots[s]?.tap?.[0];
      const def = id ? this.skills.get(id) : undefined;
      if (!def || (this.cooldowns.get(def.id) ?? 0) > 0) continue;
      const a = new SkillAction(def, this.ch, { registry: this.registry });
      if (!a.canStart() || !ac.tryStart(a)) continue;
      this.buffered.delete(s);
      this.cooldowns.set(def.id, num(def.cooldown, {}));
      if (input.held(s)) this.started.set(s, a);
      else a.signal('release');
      break;
    }
  }
}
