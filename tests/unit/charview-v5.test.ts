import { describe, expect, it } from 'vitest';
import { MODELS_V5, WEAPONS } from '../../src/charview/layout';

describe('charview ?set=v5', () => {
  it('is one rigged bean six times: rows sword / spear / bow, columns idle / run', () => {
    expect(MODELS_V5).toHaveLength(6);
    expect(new Set(MODELS_V5.map((m) => m.file))).toEqual(new Set(['models/style/v4/bean_s1_rigged.glb']));
    expect(new Set(MODELS_V5.map((m) => m.height))).toEqual(new Set([2]));
    expect(MODELS_V5.map((m) => `${m.cell?.row}:${m.cell?.col}:${m.weapon}:${m.clip}`)).toEqual([
      '0:0:sword:idle', '0:1:sword:run', '1:0:spear:idle', '1:1:spear:run', '2:0:bow:idle', '2:1:bow:run',
    ]);
  });

  it('holds the sword and spear in the right hand and the bow in the left, with the v3 weapon heights', () => {
    expect(WEAPONS.sword.hand).toBe('RightHand');
    expect(WEAPONS.spear.hand).toBe('RightHand');
    expect(WEAPONS.bow.hand).toBe('LeftHand');
    expect([WEAPONS.sword.height, WEAPONS.spear.height, WEAPONS.bow.height]).toEqual([1.5, 3, 1.4]);
  });
});
