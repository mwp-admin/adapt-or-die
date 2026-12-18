// Weapon-aware upgrades: what each weapon's skills are made of, and that the pool (rolled parts and hand-made cards) only offers what fits it.
import { describe, expect, it } from 'vitest';
import { fits, rollAdaptation } from '../core/adapt/generate';
import { CONTENT } from './testkit';
import { WEAPONS, weaponKit, type WeaponDef } from './weapons';

const kitOf = (id: string) => weaponKit(WEAPONS.find((w) => w.id === id) as WeaponDef, CONTENT.skills);
const GEN = CONTENT.tuning.gen;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** every sig a weapon's kit can roll over many seeds (risky ones too) */
function sigs(kit: ReadonlySet<string>): { sigs: Set<string>; descs: string[] } {
  const out = new Set<string>();
  const descs: string[] = [];
  const rand = seeded(7);
  for (let i = 0; i < 1500; i++) {
    const r = rollAdaptation(GEN, `r${i}`, rand, { kit });
    out.add(r.sig);
    descs.push(r.def.desc);
  }
  return { sigs: out, descs };
}

describe('weapon kits', () => {
  it('sword and spear swing and bow shoots; only the sword slams', () => {
    expect(kitOf('sword')).toContain('swing');
    expect(kitOf('sword')).toContain('primary:swing');
    expect(kitOf('sword')).not.toContain('projectile');
    expect(kitOf('spear')).toContain('primary:swing');
    expect(kitOf('spear')).toContain('projectile'); // the harpoon
    expect(kitOf('spear')).not.toContain('primary:projectile');
    expect(kitOf('bow')).toContain('primary:projectile');
    expect(kitOf('bow')).not.toContain('swing');
    expect(kitOf('bow')).not.toContain('primary:swing');
    expect(kitOf('bow')).not.toContain('slam');
  });

  it('fits: every need must be in the kit; no kit means everything fits', () => {
    expect(fits(['swing'], new Set(['swing', 'melee']))).toBe(true);
    expect(fits(['swing', 'projectile'], new Set(['swing']))).toBe(false);
    expect(fits([], new Set())).toBe(true);
    expect(fits(['swing'], undefined)).toBe(true);
  });
});

describe('the rolled pool follows the weapon', () => {
  it('a bow is never offered swing boosts, swing triggers or the swing drawback', () => {
    const { sigs: s, descs } = sigs(kitOf('bow'));
    for (const swingy of ['boost:wide_swings', 'boost:long_swings', 'boost:heavy_swings', 'boost:shove']) expect(s.has(swingy), swingy).toBe(false);
    expect([...s].some((x) => x.startsWith('hit+') || x.startsWith('swing+'))).toBe(false);
    expect(descs.some((d) => /swing/i.test(d))).toBe(false);
    expect(s.has('boost:multishot')).toBe(true);
    expect([...s].some((x) => x.startsWith('shoot+'))).toBe(true);
  });

  it('a sword is never offered projectile boosts or shot triggers', () => {
    const { sigs: s, descs } = sigs(kitOf('sword'));
    expect(s.has('boost:multishot')).toBe(false);
    expect(s.has('boost:chain')).toBe(false);
    expect([...s].some((x) => x.startsWith('shot_hit+') || x.startsWith('shoot+'))).toBe(false);
    expect(descs.some((d) => /\bshot\b|shoot/i.test(d) && !/spore|needle|glob|zap/i.test(d))).toBe(false);
    expect(s.has('boost:wide_swings')).toBe(true);
    expect([...s].some((x) => x.startsWith('hit+'))).toBe(true);
  });

  it('weapon-neutral parts stay on every weapon', () => {
    for (const w of ['sword', 'spear', 'bow']) {
      const { sigs: s } = sigs(kitOf(w));
      for (const neutral of ['boost:proc_chance', 'boost:proc_damage']) expect(s.has(neutral), `${w} ${neutral}`).toBe(true);
      expect([...s].some((x) => x.startsWith('dash+'))).toBe(true);
    }
  });

  it('no kit given rolls the whole pool (as before)', () => {
    const rand = seeded(3);
    const all = new Set<string>();
    for (let i = 0; i < 1500; i++) all.add(rollAdaptation(GEN, `r${i}`, rand).sig);
    expect(all.has('boost:wide_swings') && all.has('boost:multishot')).toBe(true);
  });
});

describe('hand-made cards', () => {
  it('projectile cards need a projectile in the kit', () => {
    for (const id of ['mitosis', 'synapse']) expect(CONTENT.adaptations.get(id)!.needs, id).toEqual(['projectile']);
    expect(fits(CONTENT.adaptations.get('mitosis')!.needs, kitOf('sword'))).toBe(false);
    expect(fits(CONTENT.adaptations.get('mitosis')!.needs, kitOf('bow'))).toBe(true);
    // a sword that owns spore shot (a projectile card) can use them
    const withSpore = kitOf('sword');
    for (const t of CONTENT.adaptations.get('spore_shot')!.tags) withSpore.add(t);
    expect(fits(CONTENT.adaptations.get('mitosis')!.needs, withSpore)).toBe(true);
  });

  it('the other hand-made cards fit every weapon', () => {
    for (const a of CONTENT.adaptations.values()) {
      if (a.id === 'mitosis' || a.id === 'synapse') continue;
      for (const w of ['sword', 'spear', 'bow']) expect(fits(a.needs, kitOf(w)), `${a.id} on ${w}`).toBe(true);
    }
  });
});
