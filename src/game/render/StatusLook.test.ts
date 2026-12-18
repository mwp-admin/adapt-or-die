import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { stepCharacter } from '../combat/HitstopComponent';
import { StatusComponent } from '../effects/status';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { StatusLook } from './StatusLook';

describe('StatusLook: a status is readable on the germ', () => {
  const setup = () => {
    const fx = makeCombat();
    const g = makeBody(new PhysicsWorld(), new Vector3(0, 0, 0), CONTENT.characters.get('chaser')!, fx);
    const puffs: { recipe: string; color: string }[] = [];
    const sounds: string[] = [];
    const look = new StatusLook(() => CONTENT.tuning.statuses, (recipe, _at, o) => puffs.push({ recipe, color: o.color }), (name) => sounds.push(name));
    const comp = g.ch.add(new StatusComponent(fx.combat));
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        stepCharacter(g.ch, DT);
        look.step(DT, { ch: g.ch, x: 0, y: 0, z: 0, mid: 0.5 });
      }
    };
    return { g, comp, puffs, sounds, run };
  };

  it('a plain germ shows nothing', () => {
    const { puffs, run } = setup();
    run(1);
    expect(puffs).toEqual([]);
  });

  it('each status puffs its own recipe in its own colour, on its own beat, while it lasts, and stops after', () => {
    for (const [id, d] of Object.entries(CONTENT.tuning.statuses.statuses)) {
      const { comp, g, puffs: all, run } = setup();
      comp.apply(id, 1, 0, g.ch);
      run(1);
      const puffs = all.filter((p) => p.recipe !== d.apply?.recipe);
      expect(puffs.length, id).toBeGreaterThanOrEqual(Math.floor(1 / d.look.every) - 1);
      expect(puffs.length, id).toBeLessThanOrEqual(Math.ceil(1 / d.look.every) + 1);
      expect(new Set(puffs.map((p) => p.recipe)), id).toEqual(new Set([d.look.recipe]));
      expect(new Set(puffs.map((p) => p.color)), id).toEqual(new Set([d.look.color]));
      const n = puffs.length;
      run(1);
      expect(puffs.length, `${id} after it ended`).toBe(n);
    }
  });

  it('a status the data does not list (infected, acid) draws nothing of its own', () => {
    const { comp, g, puffs, run } = setup();
    comp.apply('infected', 1, 3, g.ch);
    run(0.8);
    expect(puffs).toEqual([]);
  });

  it('a status landing gets its apply beat once: a burst of its recipe in its colour and its sound; a refresh does not repeat it', () => {
    for (const [id, d] of Object.entries(CONTENT.tuning.statuses.statuses)) {
      expect(d.apply, `${id} has an apply beat`).toBeDefined();
      const { comp, g, puffs, sounds, run } = setup();
      comp.apply(id, 2, 0, g.ch);
      run(0.5);
      expect(sounds, id).toEqual([d.apply!.sfx]);
      expect(puffs.filter((p) => p.recipe === d.apply!.recipe), id).toEqual([{ recipe: d.apply!.recipe, color: d.look.color }]);
      comp.apply(id, 2, 0, g.ch);
      run(0.5);
      expect(sounds, `${id} refreshed`).toHaveLength(1);
    }
  });

  it('a status that ends and lands again gets the beat again', () => {
    const { comp, g, sounds, run } = setup();
    comp.apply('poisoned', 0.3, 0, g.ch);
    run(0.6);
    comp.apply('poisoned', 1, 0, g.ch);
    run(0.2);
    expect(sounds).toHaveLength(2);
  });
});

describe('the new-systems feel is wired in data', () => {
  const t = CONTENT.tuning;
  it('every apply beat names a real sound preset and a real particle recipe', () => {
    for (const [id, d] of Object.entries(t.statuses.statuses)) {
      if (!d.apply) continue;
      expect(t.sfx.presets[d.apply.sfx], `${id} sfx`).toBeDefined();
      expect(t.particles.recipes[d.apply.recipe], `${id} recipe`).toBeDefined();
      expect(t.particles.recipes[d.look.recipe], `${id} look`).toBeDefined();
    }
  });
  it('every arc variant has its own sound preset', () => {
    const names = Object.values(t.arc.variants).map((v) => v.sfx);
    for (const n of names) expect(t.sfx.presets[n ?? ''], String(n)).toBeDefined();
    expect(new Set(names).size).toBe(names.length);
  });
  it('the shop, perk and elite beats exist', () => {
    for (const e of ['shopBuy', 'perkPick', 'shopDeny']) expect(t.sfx.events[e], e).toBeDefined();
    for (const n of ['shop_buy', 'perk_pick', 'elite_spawn']) expect(t.sfx.presets[n], n).toBeDefined();
    for (const r of ['shaper_buy', 'perk_pick', 'elite_spawn', 'elite_aura', 'arc_hit']) expect(t.particles.recipes[r], r).toBeDefined();
  });
});
