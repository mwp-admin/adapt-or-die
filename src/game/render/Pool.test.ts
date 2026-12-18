import { describe, expect, it } from 'vitest';
import { Pool, type Pooled } from './Pool';

const item = (key: string): Pooled & { gone: boolean } => ({ key, gone: false, dispose() { this.gone = true; } });

describe('Pool', () => {
  it('hands back what was given, per key, and nothing for a key it has not seen', () => {
    const pool = new Pool<ReturnType<typeof item>>(() => 4);
    const a = item('chaser');
    const b = item('brute');
    pool.give(a);
    pool.give(b);
    expect(pool.take('spitter')).toBeNull();
    expect(pool.take('chaser')).toBe(a);
    expect(pool.take('chaser')).toBeNull();
    expect(pool.take('brute')).toBe(b);
    expect(pool.stats.reused).toBe(2);
  });

  it('disposes what comes back past the keep limit, and only that', () => {
    const pool = new Pool<ReturnType<typeof item>>(() => 2);
    const all = [item('x'), item('x'), item('x')];
    for (const i of all) pool.give(i);
    expect(pool.count('x')).toBe(2);
    expect(all.map((i) => i.gone)).toEqual([false, false, true]);
    expect(pool.stats.disposed).toBe(1);
  });

  it('clear disposes every idle body', () => {
    const pool = new Pool<ReturnType<typeof item>>(() => 5);
    const all = [item('a'), item('b')];
    for (const i of all) pool.give(i);
    pool.clear();
    expect(pool.total).toBe(0);
    expect(all.every((i) => i.gone)).toBe(true);
  });
});
