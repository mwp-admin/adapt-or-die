import type { Vector3 } from 'three';
import { ActionController, Character, type CharacterDef, type Content, ContentSkillSource, type Registry, SlotController } from '../core';
import { HealthComponent } from './combat/HealthComponent';
import { HitstopComponent } from './combat/HitstopComponent';
import type { InputComponent } from './input/Input';
import { MoverComponent } from './MoverComponent';
import type { PhysicsWorld } from './physics/World';
import { RigidbodyComponent } from './RigidbodyComponent';
import { movementStats } from './stats';

export interface Body {
  ch: Character;
  input: InputComponent;
  ac: ActionController;
  mover: MoverComponent;
  rb: RigidbodyComponent;
}

/** Builds a character in tick order: input → slots → actions → Mover → Rigidbody. */
export function spawnCharacter(
  def: CharacterDef,
  content: Content,
  registry: Registry,
  input: InputComponent,
  world: PhysicsWorld,
  at: Vector3,
): Body {
  const ch = new Character(def.id);
  for (const t of def.tags) ch.tags.add(t);
  ch.add(input);
  ch.add(new SlotController({ input, source: new ContentSkillSource({ content }, def), registry, inputBuffer: content.config.inputBuffer }));
  ch.add(new HealthComponent(def.team, def.stats.maxHp ?? 1));
  ch.add(new HitstopComponent());
  const ac = ch.add(new ActionController());
  const mover = ch.add(new MoverComponent());
  const rb = new RigidbodyComponent(world, movementStats(def));
  rb.teleport(at);
  ch.add(rb);
  return { ch, input, ac, mover, rb };
}
