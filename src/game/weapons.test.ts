// The three weapons, ported from the jam build: data, each skill's reach, and the real LMB / RMB slots with a weapon equipped.
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, type CharacterDef, SkillAction } from '../core';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { RigidbodyComponent } from './RigidbodyComponent';
import { CONTENT, DT, makeBody, makeCombat, PLAYER } from './testkit';
import { equip, parseWeapons, WEAPONS, type WeaponDef } from './weapons';

const weapon = (id: string): WeaponDef => WEAPONS.find((w) => w.id === id)!;

function arena(germs: [number, number][], weaponId = 'sword', grants: string[] = [], foe = 'chaser') {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const def: CharacterDef = structuredClone(PLAYER);
  equip(def, PLAYER, weapon(weaponId));
  const p = makeBody(world, new Vector3(0, 0, 0), def, fx);
  for (const g of grants) p.ad.grant(g);
  const chaser = CONTENT.characters.get(foe)!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  p.input.setAim(p.v2(0, 1));
  const run = (s: number, each?: () => void) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      each?.();
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const cast = (id: string) => p.ac.tryStart(new SkillAction(CONTENT.skills.get(id)!, p.ch, { registry: p.registry }));
  const release = () => (p.ac.current as SkillAction).signal('release');
  run(0.1);
  return { p, targets, fx, run, cast, release };
}
const hp = (t: { ch: Character }) => t.ch.get(HealthComponent).hp;
const damage = (t: { ch: Character }) => t.ch.get(HealthComponent).maxHp - hp(t);

describe('weapon data', () => {
  it('has the sword, spear and bow in key order', () => expect(WEAPONS.map((w) => w.id)).toEqual(['sword', 'spear', 'bow']));
  it('every skill a weapon points to exists', () => {
    for (const w of WEAPONS) {
      for (const id of [...w.combo, w.hold, w.secondary, w.secondaryHold]) if (id) expect(CONTENT.skills.has(id), `${w.id}: ${id}`).toBe(true);
    }
  });
  it('a typo in a weapon file fails loudly', () => {
    expect(() => parseWeapons({ 'x.json': { id: 'x', name: 'X', combo: ['a'], secondary: 'b', bogus: 1 } })).toThrow('x.json');
  });
});

describe('sword (prototype swings, new RMB)', () => {
  it('keeps the prototype combo and slot as they were', () => {
    const def = structuredClone(PLAYER);
    equip(def, PLAYER, weapon('sword'));
    expect(def.slots.primary).toEqual(PLAYER.slots.primary);
    expect(def.slots.secondary!.tap).toEqual(['heavy_slam']);
  });
  it('heavy_slam hits all around and out-damages a swing', () => {
    const a = arena([[0, 2.5], [0, -2.5], [8, 0]]);
    a.cast('heavy_slam');
    a.run(0.7);
    expect(damage(a.targets[0]!)).toBeGreaterThan(14);
    expect(damage(a.targets[1]!)).toBeGreaterThan(14);
    expect(damage(a.targets[2]!)).toBe(0);
  });
  it('heavy_slam_charged grows with the charge and is cancelled by a quick release', () => {
    const dmg = (hold: number) => {
      const a = arena([[0, 3.5]]);
      const h = a.targets[0]!.ch.get(HealthComponent);
      h.maxHp = h.hp = 500;
      a.cast('heavy_slam_charged');
      a.run(hold);
      a.release();
      a.run(0.7);
      return damage(a.targets[0]!);
    };
    expect(dmg(0.1)).toBe(0);
    expect(dmg(1.2)).toBeGreaterThan(dmg(0.5));
    expect(dmg(0.5)).toBeGreaterThan(0);
  });
});

