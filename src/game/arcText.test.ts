// The arc card's wording is generated from the jump count, so it cannot drift from what the arc really hits (nearest germ + `chain` jumps).
import { describe, expect, it } from 'vitest';
import { arcGerms, rollAdaptation } from '../core/adapt/generate';
import { CONTENT } from './testkit';

const GEN = CONTENT.tuning.gen;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('arc card text', () => {
  it('counts the first germ plus every jump', () => {
    expect(arcGerms(0)).toBe(1);
    expect(arcGerms(2)).toBe(3);
  });

  it('every rolled arc names chain + 1 germs, never the bare jump count', () => {
    const rand = seeded(11);
    const seen = new Set<number>();
    for (let i = 0; i < 1500; i++) {
      const { def } = rollAdaptation(GEN, `r${i}`, rand);
      const proc = def.rules.map((r) => ('proc' in r ? r.proc : null)).find((p) => p?.spawn && (p.spawn as { type?: string }).type === 'arc');
      if (!proc) continue;
      const chain = (proc.spawn as unknown as { chain: number }).chain;
      seen.add(chain);
      expect(def.desc).toContain(`strikes ${chain + 1} germs in a row`);
      expect(def.desc).not.toMatch(/jumps through|\{/);
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});
