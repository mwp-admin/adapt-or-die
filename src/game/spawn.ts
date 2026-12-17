import type { Vector3 } from 'three';
import configJson from '../../data/config.json';
import dashJson from '../../data/skills/dash.json';
import jumpJson from '../../data/skills/jump.json';
import { Character } from './core';
import type { InputComponent } from './input/Input';
import { MoverComponent } from './MoverComponent';
import type { PhysicsWorld } from './physics/World';
import { RigidbodyComponent } from './RigidbodyComponent';
import { movementStats } from './stats';
import { type TempSkill, TempMovesComponent } from './TempMovesComponent';

export interface CharacterDef {
  id: string;
  stats?: Record<string, unknown>;
  model?: { radius?: number; color?: string };
  slots?: Record<string, unknown>;
}

export interface Body {
  ch: Character;
  input: InputComponent;
  mover: MoverComponent;
  rb: RigidbodyComponent;
  moves: TempMovesComponent | null;
}

/**
 * Builds a character in tick order: input → actions → Mover → Rigidbody.
 * Jump/dash come from the def's slots (TEMP runner until the AC lands).
 */
export function spawnCharacter(def: CharacterDef, input: InputComponent, world: PhysicsWorld, at: Vector3): Body {
  const ch = new Character(def.id);
  ch.add(input);
  const slots: Partial<Record<'jump' | 'dash', TempSkill>> = {};
  if (def.slots?.jump) slots.jump = jumpJson as TempSkill;
  if (def.slots?.dash) slots.dash = dashJson as TempSkill;
  const moves = Object.keys(slots).length ? ch.add(new TempMovesComponent(slots, configJson.inputBuffer)) : null;
  const mover = ch.add(new MoverComponent());
  const rb = new RigidbodyComponent(world, movementStats(def));
  rb.teleport(at);
  ch.add(rb);
  return { ch, input, mover, rb, moves };
}
