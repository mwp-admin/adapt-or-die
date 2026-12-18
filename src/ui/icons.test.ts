import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../game/weapons';
import { ICONS } from './icons';

describe('ability bar icons', () => {
  it('every weapon says how its LMB and RMB look, with icons that are drawn', () => {
    for (const w of WEAPONS) {
      expect(w.hud, w.id).toBeDefined();
      for (const slot of [w.hud!.primary, w.hud!.secondary]) expect(ICONS[slot.icon], `${w.id}: ${slot.icon}`).toBeDefined();
    }
  });
  it('the buttons that are not weapon-owned have theirs', () => {
    for (const name of ['dash', 'special', 'boss']) expect(ICONS[name], name).toBeDefined();
  });
});