describe('spear', () => {
  it('thrust reaches 3.4 m in a narrow lane that a sword arc would miss', () => {
    const a = arena([[0, 3.0], [1.9, 1.5]], 'spear');
    a.cast('spear_thrust_1');
    a.run(0.3);
    expect(damage(a.targets[0]!)).toBe(13);
    expect(damage(a.targets[1]!)).toBe(0);
  });
  it('finisher strikes in place: never moves the owner, reaches 4.8 m, misses beyond it', () => {
    const a = arena([[0, 4.5], [0, 6]], 'spear');
    const z0 = a.p.ch.get(RigidbodyComponent).position.z;
    let maxMove = 0;
    a.cast('spear_lunge');
    for (let i = 0; i < 60; i++) {
      a.run(0.02);
      maxMove = Math.max(maxMove, Math.abs(a.p.ch.get(RigidbodyComponent).position.z - z0));
    }
    expect(maxMove).toBeLessThan(0.01);
    expect(damage(a.targets[0]!)).toBe(24);
    expect(damage(a.targets[1]!)).toBe(0);
  });
  it('charge thrust hits harder the longer it is held, and any release fires it', () => {
    const dmg = (hold: number) => {
      const a = arena([[0, 3]], 'spear', [], 'training_dummy');
      a.cast('spear_charge_thrust');
      a.run(hold);
      a.release();
      a.run(0.5);
      return damage(a.targets[0]!);
    };
    expect(dmg(0.05)).toBeGreaterThan(0);
    expect(dmg(1.2)).toBeGreaterThan(dmg(0.4));
  });
  it('charge thrust is a flurry: 2 * (1 + floor(4 * charge)) thrusts, the last one heavy, with little forward travel', () => {
    // the dummy takes no knockback, so every thrust lands where the first did
    const flurry = (hold: number, after = 1.0) => {
      const a = arena([[0, 2.5]], 'spear', [], 'training_dummy');
      a.cast('spear_charge_thrust');
      a.run(hold);
      a.release();
      a.run(after);
      return { dmg: damage(a.targets[0]!), z: a.p.ch.get(RigidbodyComponent).position.z };
    };
    // release at charge 0.22 / 0.39 / 0.66 / 0.82 / 1.0 (fill 1.1 per s) = 2 / 4 / 6 / 8 / 10 thrusts: light 10 each, the last one 16
    const dmg = (n: number) => (n - 1) * 10 + 16;
    const [quick, third, half, most, full] = [flurry(0.2), flurry(0.35), flurry(0.6), flurry(0.75), flurry(1.2)];
    expect(quick.dmg).toBe(dmg(2));
    expect(third.dmg).toBe(dmg(4));
    expect(half.dmg).toBe(dmg(6));
    expect(most.dmg).toBe(dmg(8));
    expect(full.dmg).toBe(dmg(10));
    expect(full.z).toBeLessThan(2);
    expect(full.z).toBeGreaterThan(0.3);
    // ~0.07 s apart (plus a tick of hitstop each): the full flurry is over in about 0.9 s, and not yet over after 0.5 s
    expect(flurry(1.2, 0.5).dmg).toBeLessThan(dmg(10));
  });
  it('harpoon drags the germ it hits toward the owner, never through it', () => {
    const a = arena([[0, 8]], 'spear');
    a.cast('harpoon');
    a.run(0.8);
    const z = a.targets[0]!.ch.get(RigidbodyComponent).position.z;
    expect(damage(a.targets[0]!)).toBe(10);
    expect(8 - z).toBeGreaterThan(3);
    expect(z).toBeGreaterThan(1);
  });
  it('no spear attack leaves a hit-area decal (the weapon trail and the impact sparks stay)', () => {
    const a = arena([[0, 3]], 'spear');
    for (const id of ['spear_thrust_1', 'spear_thrust_2', 'spear_lunge', 'harpoon']) {
      a.cast(id);
      a.run(1);
    }
    a.cast('spear_charge_thrust');
    a.run(1.3);
    a.release();
    a.run(0.8);
    expect([...a.fx.vfx, ...a.fx.fx].filter((v) => /thrust|swell|swing/.test(v))).toEqual([]);
    expect(a.fx.fx).toContain('dust_puff'); // the finisher's dust stays
  });
  it('the spear skills name no decal look, in the skills or the Skewer mastery', () => {
    const decal = /"vfx":\s*"(thrust\w*|swell)"/;
    for (const id of ['spear_thrust_1', 'spear_thrust_2', 'spear_lunge', 'spear_charge_thrust', 'harpoon']) {
      expect(JSON.stringify(CONTENT.skills.get(id)), id).not.toMatch(decal);
    }
    expect(JSON.stringify(weapon('spear').mastery), 'skewer').not.toMatch(decal);
  });
  it('the harpoon plays the combo finisher clip, its throw on that clip\'s strike frame', () => {
    const clips = CONTENT.tuning.clips;
    expect(clips.states.harpoon).toMatchObject({ clip: 'thrust_3', fit: true });
    expect(clips.states.harpoon!.clip).toBe(clips.states.spear_lunge!.clip);
    const file = clips.files['models/knight_3d.glb']!;
    expect(file.harpoon!.hit).toBe(file.spear_lunge!.hit);
  });
  it('harpoon cannot pull a germ with poise', () => {
    const a = arena([[0, 8]], 'spear');
    a.targets[0]!.ch.get(HealthComponent).poise = 99;
    a.cast('harpoon');
    a.run(0.8);
    expect(a.targets[0]!.ch.get(RigidbodyComponent).position.z).toBeGreaterThan(7.9);
  });
});

