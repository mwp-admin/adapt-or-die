import { describe, expect, it } from 'vitest';
import { keyActions, mouseActions, padActions } from './promptInput';

describe('promptInput', () => {
  it('maps keys and mouse buttons to the actions the game binds them to', () => {
    expect(keyActions('KeyW')).toEqual(['move']);
    expect(keyActions('ArrowLeft')).toEqual(['move']);
    expect(keyActions('Space')).toEqual(['dash']);
    expect(keyActions('KeyE')).toEqual(['special', 'interact']);
    expect(keyActions('Digit2')).toEqual([]); // the weapon is picked in the Armory, no key switches it
    expect(keyActions('KeyQ')).toEqual([]);
    expect(mouseActions(0)).toEqual(['primary']);
    expect(mouseActions(2)).toEqual(['secondary']);
    expect(mouseActions(1)).toEqual([]);
  });

  it('pad buttons count on the press, not while held; a pushed stick is movement', () => {
    const none = Array(8).fill(false) as boolean[];
    const rt = none.map((_, i) => i === 7);
    expect(padActions(rt, [0, 0], none)).toEqual(['primary']);
    expect(padActions(rt, [0, 0], rt)).toEqual([]);
    expect(padActions(none, [0.1, 0.1], none)).toEqual([]);
    expect(padActions(none, [0.8, 0], none)).toEqual(['move']);
    const a = none.map((_, i) => i === 0);
    expect(padActions(a, [0, 0], none)).toEqual(['dash', 'interact']);
  });
});
