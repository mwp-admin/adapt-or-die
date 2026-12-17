import type { Vector3 } from 'three';
import { ActionController, Character, type CharacterDef, type ContentStore, ContentSkillSource, type Registry, SlotController } from '../core';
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

/** The store as far as spawning needs it; `onChange` is optional so tests can pass plain content. */
export type LiveContent = Pick<ContentStore, 'content'> & Partial<Pick<ContentStore, 'onChange'>>;

/** Builds a character in tick order: input → slots → actions → Mover → Rigidbody. */
export function spawnCharacter(
  def: CharacterDef,
  store: LiveContent,
  registry: Registry,
  input: InputComponent,
  world: PhysicsWorld,
  at: Vector3,
): Body {
  const ch = new Character(def.id);
  for (const t of def.tags) ch.tags.add(t);
  ch.add(input);
  ch.add(new SlotController({ input, source: new ContentSkillSource(store, def), registry, inputBuffer: store.content.config.inputBuffer }));
  ch.add(new HealthComponent(def.team, def.stats.maxHp ?? 1));
  ch.add(new HitstopComponent());
  const ac = ch.add(new ActionController());
  const mover = ch.add(new MoverComponent());
  const rb = new RigidbodyComponent(world, movementStats(def));
  rb.teleport(at);
  ch.add(rb);
  // Hot reload: the source reads the def's slots, so point it at the new def, and refresh the movement numbers in place.
  store.onChange?.((c) => {
    const next = c.characters.get(def.id);
    if (!next) return;
    Object.assign(def, next);
    Object.assign(rb.stats, movementStats(next));
  });
  return { ch, input, ac, mover, rb };
}
