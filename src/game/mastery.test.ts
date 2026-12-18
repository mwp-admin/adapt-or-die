// The Armory's L3 weapon masteries: Sword Cleave, Spear Skewer, Bow Split. Each is a partial skill in the weapon's file, laid over the skill by `setSkillPatches`.
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, type CharacterDef, SkillAction } from '../core';
import { Skill } from '../core/content/schema';
import { mergeExtends } from '../core/content/loader';
import { masteryOf } from '../meta/schema';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, makeCombat, PLAYER } from './testkit';
import { equip, WEAPONS, type WeaponDef } from './weapons';

const weapon = (id: string): WeaponDef => WEAPONS.find((w) => w.id === id)!;
const hp = (t: { ch: Character }) => t.ch.get(HealthComponent).hp;

/** The player with `weaponId` and (optionally) its mastery on, facing +z, and one dummy per spot (a dummy takes no knockback, so it stays where it was put). */
function arena(weaponId: string, spots: [number, number][], mastery: boolean) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const def: CharacterDef = structuredClone(PLAYER);
  equip(def, PLAYER, weapon(weaponId));
  const p = makeBody(world, new Vector3(0, 0, 0), def, fx);
  if (mastery) p.ad.setSkillPatches(weapon(weaponId).mastery!.skills);
  const dummy = CONTENT.characters.get('training_dummy')!;
  const targets = spots.map(([x, z]) => {
    const t = makeBody(world, new Vector3(x, 0, z), dummy, fx);
    const h = t.ch.get(HealthComponent);
    h.maxHp = h.hp = 1000;
    return t;
  });
  p.input.setAim(p.v2(0, 1));
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  /** casts the skill as the player's own build of it (with the mastery laid over) */
  const cast = (id: string) => p.ac.tryStart(new SkillAction(p.ad.skill(id), p.ch, { registry: p.registry, spawn: p.ad.spawn }));
  const release = () => (p.ac.current as SkillAction).signal('release');
  run(0.1);
  const dealt = () => targets.map((t) => 1000 - hp(t));
  return { p, targets, run, cast, release, dealt };
}

describe('weapon mastery data', () => {
  it('every weapon has one, and its patched skills are still valid skills', () => {
    for (const w of WEAPONS) {
      expect(w.mastery, w.id).toBeDefined();
      for (const [id, patch] of Object.entries(w.mastery!.skills)) {
        const file = CONTENT.skills.get(id);
        expect(file, `${w.id}: ${id}`).toBeDefined();
        const r = Skill.safeParse(mergeExtends(file, patch));
        expect(r.success, `${w.id}: ${id}: ${r.success ? '' : r.error.message}`).toBe(true);
      }
    }
  });
  it('a weapon has its mastery from Armory L3 on', () => {
    expect(masteryOf(weapon('sword'), 2)).toBeUndefined();
    expect(masteryOf(weapon('sword'), 3)?.name).toBe('Cleave');
  });
});

describe('sword Cleave', () => {
  const finisher = (mastery: boolean, spots: [number, number][]) => {
    const a = arena('sword', spots, mastery);
    a.cast('swing_3');
    a.run(0.8);
    return a.dealt();
  };
  it('the finisher hits only in front without it', () => {
    const [front, behind, side] = finisher(false, [[0, 1.5], [0, -1.5], [1.6, -0.9]]);
    expect(front).toBeGreaterThan(0);
    expect(behind).toBe(0);
    expect(side).toBe(0);
  });
  it('the finisher hits all around with it, for the same damage', () => {
    const [front, behind, side] = finisher(true, [[0, 1.5], [0, -1.5], [1.6, -0.9]]);
    expect(front).toBeGreaterThan(0);
    expect(behind).toBe(front);
    expect(side).toBe(front);
  });
  it('the first two swings are not touched', () => {
    const a = arena('sword', [[0, -1.5]], true);
    a.cast('swing_1');
    a.run(0.8);
    expect(a.dealt()[0]).toBe(0);
  });
});

describe('spear Skewer', () => {
  const flurry = (mastery: boolean, hold: number) => {
    const a = arena('spear', [[0, 2.5], [0, 5.5], [0, 8], [3, 3]], mastery);
    a.cast('spear_charge_thrust');
    a.run(hold);
    a.release();
    a.run(1.5);
    return a.dealt();
  };
  it('a full flurry ends with a thrust that pierces every germ in the line, and not the one beside it', () => {
    const plain = flurry(false, 1.2);
    const skewer = flurry(true, 1.2);
    expect(plain[2]).toBe(0); // the flurry's own thrusts do not reach 8 m
    expect(skewer[0]).toBeGreaterThan(plain[0]!);
    expect(skewer[1]).toBeGreaterThan(plain[1]!);
    expect(skewer[2]).toBe(34);
    expect(skewer[3]).toBe(plain[3]);
  });
  it('a flurry that was not charged all the way has no extra thrust', () => {
    expect(flurry(true, 0.75)).toEqual(flurry(false, 0.75));
  });
});

describe('bow Split', () => {
  const shoot = (mastery: boolean, spots: [number, number][], hold = 1.1) => {
    const a = arena('bow', spots, mastery);
    a.cast('bow_charged_arrow');
    a.run(hold);
    a.release();
    a.run(1.5);
    return a.dealt();
  };
  // the first germ is on the aim line; the other two stand off it, where the two split arrows go
  const spots: [number, number][] = [[0, 5], [3.2, 9], [-3.2, 9]];
  it('the arrow flies on through its germs without it, and the germs off the line are not hit', () => {
    const d = shoot(false, spots);
    expect(d[0]).toBeGreaterThan(0);
    expect(d[1]).toBe(0);
    expect(d[2]).toBe(0);
  });
  it('the first germ hit splits it in three: the germs off the line are hit, the first one only once', () => {
    const plain = shoot(false, spots);
    const split = shoot(true, spots);
    expect(split[0]).toBe(plain[0]);
    expect(split[1]).toBeGreaterThan(0);
    expect(split[2]).toBe(split[1]);
    expect(split[1]).toBeLessThan(split[0]!); // each split arrow does less than the full one
  });
  it('an arrow that hits nothing does not split', () => {
    const d = shoot(true, [[3.2, 9], [-3.2, 9]]);
    expect(d).toEqual([0, 0]);
  });
});
