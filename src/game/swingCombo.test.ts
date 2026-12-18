import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Character, EffectDef } from '../core';
import { WEAPONS } from './weapons';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { swingRadius } from './render/WeaponFx';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

// The sword: a 3-hit combo (swing_1, swing_2, then the finisher), the finisher plays the swing_2 clip, and every swing is as big as its
// hit area; no decal is drawn, the weapon's own trail is the look (data/tuning/weaponfx.json `reach`).
const sword = WEAPONS.find((w) => w.id === 'sword')!;
const strike = (id: string): EffectDef => CONTENT.skills.get(id)!.states.find((s) => s.name === 'strike')!.effects!.find((e) => e.type === 'swing')! as EffectDef;
const COMBO = ['swing_1', 'swing_2', 'swing_3'];

describe('the sword combo', () => {
  it('is swing_1, swing_2, then the finisher, and the finisher is the last hit', () => {
    expect(sword.combo).toEqual(COMBO);
    expect(CONTENT.characters.get('player')!.slots.primary!.tap).toEqual(COMBO);
  });

  it('the finisher plays the swing_2 clip; the first two have their own', () => {
    const states = CONTENT.tuning.clips.states;
    expect(states.swing_1!.clip).toBeUndefined();
    expect(states.swing_2!.clip).toBeUndefined();
    expect(states.swing_3!.clip).toBe('swing_2');
    expect(CONTENT.tuning.clips.files['models/knight_3d.glb']!.swing_3).toEqual(CONTENT.tuning.clips.files['models/knight_3d.glb']!.swing_2);
  });

  it('keeps the finisher damage, knockback, sound and Cleave mastery', () => {
    const f = strike('swing_3');
    expect(f).toMatchObject({ damage: 30, knockback: 9 });
    const sfx = CONTENT.skills.get('swing_3')!.states[1]!.effects!.find((e) => e.type === 'sfx');
    expect(sfx?.sfx).toBe('sword_finisher');
    expect(sword.mastery!.skills.swing_3).toEqual({ states: [{}, { effects: [{ arc: 360 }] }] });
  });
});

describe('the swing size', () => {
  it('the first two swings are 2.8 m / 140 degrees, the finisher 3.2 m / 180', () => {
    for (const id of ['swing_1', 'swing_2']) expect(strike(id), id).toMatchObject({ radius: 2.8, arc: 140 });
    expect(strike('swing_3')).toMatchObject({ radius: 3.2, arc: 180 });
  });

  it('draws no decal: the strike asks for no vfx look and nothing is spawned for it', () => {
    for (const id of COMBO) expect(strike(id).vfx, id).toBe('none');
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(), undefined, fx);
    p.run(0.1);
    for (const id of COMBO) {
      p.cast(id);
      p.run(0.7);
    }
    expect(fx.vfx).toEqual([]);
  });

  it('the trail is sized from the same number as the hit', () => {
    for (const id of COMBO) {
      expect(swingRadius(CONTENT.skills.get(id)!), id).toBe(strike(id).radius);
      expect(CONTENT.tuning.weaponfx.skills[id]!.reach, id).toBeDefined();
    }
  });

  /** Player at the origin facing +Z; which of the germs (hp 30) a swing hurt. */
  const hits = (id: string, germs: [number, number][]) => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(), undefined, fx);
    const chaser = CONTENT.characters.get('chaser')!;
    const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
    for (let i = 0; i < Math.round(0.1 / DT); i++) for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
    p.cast(id);
    for (let i = 0; i < Math.round(0.35 / DT); i++) for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
    return targets.map((t) => (t.ch as Character).get(HealthComponent).hp < 30);
  };

  it('the hit area is the sector: in at 2.6 m, out at 3.6, 60 degrees off yes and 100 off no', () => {
    const at = (dist: number, deg: number): [number, number] => [dist * Math.sin((deg * Math.PI) / 180), dist * Math.cos((deg * Math.PI) / 180)];
    expect(hits('swing_1', [at(2.6, 0), at(3.6, 0), at(2, 60), at(2, 105)])).toEqual([true, false, true, false]);
    // the finisher reaches further and wraps wider
    expect(hits('swing_3', [at(3.0, 0), at(4.0, 0), at(2, 80), at(2, 120)])).toEqual([true, false, true, false]);
  });
});