describe('bow', () => {
  it.each(['bow_shot', 'bow_charged_arrow', 'volley', 'volley_wide'])('%s roots the player until its interruptible follow', (id) => {
    const states = CONTENT.skills.get(id)!.states;
    const follow = states.findIndex((st) => st.interruptible);
    expect(follow).toBe(states.length - 1);
    for (const st of states.slice(0, follow)) {
      expect(st.steer).toBe(0);
      expect(st.tags?.velocity).toEqual({ forward: 0, hold: true });
    }
  });
  it('bow_shot cannot be fired faster than the sword swings', () => {
    const states = CONTENT.skills.get('bow_shot')!.states;
    const toFollow = states.filter((st) => !st.interruptible).reduce((t, st) => t + Number(st.duration), 0);
    expect(toFollow).toBeGreaterThanOrEqual(0.5);
  });
  it('bow_shot fires an arrow that hits a germ down range', () => {
    const a = arena([[0, 10]], 'bow');
    a.cast('bow_shot');
    a.run(1);
    expect(damage(a.targets[0]!)).toBeGreaterThan(0);
  });
  it('a full draw out-ranges and out-damages a tap shot', () => {
    const dmg = (hold: number, z: number) => {
      const a = arena([[0, z]], 'bow');
      a.cast('bow_charged_arrow');
      a.run(hold);
      a.release();
      a.run(1.5);
      return damage(a.targets[0]!);
    };
    expect(dmg(1, 12)).toBeGreaterThan(dmg(0.3, 12));
    expect(dmg(1, 24)).toBeGreaterThan(0);
  });
  it('any release fires exactly one arrow, and the damage never drops as the hold gets longer', () => {
    const dmgs = [0.05, 0.15, 0.4, 0.7, 1.2].map((hold) => {
      const a = arena([[0, 4]], 'bow');
      const h = a.targets[0]!.ch.get(HealthComponent);
      h.maxHp = h.hp = 500;
      const seen = new Set<object>();
      const watch = () => a.fx.combat.transients.projectiles.forEach((pr) => seen.add(pr));
      a.p.input.press('primary');
      a.run(hold, watch);
      a.p.input.release('primary');
      a.run(1.2, watch);
      expect(seen.size, `release at ${hold}s`).toBe(1);
      return damage(a.targets[0]!);
    });
    expect(dmgs[0]).toBe(7); // a tap stays bow_shot
    expect(dmgs[1]).toBe(7); // a release before 0.25 s is still the tap
    expect(dmgs[2]).toBeGreaterThan(dmgs[0]!);
    for (let i = 1; i < dmgs.length; i++) expect(dmgs[i]).toBeGreaterThanOrEqual(dmgs[i - 1]!);
  });
  it('a tap arrow stops at the first germ, any charged arrow pierces', () => {
    const hit = (hold: number) => {
      const a = arena([[0, 4], [0, 7]], 'bow');
      for (const t of a.targets) t.ch.get(HealthComponent).maxHp = t.ch.get(HealthComponent).hp = 500;
      a.p.input.press('primary');
      a.run(hold);
      a.p.input.release('primary');
      a.run(1.2);
      return a.targets.filter((t) => damage(t) > 0).length;
    };
    expect(hit(0.05)).toBe(1);
    expect(hit(0.15)).toBe(1);
    expect(hit(0.55)).toBe(2);
  });
  it('volley fires a fan that hits germs off to the side, the wide one more of them', () => {
    const a = arena([[0, 8], [4, 8], [-4, 8]], 'bow');
    a.cast('volley');
    a.run(1);
    expect(a.targets.filter((t) => damage(t) > 0).length).toBeGreaterThanOrEqual(2);
    const wide = arena([[0, 8]], 'bow');
    wide.cast('volley_wide');
    wide.run(0.9);
    wide.release();
    wide.run(1);
    expect(damage(wide.targets[0]!)).toBeGreaterThan(0);
  });
});

