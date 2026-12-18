import { describe, expect, it } from 'vitest';
import { TARGET_DEATH_LINGER, TARGET_HOLD, TargetTracker } from './targetModel';

describe('TargetTracker', () => {
  it('shows nothing until the player hits something', () => {
    const t = new TargetTracker();
    t.step(1);
    expect(t.view()).toBeNull();
  });

  it('follows the target live and goes ~3 s after the last hit', () => {
    const t = new TargetTracker();
    const h = { hp: 40, maxHp: 40 };
    t.hit('a', 'Brute', h);
    h.hp = 10;
    expect(t.view()).toEqual({ name: 'Brute', frac: 0.25, dead: false });
    t.step(TARGET_HOLD - 0.1);
    expect(t.view()).not.toBeNull();
    t.step(0.2);
    expect(t.view()).toBeNull();
  });

  it('a new hit on the same germ restarts the hold; a hit on another germ takes over', () => {
    const t = new TargetTracker();
    const a = { hp: 5, maxHp: 10 };
    const b = { hp: 9, maxHp: 10 };
    t.hit('a', 'Chaser', a);
    t.step(2.5);
    t.hit('a', 'Chaser', a);
    t.step(2.5);
    expect(t.view()?.name).toBe('Chaser');
    t.hit('b', 'Spitter', b);
    expect(t.view()).toEqual({ name: 'Spitter', frac: 0.9, dead: false });
  });

  it('a death drains the bar to 0, then it is gone', () => {
    const t = new TargetTracker();
    const h = { hp: 4, maxHp: 10 };
    t.hit('a', 'Lobber', h);
    h.hp = 0;
    expect(t.view()).toEqual({ name: 'Lobber', frac: 0, dead: true });
    t.step(TARGET_DEATH_LINGER - 0.1);
    expect(t.view()).not.toBeNull();
    t.step(0.2);
    expect(t.view()).toBeNull();
  });

  it('clear() drops it at once', () => {
    const t = new TargetTracker();
    t.hit('a', 'Brute', { hp: 1, maxHp: 2 });
    t.clear();
    expect(t.view()).toBeNull();
  });
});
