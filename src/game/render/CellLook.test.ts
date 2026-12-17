// "You become what you eat": looks resolve by rank, build real meshes, and every adaptation (hand-made or rolled) has one.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { rollAdaptation } from '../../core/adapt/generate';
import { LOOK_PARTS } from '../../core/content/schema';
import { CONTENT } from '../testkit';
import { CellLook, layout, PARTS, resolveLooks } from './CellLook';

const defs = CONTENT.adaptations;
const R = 0.5;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('looks in data', () => {
  it('every hand-made adaptation has a look', () => {
    for (const def of defs.values()) expect(def.look?.length, def.id).toBeGreaterThan(0);
  });

  it('every gen.json payload, boost and the risky look is valid and has a builder', () => {
    const gen = CONTENT.tuning.gen;
    const looks = [...gen.payloads.map((p) => p.look), ...gen.boosts.map((b) => b.look), gen.riskyLook];
    for (const l of looks) expect(PARTS[l.part], l.part).toBeTypeOf('function');
    expect(Object.keys(PARTS).sort()).toEqual([...LOOK_PARTS].sort());
  });

  it('every roll carries a look; a risky one also shows the angry glow', () => {
    const gen = CONTENT.tuning.gen;
    const rand = seeded(7);
    let risky = 0;
    for (let i = 0; i < 300; i++) {
      const { def } = rollAdaptation(gen, `r${i}`, rand);
      expect(def.look?.length, def.id).toBeGreaterThan(0);
      if (def.risk === 'risky') {
        risky++;
        expect(def.look!.some((l) => l.color === gen.riskyLook.color), def.id).toBe(true);
      }
    }
    expect(risky).toBeGreaterThan(0);
  });

  it('a trigger decides where a rolled part sits', () => {
    const gen = CONTENT.tuning.gen;
    const dash = { ...gen, procShare: 1, riskyChance: 0, triggers: gen.triggers.filter((t) => t.id === 'dash') };
    expect(rollAdaptation(dash, 'x', seeded(1)).def.look![0]!.at).toBe('back');
  });
});

describe('resolveLooks', () => {
  it('nothing owned: nothing grows', () => {
    expect(resolveLooks([], defs)).toEqual([]);
  });

  it('per-rank arrays pick by rank, plain numbers grow by `grow`', () => {
    const spore = (rank: number) => resolveLooks([{ id: 'spore_shot', rank }], defs)[0]!;
    expect([1, 2, 3].map((r) => spore(r).count)).toEqual([4, 7, 10]);
    const rings = (rank: number) => resolveLooks([{ id: 'shockwave_rings', rank }], defs)[0]!;
    expect(rings(3).size).toBeGreaterThan(rings(1).size);
  });

  it('two looks of one part nest: the second gets index 1', () => {
    const l = resolveLooks([{ id: 'shockwave_rings', rank: 1 }, { id: 'cytokine_storm', rank: 1 }, { id: 'infection', rank: 1 }], defs);
    expect(l.filter((x) => x.part === 'glow').map((x) => x.index)).toEqual([0, 1]);
  });

  it('unknown ids are ignored (a rolled pick removed by a restart)', () => {
    expect(resolveLooks([{ id: 'gone', rank: 1 }], defs)).toEqual([]);
  });
});

describe('layout', () => {
  it('returns unit directions on the asked side', () => {
    for (const at of ['around', 'front', 'back', 'top'] as const) {
      for (const d of layout(5, at, 0.3)) expect(d.length()).toBeCloseTo(1);
    }
    expect(layout(5, 'front', 0).every((d) => d.z > 0)).toBe(true);
    expect(layout(5, 'back', 0).every((d) => d.z < 0)).toBe(true);
    expect(layout(5, 'top', 0).every((d) => d.y > 0.5)).toBe(true);
  });
});

describe('CellLook', () => {
  function cell() {
    const parent = new THREE.Group();
    return { parent, look: new CellLook(parent, R) };
  }

  it('builds a mesh set per part and clears it when the adaptations go', () => {
    const { look } = cell();
    look.set(resolveLooks([{ id: 'spore_shot', rank: 2 }, { id: 'synapse', rank: 1 }], defs));
    expect(look.current).toHaveLength(2);
    // 7 bumps + 2 orbs
    expect(look.meshCount).toBe(9);
    look.set([]);
    expect(look.meshCount).toBe(0);
  });

  it('every part builds and animates for every rank without NaN', () => {
    for (const part of LOOK_PARTS) {
      const parent = new THREE.Group();
      const look = new CellLook(parent, R);
      look.set([{ part, color: '#ff0000', count: 3, size: 1.2, at: 'around', index: 1, seed: 0.5, from: 'x' }]);
      expect(look.meshCount, part).toBeGreaterThan(0);
      look.update(0.5);
      parent.traverse((o) => {
        expect(Number.isFinite(o.position.x + o.position.y + o.position.z), part).toBe(true);
      });
    }
  });

  it('three picks read differently: three different parts, all on the body group', () => {
    const { parent, look } = cell();
    look.set(resolveLooks([{ id: 'spore_shot', rank: 1 }, { id: 'shockwave_rings', rank: 1 }, { id: 'lunge', rank: 1 }], defs));
    expect(new Set(look.current.map((l) => l.part)).size).toBe(3);
    expect(parent.children[0]!.name).toBe('cellLook');
  });

  it('dispose removes the group', () => {
    const { parent, look } = cell();
    look.set(resolveLooks([{ id: 'synapse', rank: 1 }], defs));
    look.dispose();
    expect(parent.children).toHaveLength(0);
  });
});
