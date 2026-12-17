import { Vector2 } from 'three';
import type { Character, CharacterDef } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import type { AIInput } from '../input/AIInput';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** A brain only writes move/aim and presses buttons: the same slots the player uses. */
export type Brain = (ai: AIInput, dt: number) => void;
export type BrainFactory = (self: Character, def: CharacterDef, combat: CombatWorld) => Brain;

const brains = new Map<string, BrainFactory>();
export function registerBrain(name: string, make: BrainFactory): void {
  brains.set(name, make);
}

/** Wires an AI character's brain from its `input.ai` name; params are read live from the def (hot reload). */
export function attachBrain(ai: AIInput, self: Character, def: CharacterDef, combat: CombatWorld): void {
  if (def.input === 'player') return;
  const make = brains.get(def.input.ai);
  if (!make) throw new Error(`character "${def.id}": no AI brain "${def.input.ai}" (have ${[...brains.keys()].join(', ')})`);
  const think = make(self, def, combat);
  ai.brain = (a, dt) => {
    if (self.tags.has('dead')) {
      a.setMove(new Vector2());
      return;
    }
    think(a, dt);
  };
}

function param(def: CharacterDef, key: string, fallback: number): number {
  const v = def.input === 'player' ? undefined : def.input[key];
  return typeof v === 'number' ? v : fallback;
}

const move = new Vector2();
const aim = new Vector2();

/** Everything a brain needs about its target this tick. */
function senseTarget(self: Character, combat: CombatWorld) {
  const me = self.get(RigidbodyComponent).position;
  const t = combat.nearestEnemy(self, me);
  if (!t) return null;
  const dx = t.pos.x - me.x;
  const dz = t.pos.z - me.z;
  const dist = Math.hypot(dx, dz);
  return { dist, dir: dist > 1e-6 ? aim.set(dx / dist, dz / dist) : aim.set(0, 1) };
}

/** Runs at the target and bites when in range. The skill's own cooldown paces the attacks. */
registerBrain('chaser', (self, def, combat) => {
  let gap = 0;
  return (ai, dt) => {
    gap = Math.max(0, gap - dt);
    const t = senseTarget(self, combat);
    if (!t) return ai.setMove(move.set(0, 0));
    ai.setAim(t.dir);
    const range = param(def, 'attackRange', 2);
    ai.setMove(t.dist > range * 0.7 ? move.copy(t.dir) : move.set(0, 0));
    if (t.dist <= range && gap === 0) {
      ai.tap('primary');
      gap = param(def, 'attackCooldown', 1);
    }
  };
});

/** Walks into its band (backs off inside minRange, closes beyond maxRange), stops, and only shoots from there. */
registerBrain('spitter', (self, def, combat) => {
  let gap = 0;
  return (ai, dt) => {
    gap = Math.max(0, gap - dt);
    const t = senseTarget(self, combat);
    if (!t) return ai.setMove(move.set(0, 0));
    ai.setAim(t.dir);
    const min = param(def, 'minRange', 7);
    const max = param(def, 'maxRange', 12);
    if (t.dist < min) ai.setMove(move.copy(t.dir).multiplyScalar(-1));
    else if (t.dist > max) ai.setMove(move.copy(t.dir));
    else ai.setMove(move.set(0, 0));
    if (t.dist >= min && t.dist <= max && gap === 0) {
      ai.tap('primary');
      gap = param(def, 'attackCooldown', 2);
    }
  };
});
