// Test helpers for src/game specs (not a test file itself).
import { Vector2, Vector3 } from 'three';
import { type CharacterDef, loadContent, Registry } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { AIInput } from './input/AIInput';
import { PhysicsWorld } from './physics/World';
import { spawnCharacter } from './spawn';
import { registerMovementTags } from './tags/movement';

export const CONTENT = loadContent(readDataDir('data')).content!;
export const DT = 1 / CONTENT.config.fixedHz;
export const PLAYER: CharacterDef = CONTENT.characters.get('player')!;

/** A registry with ivy's tags; effects are recorded, not simulated. */
export function makeRegistry(): { registry: Registry; spawned: string[] } {
  const registry = new Registry();
  const spawned: string[] = [];
  registerMovementTags(registry);
  for (const type of ['vfx', 'swing', 'projectile', 'shockwave', 'ring', 'shake', 'hitstop']) {
    registry.registerEffect(type, { spawn: () => spawned.push(type) });
  }
  return { registry, spawned };
}

/** A player-def character driven by AIInput, so tests can press buttons. */
export function makeBody(world = new PhysicsWorld(), at = new Vector3(), def: CharacterDef = PLAYER) {
  const input = new AIInput();
  const { registry } = makeRegistry();
  const body = spawnCharacter(def, CONTENT, registry, input, world, at);
  const { ch, rb } = body;
  const events: string[] = [];
  for (const e of ['landed', 'hitWall']) ch.events.on(e, () => events.push(e));
  ch.events.on('actionStart', (p) => events.push(p.id));
  const fallHeights: number[] = [];
  ch.events.on('landed', (p) => fallHeights.push(p.fallHeight));
  const run = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      each?.();
      ch.update(DT);
    }
  };
  const hspeed = () => Math.hypot(rb.velocity.x, rb.velocity.z);
  const count = (e: string) => events.filter((x) => x === e).length;
  return { ...body, input, registry, world, events, fallHeights, run, hspeed, count, v2: (x: number, y: number) => new Vector2(x, y) };
}

export type TestBody = ReturnType<typeof makeBody>;