describe('through the real slots: LMB, hold, RMB', () => {
  it.each([
    ['sword', 'swing_1', 'heavy_slam', [0, 2]],
    ['spear', 'spear_thrust_1', 'harpoon', [0, 3]],
    ['bow', 'bow_shot', 'volley', [0, 6]],
  ] as const)('%s: a click starts its combo, a right click its secondary, both hit a germ', (id, first, secondary, at) => {
    const lmb = arena([[...at]], id);
    lmb.p.input.press('primary');
    lmb.run(0.05);
    lmb.p.input.release('primary');
    lmb.run(0.8);
    expect(lmb.p.events).toContain(first);
    expect(damage(lmb.targets[0]!)).toBeGreaterThan(0);

    const rmb = arena([[...at]], id);
    rmb.p.input.press('secondary');
    rmb.run(0.05);
    rmb.p.input.release('secondary');
    rmb.run(1.2);
    expect(rmb.p.events).toContain(secondary);
    expect(damage(rmb.targets[0]!)).toBeGreaterThan(0);
  });
  it.each([
    ['spear', 'spear_charge_thrust', 'primary', [0, 3]],
    ['bow', 'bow_charged_arrow', 'primary', [0, 6]],
    ['sword', 'heavy_slam_charged', 'secondary', [0, 3]],
    ['bow', 'volley_wide', 'secondary', [0, 6]],
  ] as const)('%s: holding %s charges and releases onto a germ', (id, skill, button, at) => {
    const a = arena([[...at]], id);
    a.p.input.press(button);
    a.run(1.0);
    a.p.input.release(button);
    a.run(1);
    expect(a.p.events).toContain(skill);
    expect(damage(a.targets[0]!)).toBeGreaterThan(0);
  });
});

