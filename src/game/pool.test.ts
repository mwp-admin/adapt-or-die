import { describe, expect, it } from 'vitest';
import { CONTENT } from './testkit';

describe('data/tuning/pool.json', () => {
  const pool = CONTENT.tuning.pool;

  it('prewarms at least as many bodies as a pack roll can put in one wave, for every germ the packs name', () => {
    for (const [id, p] of Object.entries(CONTENT.tuning.packs.pool)) expect(pool.prewarm[id] ?? 0, id).toBeGreaterThanOrEqual(p.cap);
  });

  it('names real characters, and keeps room for what it prewarms', () => {
    for (const [id, n] of Object.entries(pool.prewarm)) {
      expect(CONTENT.characters.has(id), id).toBe(true);
      expect(pool.keep, id).toBeGreaterThanOrEqual(n);
    }
  });
});
