import { describe, expect, it } from 'vitest';
import { buildDeathCard } from '../deathCard';
import { CONTENT } from '../testkit';

const cfg = CONTENT.tuning.deathcard;
const card = (won: boolean, ore: { id: string; name: string; color: string; kept: number; lost: number }[]) =>
  buildDeathCard(cfg, { time: 60, won, chambers: 2, totalChambers: 3, kills: 5, dna: 4, ore }, [], new Map());

describe('the ore recap', () => {
  it('lists kept ore, and what a death left behind', () => {
    const win = card(true, [{ id: 'iron', name: 'Iron', color: '#c0583a', kept: 5, lost: 0 }]);
    expect(win.ore.map((o) => o.text)).toEqual(['Iron  +5']);
    expect(win.ore[0]!.lost).toBe(false);
    const dead = card(false, [{ id: 'iron', name: 'Iron', color: '#c0583a', kept: 3, lost: 2 }]);
    expect(dead.ore.map((o) => o.text)).toEqual(['Iron  +3  (2 lost)']);
    expect(dead.ore[0]!.lost).toBe(true);
  });

  it('says so when nothing was picked up', () => {
    const m = card(false, []);
    expect(m.ore).toEqual([]);
    expect(m.noOre).toBe(cfg.noOre);
  });
});