describe('the hold before a charge starts', () => {
  const equipped = (id: string) => {
    const def: CharacterDef = structuredClone(PLAYER);
    equip(def, PLAYER, weapon(id));
    return def.slots;
  };
  const press = (id: string, held: number) => {
    const a = arena([[0, 3]], id);
    a.p.input.press('primary');
    a.run(held);
    a.p.input.release('primary');
    a.run(1);
    return a;
  };
  it('the bow, spear and sword all charge only after a 0.25 s hold', () => {
    expect(weapon('bow').primaryHoldTime).toBe(0.25);
    expect(weapon('spear').primaryHoldTime).toBe(0.25);
    expect(weapon('sword').primaryHoldTime).toBeUndefined();
    for (const [id, tap, charged] of [['spear', 'spear_thrust_1', 'spear_charge_thrust'], ['bow', 'bow_shot', 'bow_charged_arrow']] as const) {
      const early = press(id, 0.15);
      expect(early.p.events, `${id} at 0.15 s`).toContain(tap);
      expect(early.p.events).not.toContain(charged);
      const late = press(id, 0.35);
      expect(late.p.events, `${id} at 0.35 s`).toContain(charged);
      expect(late.p.events.filter((e) => e === charged)).toHaveLength(1);
      expect(damage(late.targets[0]!)).toBeGreaterThan(0);
    }
    // the sword's slot: the same 0.25 s (its air slam charge), its tap still starts on the press
    expect(equipped('sword').primary).toMatchObject({ holdTime: 0.25 });
    expect(equipped('sword').secondary).toMatchObject({ holdTime: 0.25 });
    expect(equipped('sword').primary!.deferTap).toBeUndefined();
    expect(equipped('bow').primary).toMatchObject({ holdTime: 0.25, deferTap: true });
  });
  it('a release soon after the 0.25 s hold still fires the charged skill', () => {
    for (const [id, charged] of [['spear', 'spear_charge_thrust'], ['bow', 'bow_charged_arrow']] as const) {
      const a = press(id, 0.6);
      expect(a.p.events.filter((e) => e === charged), id).toHaveLength(1);
    }
  });
  it('the knight stays put while the spear charges, with the move keys held', () => {
    const a = arena([[0, 8]], 'spear');
    a.p.input.press('primary');
    a.p.input.setMove(a.p.v2(0, 1));
    a.run(0.6);
    expect((a.p.ac.current as SkillAction).id).toBe('spear_charge_thrust');
    const z1 = a.p.ch.get(RigidbodyComponent).position.z;
    a.run(0.5);
    expect(Math.abs(a.p.ch.get(RigidbodyComponent).position.z - z1)).toBeLessThan(0.05);
  });
});

describe('the sword slam charge', () => {
  it('roots the knight while it gathers, with the move keys held', () => {
    const a = arena([[0, 8]], 'sword');
    a.p.input.press('secondary');
    a.p.input.setMove(a.p.v2(0, 1));
    a.run(0.6);
    expect((a.p.ac.current as SkillAction).id).toBe('heavy_slam_charged');
    const z1 = a.p.ch.get(RigidbodyComponent).position.z;
    a.run(0.5);
    expect(Math.abs(a.p.ch.get(RigidbodyComponent).position.z - z1)).toBeLessThan(0.05);
  });
  it('is cancelled by a dash: no slam, and letting go afterwards does nothing', () => {
    const a = arena([[0, 3]], 'sword');
    a.p.input.press('secondary');
    a.run(0.8);
    expect(a.p.events).toContain('heavy_slam_charged');
    a.p.input.press('dash');
    a.run(0.1);
    expect(a.p.events).toContain('dash');
    const n = a.p.events.length;
    a.p.input.release('secondary');
    a.run(1.2);
    expect(damage(a.targets[0]!)).toBe(0);
    expect(a.p.events.slice(n)).toEqual([]);
  });
});

