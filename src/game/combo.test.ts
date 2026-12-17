import { describe, expect, it } from 'vitest';
import { makeBody } from './testkit';

// The player's primary slot from data/characters/player.json driven through rex's
// SlotController with our effects: swing_1 → swing_2 → swing_3, hold → spin.
const started = (events: string[]) => events.filter((e) => e.startsWith('swing') || e === 'spin');

describe('primary slot: 3-hit combo and hold spin', () => {
  it('taps in the recover window chain swing_1 → swing_2 → swing_3', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.tap('primary');
    t.run(0.25); // swing_1 recover is interruptible from 0.16 s
    t.input.tap('primary');
    t.run(0.3);
    t.input.tap('primary');
    t.run(1);
    expect(started(t.events)).toEqual(['swing_1', 'swing_2', 'swing_3']);
  });

  it('a late tap restarts the combo at swing_1', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.tap('primary');
    t.run(1);
    t.input.tap('primary');
    t.run(0.1);
    expect(started(t.events)).toEqual(['swing_1', 'swing_1']);
  });

  it('holding past holdTime swaps the press into spin', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.press('primary');
    t.run(0.5);
    expect(started(t.events)).toEqual(['swing_1', 'spin']);
    t.input.release('primary');
    t.run(1);
    expect(t.ch.overrides.size).toBe(0);
  });
});
