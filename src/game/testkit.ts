// Test helpers for src/game specs (not a test file itself).
import { Vector2, Vector3 } from 'three';
import configJson from '../../data/config.json';
import playerJson from '../../data/characters/player.json';
import { AIInput } from './input/AIInput';
import { PhysicsWorld } from './physics/World';
import { type CharacterDef, spawnCharacter } from './spawn';

export const DT = 1 / configJson.fixedHz;
export const PLAYER: CharacterDef = playerJson;

/** A player-def character driven by AIInput, so tests can press buttons. */
export function makeBody(world = new PhysicsWorld(), at = new Vector3(), def: CharacterDef = PLAYER) {
  const input = new AIInput();
  const body = spawnCharacter(def, input, world, at);
  const { ch, rb } = body;
  const events: string[] = [];
  for (const e of ['landed', 'hitWall']) ch.events.on(e, () => events.push(e));
  ch.events.on('actionStart', (p) => events.push((p as { id: string }).id));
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
  return { ...body, input, world, events, fallHeights, run, hspeed, count, v2: (x: number, y: number) => new Vector2(x, y) };
}

export type TestBody = ReturnType<typeof makeBody>;
