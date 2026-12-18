import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta, type MetaContent } from '../meta/loader';
import { SAVE_KEY, SaveStore, type KeyValueStorage } from '../meta/save';
import { Town } from '../meta/town';
import { costText, perkRows, upgradeView, weaponRows } from './buildingModel';

const meta = (): MetaContent => {
  const { meta: m, errors } = loadMeta(readDataDir('data/meta'));
  expect(errors).toEqual([]);
  return m!;
};
const mem = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const view = (t: Town, id: string) => {
  const v = upgradeView(t, id);
  if (!v || v.kind !== 'upgrade') throw new Error(`${id} has no upgrade`);
  return v;
};

describe('data: rebuild costs', () => {
  it('every level above 0 costs materials from the resource registry, and nothing else', () => {
    const m = meta();
    for (const b of m.buildings.values()) {
      expect(b.levels.length, `${b.id} has L0..L3 (the World Tree stops at L2)`).toBe(b.id === 'tree' ? 3 : 4);
      expect(Object.keys(b.levels[0]!.cost), `${b.id} L0 is the ruin, free`).toEqual([]);
      for (const lv of b.levels.slice(1)) {
        expect(Object.keys(lv.cost).length, `${b.id} level costs something`).toBeGreaterThan(0);
        for (const [r, n] of Object.entries(lv.cost)) {
          expect(m.resources.has(r), `${b.id}: "${r}" is a registered resource`).toBe(true);
          expect(n).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('a fresh save', () => {
  it('has every building ruined, offering only Rebuild', () => {
    const t = new Town(meta());
    for (const id of t.meta.buildings.keys()) {
      expect(t.buildingLevel(id)).toBe(0);
      const v = view(t, id);
      expect(v.verb).toBe('Rebuild');
      expect(v.toLevel).toBe(1);
    }
  });

  it('keeps every building service off until level 1', () => {
    const t = new Town(meta());
    expect(t.isUnlocked('weapon', 'sword')).toBe(false);
    t.debugSetAllResources(999);
    t.debugSetBuilding('tree', 1);
    expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
    expect(t.isUnlocked('weapon', 'spear')).toBe(true);
  });
});

describe('upgradeView', () => {
  it('shows the other building a level waits for, and the button is off until it is built', () => {
    const t = new Town(meta());
    t.debugSetAllResources(999);
    const locked = view(t, 'armory');
    expect(locked.needs).toBe('World Tree L1');
    expect(locked.canBuy).toBe(false);
    expect(locked.rows.every((r) => !r.short)).toBe(true); // rich enough: only the requirement holds it
    // met: no line, the button is live
    t.upgradeBuilding('tree');
    expect(view(t, 'armory').needs).toBeUndefined();
    expect(view(t, 'armory').canBuy).toBe(true);
    // L2 asks for Tree L2
    t.upgradeBuilding('armory');
    expect(view(t, 'armory').needs).toBe('World Tree L2');
  });

  it('lists the next level cost as have/need, in resource order, and flags what is short', () => {
    const t = new Town(meta());
    t.debugSetAllResources(0);
    t.debugSetBuilding('tree', 1);
    t.add({ oxygen: 6 });
    const v = view(t, 'armory'); // L1: oxygen 6, iron 1
    expect(v.rows.map((r) => [r.id, costText(r), r.short])).toEqual([
      ['oxygen', '6/6', false],
      ['iron', '0/1', true],
    ]);
    expect(v.canBuy).toBe(false);
    t.add({ iron: 1 });
    const ok = view(t, 'armory');
    expect(ok.rows.every((r) => !r.short)).toBe(true);
    expect(ok.canBuy).toBe(true);
  });

  it('names and icons come from the registry', () => {
    const t = new Town(meta());
    const r = view(t, 'armory').rows[0]!;
    const def = t.meta.resources.get(r.id)!;
    expect([r.name, r.icon, r.color]).toEqual([def.name, def.icon, def.color]);
  });

  it('is null for an unknown building and maxed at level 3', () => {
    const t = new Town(meta());
    expect(upgradeView(t, 'nope')).toBeNull();
    t.debugSetBuilding('armory', 3);
    expect(upgradeView(t, 'armory')).toEqual({ kind: 'maxed' });
  });
});

describe('buying L0 -> L3', () => {
  it('takes exactly the cost, one level per purchase, then stops', () => {
    const t = new Town(meta());
    t.debugSetAllResources(999);
    t.debugSetBuilding('tree', 2); // each Gym level needs the same World Tree level (L3 waits for L2: the Tree stops there)
    for (let level = 0; level < 3; level++) {
      const v = view(t, 'marrow_gym');
      expect(v.verb).toBe(level === 0 ? 'Rebuild' : 'Upgrade');
      expect(v.toLevel).toBe(level + 1);
      const before = { ...t.state.resources };
      const cost = t.nextBuildingLevel('marrow_gym')!.cost;
      expect(t.upgradeBuilding('marrow_gym')).toEqual({ ok: true });
      expect(t.buildingLevel('marrow_gym')).toBe(level + 1);
      for (const r of Object.keys(before)) expect(t.resource(r)).toBe(before[r]! - (cost[r] ?? 0));
    }
    expect(upgradeView(t, 'marrow_gym')).toEqual({ kind: 'maxed' });
    expect(t.upgradeBuilding('marrow_gym')).toEqual({ ok: false, reason: 'maxed' });
  });

  it('refuses when short: nothing is spent and the level stays', () => {
    const t = new Town(meta());
    t.debugSetAllResources(0);
    t.debugSetBuilding('tree', 1);
    t.add({ oxygen: 5, iron: 1 });
    const before = JSON.stringify(t.state);
    expect(t.upgradeBuilding('armory')).toEqual({ ok: false, reason: 'cantAfford', missing: { oxygen: 1 } });
    expect(JSON.stringify(t.state)).toBe(before);
  });

  it('one building at a time: the others stay ruined', () => {
    const t = new Town(meta());
    t.debugSetAllResources(999);
    t.debugSetBuilding('tree', 1);
    t.upgradeBuilding('marrow_gym');
    expect(t.buildingLevel('marrow_gym')).toBe(1);
    for (const id of t.meta.buildings.keys()) if (id !== 'marrow_gym' && id !== 'tree') expect(t.buildingLevel(id)).toBe(0);
  });

  it('writes the save on a purchase and reloads at the new level', () => {
    const m = meta();
    const storage = mem();
    const { town } = new SaveStore(storage).load(m);
    town.debugSetAllResources(50);
    town.upgradeBuilding('tree');
    const saved = JSON.parse(storage.data.get(SAVE_KEY)!) as { buildings: Record<string, number>; resources: Record<string, number> };
    expect(saved.buildings.tree).toBe(1);
    const again = new SaveStore(storage).load(m).town;
    expect(again.buildingLevel('tree')).toBe(1);
    expect(again.resource('oxygen')).toBe(town.resource('oxygen'));
  });

  it('tells the screen: a purchase notifies subscribers, a refusal does not', () => {
    const t = new Town(meta());
    let n = 0;
    t.onChange(() => n++);
    t.upgradeBuilding('marrow_gym');
    expect(n).toBe(0);
    t.debugSetAllResources(999);
    t.debugSetBuilding('tree', 1);
    n = 0;
    t.upgradeBuilding('marrow_gym');
    expect(n).toBe(1);
  });
});

describe('the weapon list at the Armory', () => {
  it('a fresh save has the spear equipped and the others locked behind Armory levels', () => {
    const t = new Town(meta());
    expect(weaponRows(t, 'armory').map((w) => [w.id, w.state, w.need])).toEqual([
      ['spear', 'equipped', undefined],
      ['sword', 'locked', 'Armory L1'],
      ['bow', 'locked', 'Armory L2'],
    ]);
    expect(weaponRows(t, 'armory').map((w) => w.key)).toEqual([1, 2, 3]);
    expect(weaponRows(t, 'tree')).toEqual([]);
  });

  it('a crafted weapon can be equipped, a locked one cannot, and the pick is saved', () => {
    const m = meta();
    const storage = mem();
    const t = new SaveStore(storage).load(m).town;
    expect(t.equip('weapon', 'sword')).toBe(false);
    t.debugSetBuilding('armory', 2);
    expect(weaponRows(t, 'armory').map((w) => w.state)).toEqual(['equipped', 'owned', 'owned']);
    expect(t.equip('weapon', 'bow')).toBe(true);
    expect(weaponRows(t, 'armory').map((w) => w.state)).toEqual(['owned', 'owned', 'equipped']);
    expect(new SaveStore(storage).load(m).town.weapon().id).toBe('bow');
  });
});

describe('weapon masteries at the Armory', () => {
  it('each weapon row names its perk: off with the level it needs until the Armory is L3, then on', () => {
    const t = new Town(meta());
    t.debugSetBuilding('armory', 2);
    expect(weaponRows(t, 'armory').map((w) => [w.mastery?.name, w.mastery?.on, w.mastery?.need])).toEqual([
      ['Skewer', false, 'Armory L3'],
      ['Cleave', false, 'Armory L3'],
      ['Split', false, 'Armory L3'],
    ]);
    t.debugSetBuilding('armory', 3);
    expect(weaponRows(t, 'armory').map((w) => [w.mastery?.on, w.mastery?.need])).toEqual([[true, undefined], [true, undefined], [true, undefined]]);
  });
});

describe('the perk list at the Gym', () => {
  it('lists the six perks in order with their numbers keys; the ones the Gym level has not opened are locked with where they open', () => {
    const t = new Town(meta());
    expect(perkRows(t, 'marrow_gym').map((p) => [p.id, p.key, p.state, p.need])).toEqual([
      ['vitality', 1, 'locked', 'Gym L1'], ['swift', 2, 'locked', 'Gym L1'],
      ['cilia', 3, 'locked', 'Gym L2'], ['haste', 4, 'locked', 'Gym L2'],
      ['metabolism', 5, 'locked', 'Gym L3'], ['thick_membrane', 6, 'locked', 'Gym L3'],
    ]);
    expect(perkRows(t, 'armory')).toEqual([]);
    expect(perkRows(t, 'nope')).toEqual([]);
  });

  it('a built Gym level opens its two perks, one is picked at a time, and the pick is saved', () => {
    const m = meta();
    const storage = mem();
    const t = new SaveStore(storage).load(m).town;
    t.debugSetBuilding('marrow_gym', 2);
    expect(perkRows(t, 'marrow_gym').map((p) => p.state)).toEqual(['owned', 'owned', 'owned', 'owned', 'locked', 'locked']);
    expect(t.pickPerk('haste')).toBe(true);
    expect(t.pickPerk('swift')).toBe(true);
    expect(perkRows(t, 'marrow_gym').map((p) => p.state)).toEqual(['owned', 'picked', 'owned', 'owned', 'locked', 'locked']);
    expect(new SaveStore(storage).load(m).town.perk()?.id).toBe('swift');
  });
});
