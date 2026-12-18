import { describe, expect, it } from 'vitest';
import { CONTENT } from './testkit';

describe('data/tuning/pool.json', () => {
  it('holds at least one idle body per character', () => {
    expect(CONTENT.tuning.pool.keep).toBeGreaterThanOrEqual(1);
  });
});
