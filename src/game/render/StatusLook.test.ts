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
    const look = new StatusLook(() => CONTENT.tuning.statuses, (recipe, _at, o) => puffs.push({ recipe, color: o.color }));
    const comp = g.ch.add(new StatusComponent(fx.combat));
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        stepCharacter(g.ch, DT);
        look.step(DT, { ch: g.ch, x: 0, y: 0, z: 0, mid: 0.5 });
      }
    };
    return { g, comp, puffs, run };
  };

  it('a plain germ shows nothing', () => {
    const { puffs, run } = setup();
    run(1);
    expect(puffs).toEqual([]);
  });

  it('each status puffs its own recipe in its own colour, on its own beat, while it lasts, and stops after', () => {
    for (const [id, d] of Object.entries(CONTENT.tuning.statuses.statuses)) {
      const { comp, g, puffs, run } = setup();
      comp.apply(id, 1, 0, g.ch);
      run(1);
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
});