describe('a charge cut short by a dash', () => {
  const dashed = (id: string, held: number) => {
    const a = arena([[0, 6]], id);
    const seen = new Set<object>();
    const watch = () => a.fx.combat.transients.projectiles.forEach((pr) => seen.add(pr));
    a.p.input.press('primary');
    a.run(held, watch);
    a.p.input.press('dash');
    a.run(0.1, watch);
    return { ...a, arrows: () => seen.size, watch };
  };
  it('the bow looses one arrow at the charge reached, and the dash still happens', () => {
    const a = dashed('bow', 0.8);
    expect(a.p.events).toContain('dash');
    expect(a.p.events.filter((e) => e === 'bow_charged_arrow')).toHaveLength(1);
    a.run(1, a.watch);
    expect(a.arrows()).toBe(1);
    // one arrow at about 0.55 charge (0.8 s hold minus the 0.25 s before it starts, fill 1/s): 7 + 33*0.55 = 25, not the full 40
    expect(damage(a.targets[0]!)).toBeGreaterThan(22);
    expect(damage(a.targets[0]!)).toBeLessThan(29);
  });
  it('the bow looses nothing for a dash during the 0.25 s hold before the charge', () => {
    const a = dashed('bow', 0.15);
    expect(a.p.events).toContain('dash');
    expect(a.p.events).not.toContain('bow_charged_arrow');
    a.run(1, a.watch);
    expect(a.arrows()).toBe(0);
  });
  it('the spear throws no thrusts: the charge is just dropped', () => {
    const a = dashed('spear', 0.8);
    expect(a.p.events).toContain('dash');
    expect(a.p.events).toContain('spear_charge_thrust');
    a.run(1);
    expect(damage(a.targets[0]!)).toBe(0);
  });
  it('letting go after the dash does not release anything either', () => {
    for (const id of ['bow', 'spear']) {
      const a = dashed(id, 0.8);
      const n = a.p.events.length;
      a.p.input.release('primary');
      a.run(0.5);
      expect(a.p.events.slice(n), id).toEqual([]);
    }
  });
});

describe('holding the button keeps charging', () => {
  it.each([
    ['bow', 'bow_charged_arrow', 'bow_shot'],
    ['spear', 'spear_charge_thrust', 'spear_thrust_1'],
  ] as const)('%s: a 5 s hold charges over and over and never falls back to taps', (id, charged, tap) => {
    const a = arena([[0, 3]], id);
    a.p.input.press('primary');
    a.run(5);
    expect(a.p.events.filter((e) => e === charged).length).toBeGreaterThanOrEqual(2);
    expect(a.p.events).not.toContain(tap);
  });
});

describe('a full bow charge', () => {
  it('auto-fires and a continued 4 s hold charges again: 2+ charged arrows, no bow_shot', () => {
    const a = arena([[0, 10]], 'bow');
    const seen = new Set<object>();
    a.p.input.press('primary');
    a.run(4, () => a.fx.combat.transients.projectiles.forEach((pr) => seen.add(pr)));
    expect(a.p.events.filter((e) => e === 'bow_charged_arrow').length).toBeGreaterThanOrEqual(2);
    expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(a.p.events).not.toContain('bow_shot');
  });
});

describe('DNA adaptations apply to every weapon', () => {
  it('Pseudopod Lunge makes spear thrusts lunge too (primary + melee)', () => {
    const reach = (grants: string[]) => {
      const a = arena([[0, 5]], 'spear', grants);
      a.p.input.press('primary');
      a.run(0.05);
      a.p.input.release('primary');
      a.run(0.5);
      return damage(a.targets[0]!);
    };
    expect(reach([])).toBe(0);
    expect(reach(['lunge'])).toBeGreaterThan(0);
  });
  it.each(['sword', 'spear', 'bow'])('a proc (Spore Shot) fires from %s primaries', (id) => {
    const orig = Math.random;
    Math.random = () => 0;
    try {
      const a = arena([[0, 8]], id, ['spore_shot']);
      let peak = 0;
      a.p.input.press('primary');
      a.run(0.05);
      a.p.input.release('primary');
      a.run(0.5, () => (peak = Math.max(peak, a.fx.combat.transients.projectiles.length)));
      expect(peak).toBeGreaterThan(id === 'bow' ? 1 : 0);
    } finally {
      Math.random = orig;
    }
  });
  it('a bind (Charged Slam) still sits on the primary slot of every weapon', () => {
    for (const id of ['sword', 'spear', 'bow']) {
      const a = arena([], id, ['charged_slam']);
      expect(a.p.ad.slot('primary')!.airHold).toBe('charged_slam');
      expect(a.p.ad.slot('secondary')!.tap).toEqual([weapon(id).secondary]);
    }
  });
});
