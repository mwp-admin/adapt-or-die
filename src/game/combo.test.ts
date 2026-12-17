import { describe, expect, it } from 'vitest';
import { makeBody } from './testkit';

// The player's primary slot from data/characters/player.json driven through rex's
// SlotController with our effects: swing_1 → swing_2 → swing_3, holding keeps attacking.
const started = (events: string[]) => events.filter((e) => e.startsWith('swing'));

describe('primary slot: 3-hit combo and hold to repeat', () => {
  it('taps in the recover window chain swing_1 → swing_2 → swing_3', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.tap('primary');
    t.run(0.4); // swing_1 is interruptible from 0.34 s
    t.input.tap('primary');
    t.run(0.4);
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

  it('mashing is capped by the swing length, not the click rate', () => {
    const t = makeBody();
    t.run(0.1);
    for (let i = 0; i < 10; i++) {
      t.input.tap('primary');
      t.run(0.05);
    }
    expect(started(t.events)).toEqual(['swing_1', 'swing_2']);
  });

  it('holding the button keeps attacking and loops the combo', () => {
    const t = makeBody();
    t.run(0.1);
    t.input.press('primary');
    t.run(1.5);
    expect(started(t.events)).toEqual(['swing_1', 'swing_2', 'swing_3', 'swing_1']);
    t.input.release('primary');
    t.run(1);
    expect(started(t.events)).toHaveLength(4);
    expect(t.ch.overrides.size).toBe(0);
  });
});
