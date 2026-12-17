// Read-only snapshot of a character for the debug panel. No DOM, so it's unit-testable.
import { ActionController, SkillAction, type Character } from '../core';

export interface Snapshot {
  action: string | null;
  priority: number | null;
  state: string | null;
  stateTime: number;
  interruptible: boolean;
  tags: string[];
  /** active overridden fields; anything > 0 while idle is a stuck override */
  overrides: number;
}

export function inspect(ch: Character): Snapshot {
  const cur = ch.find(ActionController)?.current ?? null;
  const skill = cur instanceof SkillAction ? cur : null;
  return {
    action: cur?.id ?? null,
    priority: cur?.priority ?? null,
    state: skill?.state?.name ?? null,
    stateTime: skill?.stateTime ?? 0,
    interruptible: cur?.interruptible ?? false,
    tags: ch.tags.list(),
    overrides: ch.overrides.size,
  };
}
