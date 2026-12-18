// Test helpers for src/game specs (not a test file itself).
import { readFileSync } from 'node:fs';
import { Vector2, Vector3 } from 'three';
import { type CharacterDef, loadContent, Registry, SkillAction } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { CombatWorld } from './combat/CombatWorld';
import { stepCharacter } from './combat/HitstopComponent';
import { registerCombatEffects } from './effects';
import { AIInput } from './input/AIInput';
import { PhysicsWorld } from './physics/World';
import { spawnCharacter } from './spawn';
import { WEAPONS } from './weapons';
import { registerCharge } from './tags/charge';
import { registerMovementTags } from './tags/movement';

/** The animations a GLB in public/ carries, name -> length in seconds (read from the file's JSON: the time accessor's max). */
export function glbClipSeconds(file: string): Record<string, number> {
  const b = readFileSync(`public/${file}`);
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8')) as {
    accessors: { max?: number[] }[];
    animations?: { name: string; samplers: { input: number }[] }[];
  };
  const out: Record<string, number> = {};
  for (const a of j.animations ?? []) out[a.name] = Math.max(...a.samplers.map((s) => j.accessors[s.input]?.max?.[0] ?? 0));
  return out;
}

export const CONTENT = loadContent(readDataDir('data')).content!;
export const DT = 1 / CONTENT.config.fixedHz;
export const PLAYER: CharacterDef = CONTENT.characters.get('player')!;

/** The state names of a skill: the file's, and the ones a weapon mastery adds to it (data/meta/weapons `mastery.skills`). */
export function stateNames(id: string): string[] {
  const base = CONTENT.skills.get(id)?.states.map((s) => s.name) ?? [];
  const added = WEAPONS.flatMap((w) => {
    const patch = w.mastery?.skills[id] as { states?: { name?: string }[] } | undefined;
    return (patch?.states ?? []).flatMap((s) => (s.name ? [s.name] : []));
  });
  return [...new Set([...base, ...added])];
}

/** A combat world whose feel sinks record what was asked of them. */
export function makeCombat() {
  const shakes: number[] = [];
  const vfx: string[] = [];
  const fx: string[] = [];
  const sfx: { name: string; pitch?: number }[] = [];
  const combat = new CombatWorld({
    shake: (a) => shakes.push(a),
    vfx: (name) => vfx.push(name),
    fx: (name) => fx.push(name),
    sfx: (name, info) => sfx.push({ name, pitch: info.pitch }),
  }, () => CONTENT.tuning.hitfeel, () => CONTENT.tuning.statuses, () => CONTENT.tuning.arc);
  return { combat, shakes, vfx, fx, sfx };
}

/** A registry with ivy's tags and effects. */
export function makeRegistry(combat = makeCombat().combat): { registry: Registry } {
  const registry = new Registry();
  registerMovementTags(registry, combat);
  registerCombatEffects(registry, combat);
  registerCharge(registry);
  return { registry };
}

/** A player-def character driven by AIInput, so tests can press buttons. */
export function makeBody(
  world = new PhysicsWorld(),
  at = new Vector3(),
  def: CharacterDef = PLAYER,
  fx = makeCombat(),
) {
  const input = new AIInput();
  const { registry } = makeRegistry(fx.combat);
  const body = spawnCharacter(def, { content: CONTENT, onChange: () => () => {} }, registry, input, world, at, fx.combat);
  const { ch, rb } = body;
  fx.combat.add(ch);
  const events: string[] = [];
  for (const e of ['landed', 'hitWall']) ch.events.on(e, () => events.push(e));
  ch.events.on('actionStart', (p) => events.push(p.id));
  const fallHeights: number[] = [];
  ch.events.on('landed', (p) => fallHeights.push(p.fallHeight));
  const run = (seconds: number, each?: () => void) => {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      each?.();
      stepCharacter(ch, DT);
    }
  };
  /** Start a skill from data/ directly (what the slot layer will do on a press). */
  const cast = (id: string) => body.ac.tryStart(new SkillAction(CONTENT.skills.get(id)!, ch, { registry }));
  const hspeed = () => Math.hypot(rb.velocity.x, rb.velocity.z);
  const count = (e: string) => events.filter((x) => x === e).length;
  return { ...body, input, registry, world, fx, cast, events, fallHeights, run, hspeed, count, v2: (x: number, y: number) => new Vector2(x, y) };
}

export type TestBody = ReturnType<typeof makeBody>;
