import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readDataDir } from '../core/content/readDataDir';
import { formatMetaError, loadMeta, type MetaContent } from './loader';
import { SAVE_KEY, SaveStore, readSave, type KeyValueStorage } from './save';
import { SAVE_VERSION } from './schema';
import { Town, rollRunLoot, spreadLoot, splitLoot } from './town';

const rawFiles = () => readDataDir('data/meta');
/** The economy tests check the real gating rules, so they run with the step-2 preview switch (`openWorld`) off. */
const files = () => {
  const f = rawFiles() as Record<string, any>;
  f['config.json'] = { ...f['config.json'], openWorld: false };
  return f;
};
const load = (f: Record<string, unknown> = files()): MetaContent => {
  const { meta, errors } = loadMeta(f);
  expect(errors.map(formatMetaError)).toEqual([]);
  return meta!;
};
const errorsOf = (mutate: (f: Record<string, any>) => void) => {
  const f = files() as Record<string, any>;
  mutate(f);
  return loadMeta(f).errors.map(formatMetaError);
};
const mem = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
/** deterministic rng: always the midpoint */
const mid = () => 0.5;

describe('meta data', () => {
  it('real data loads clean', () => {
    const meta = load();
    expect(meta.resources.size).toBe(5);
    expect(meta.buildings.size).toBe(5);
    expect([...meta.buildings.keys()].sort()).toEqual(['adaptation_lab', 'armory', 'heart', 'marrow_gym', 'tree']);
    expect(meta.incursions.size).toBe(3);
  });

  it('every resource has its icon (and ore model, when it names one) under public/', () => {
    for (const r of load().resources.values()) {
      expect(existsSync(`public/${r.icon}`), `${r.id}: public/${r.icon}`).toBe(true);
      if (r.model) expect(existsSync(`public/${r.model}`), `${r.id}: public/${r.model}`).toBe(true);
    }
  });

  it('the starter set is the five locked resources, in inventory order', () => {
    const meta = load();
    expect([...meta.resources.values()].sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map((r) => r.id)).toEqual(['glucose', 'oxygen', 'amino_acid', 'iron', 'calcium']);
    for (const r of meta.resources.values()) expect(r.drop[0]).toBeLessThanOrEqual(r.drop[1]);
  });

  it('a resource file needs foundIn, icon and a drop range; typos fail', () => {
    const bad = (patch: Record<string, unknown>) => errorsOf((f) => { f['resources/iron.json'] = { ...f['resources/iron.json'], ...patch }; });
    expect(bad({ icon: '/icons/iron.png' }).join('\n')).toContain('resources/iron.json › icon');
    expect(bad({ icon: 'icons/iron.jpg' }).join('\n')).toContain('› icon');
    expect(bad({ model: 'models/ore.png' }).join('\n')).toContain('› model');
    expect(bad({ drop: [3, 1] }).join('\n')).toContain('drop must be [min, max]');
    expect(bad({ drop: [0, 1] }).join('\n')).toContain('› drop');
    expect(bad({ foundIn: '' }).join('\n')).toContain('› foundIn');
    expect(bad({ colour: '#fff' }).join('\n')).toContain('colour');
    expect(errorsOf((f) => { const { foundIn: _w, ...rest } = f['resources/iron.json']; f['resources/iron.json'] = rest; }).join('\n')).toContain('› foundIn');
    expect(bad({ description: 'Flavour text.' }).join('\n')).toContain('description');
  });

  it('config names the bosses that have a fight, and every one must be a boss in data/meta/bosses', () => {
    expect(errorsOf((f) => { f['config.json'].implementedBosses = ['ghost']; }).join('\n')).toContain('data/meta/config.json › implementedBosses.0: "ghost" has no data/meta/bosses/ghost.json');
    expect(errorsOf((f) => { f['config.json'].implementedBosses = []; }).length).toBeGreaterThan(0);
  });

  it('adding a resource is one file: it loads, and a cost can name it at once', () => {
    const f = files() as Record<string, any>;
    f['resources/zinc.json'] = { id: 'zinc', name: 'Zinc', foundIn: 'Anywhere.', icon: 'icons/resources/iron.png', color: '#8899aa', drop: [1, 2] };
    f['buildings/armory.json'].levels[1].cost = { zinc: 2 };
    const meta = load(f);
    expect(meta.resources.get('zinc')!.drop).toEqual([1, 2]);
    expect(meta.buildings.get('armory')!.levels[1]!.cost).toEqual({ zinc: 2 });
  });

  it('costs, loot and building output that name an unknown resource fail the load', () => {
    expect(errorsOf((f) => { f['buildings/armory.json'].levels[1].cost = { unobtainium: 1 }; }).join('\n')).toContain('unknown resource "unobtainium"');
    expect(errorsOf((f) => { f['incursions/gut.json'].loot.unobtainium = [1, 2]; }).join('\n')).toContain('unknown resource "unobtainium"');
    expect(errorsOf((f) => { f['blueprints/cytokine_burst.json'].cost = { unobtainium: 1 }; }).join('\n')).toContain('unknown resource "unobtainium"');
    expect(errorsOf((f) => { f['config.json'].startResources = { unobtainium: 1 }; }).join('\n')).toContain('unknown resource "unobtainium"');
    expect(errorsOf((f) => { delete f['resources/iron.json']; }).join('\n')).toContain('unknown resource "iron"'); // iron is still named by costs
  });

  it('rejects typos, unknown refs and unreachable content with file › path: why', () => {
    expect(errorsOf((f) => (f['blueprints/engulf.json'].adaptation = 'x'))).toContain('data/meta/blueprints/engulf.json: set exactly one of "adaptation" or "special"');
    expect(errorsOf((f) => (f['blueprints/engulf.json'].cost = {}))).toContain('data/meta/blueprints/engulf.json › cost: a blueprint you build needs a cost (or set "starter": true)');
    expect(errorsOf((f) => (f['blueprints/acid_grenade.json'].requires = 'adaptation_lab:7'))).toContain('data/meta/blueprints/acid_grenade.json › requires: adaptation_lab only has levels 0-3');
    expect(errorsOf((f) => (f['bosses/gut_worm.json'].blueprint = 'nope'))).toContain('data/meta/bosses/gut_worm.json › blueprint: unknown blueprint "nope"');
    expect(errorsOf((f) => (f['incursions/gut.json'].bosses = ['ghost']))).toContain('data/meta/incursions/gut.json › bosses.0: "ghost" has no data/meta/bosses/ghost.json');
    expect(errorsOf((f) => (f['incursions/lungs.json'].firstBoss = 'gut_worm', f['incursions/lungs.json'].bosses = ['spore_queen']))).toContain('data/meta/incursions/lungs.json › firstBoss: "gut_worm" is not in the boss pool');
    expect(errorsOf((f) => (f['bosses/gut_worm.json'].blueprintTier = 2))).toContain('data/meta/bosses/gut_worm.json: set exactly one of "blueprint" or "blueprintTier"');
    expect(errorsOf((f) => (f['bosses/spore_queen.json'] = { id: 'spore_queen', blueprintTier: 2 }))).toEqual([]); // a tier with no blueprint yet is fine, the drop falls back
    expect(errorsOf((f) => (f['bosses/spore_queen.json'].requires = 'tree:9'))).toContain('data/meta/bosses/spore_queen.json › requires: tree only has levels 0-2');
    expect(errorsOf((f) => delete f['weapons/bow.json'].secondary)[0]).toMatch(/weapons\/bow.json › secondary/);
    expect(errorsOf((f) => (f['buildings/tree.json'].levels[1].cost.oxigen = 5))).toContain('data/meta/buildings/tree.json › levels.1.cost: unknown resource "oxigen"');
    expect(errorsOf((f) => (f['incursions/lungs.json'].colour = 'x'))[0]).toMatch(/incursions\/lungs.json/);
    expect(errorsOf((f) => (f['incursions/lungs.json'].requires = 'tree:9'))).toContain('data/meta/incursions/lungs.json › requires: tree only has levels 0-2');
    expect(errorsOf((f) => (f['incursions/gut.json'].id = 'other'))).toContain('data/meta/incursions/gut.json › id: must equal the file name "gut" (got "other")');
    expect(errorsOf((f) => (f['buildings/armory.json'].levels[0].cost = { iron: 1 }))[0]).toMatch(/level 0 is the ruin/);
    expect(errorsOf((f) => (f['weapons/spear.json'].craft = { building: 'armory', level: 2 }))[0]).toMatch(/does not list "weapon:spear"/);
    expect(errorsOf((f) => delete f['config.json'])).toContain('data/meta/config.json: missing');
    expect(errorsOf((f) => (f['buildings/armory.json'].levels[1].unlocks = []))[0]).toMatch(/weapon:spear|unobtainable/);
  });

  it('region enemies are real germ characters and info text names no invented germs', () => {
    const germs = Object.keys(readDataDir('data/characters')).map((f) => f.replace(/\.json$/, ''));
    const meta = load();
    for (const inc of meta!.incursions.values()) {
      expect(inc.enemies.length).toBeGreaterThan(0);
      for (const e of inc.enemies) expect(germs).toContain(e);
      expect(inc.info.join(' ')).not.toMatch(/coccus|capsid|puffball|fluke|toxin/i);
    }
  });

  it('checks skill and character ids when core content is supplied', () => {
    const { errors } = loadMeta(files(), { skillIds: ['swing_1'], adaptationIds: ['mitosis'], characterIds: ['chaser'] });
    const text = errors.map(formatMetaError).join('\n');
    expect(text).toMatch(/unknown skill "swing_2"/);
    expect(text).toMatch(/unknown skill "heavy_slam"/);
    expect(text).toMatch(/blueprints\/engulf.json › special: unknown skill "engulf"/);
    expect(text).toMatch(/blueprints\/spore_shot.json › adaptation: unknown adaptation "spore_shot"/);
    expect(text).toMatch(/unknown character "capsid_prime"/);
  });
});

describe('openWorld preview switch', () => {
  it('is on in the shipped data: every incursion is open and every boss that has a fight can be rolled at tree level 0', () => {
    const t = new Town(load(rawFiles()));
    expect(t.openIncursions().sort()).toEqual(['brain', 'gut', 'lungs']);
    expect(t.unlockedBosses('gut')).toEqual(['colony_colossus']);
  });

  it('off: the Tree gates the incursions again', () => {
    const t = new Town(load());
    expect(t.openIncursions()).toEqual(['lungs']);
  });
});

describe('town economy', () => {
  it('fresh town: ruins, empty stash, sword, only Lungs open', () => {
    const t = new Town(load());
    expect(t.state.resources).toEqual({});
    expect(t.buildingLevel('armory')).toBe(0);
    expect(t.unlockedIds('weapon')).toEqual(['sword']);
    expect(t.openIncursions()).toEqual(['lungs']);
    expect(t.loadout.weapon).toBe('sword');
  });

  it('upgradeBuilding spends the cost, reports what is missing, and stops at max', () => {
    const t = new Town(load());
    t.debugSetBuilding('tree', 2); // the Armory's levels wait for the World Tree's (below)
    expect(t.upgradeBuilding('armory')).toEqual({ ok: false, reason: 'cantAfford', missing: { oxygen: 6, iron: 1 } });
    t.add({ oxygen: 8, iron: 1 });
    expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
    expect(t.state.resources).toEqual({ oxygen: 2, iron: 0 });
    expect(t.unlockedIds('weapon').sort()).toEqual(['spear', 'sword']);
    t.debugGive(1000);
    t.upgradeBuilding('armory');
    t.upgradeBuilding('armory');
    expect(t.upgradeBuilding('armory')).toEqual({ ok: false, reason: 'maxed' });
    expect(t.upgradeBuilding('nope')).toEqual({ ok: false, reason: 'unknown' });
    expect(t.nextBuildingLevel('armory')).toBeNull();
  });

  it('a failed purchase changes nothing and emits nothing', () => {
    const t = new Town(load());
    let n = 0;
    t.onChange(() => n++);
    t.upgradeBuilding('tree');
    expect(n).toBe(0);
    expect(t.state.resources).toEqual({});
  });

  it('tree levels open incursions', () => {
    const t = new Town(load());
    t.debugGive(100);
    t.upgradeBuilding('tree');
    expect(t.openIncursions()).toEqual(['lungs', 'gut']);
    t.upgradeBuilding('tree');
    expect(t.openIncursions()).toEqual(['lungs', 'gut', 'brain']);
  });

  it('a level with `requires` waits for that building: Armory Ln needs World Tree Ln', () => {
    const t = new Town(load());
    t.debugGive(1000);
    expect(t.buildingRequirement('armory')).toEqual({ building: 'tree', level: 1, text: 'World Tree L1' });
    // rich enough, still refused, nothing spent
    const before = JSON.stringify(t.state);
    expect(t.upgradeBuilding('armory')).toEqual({ ok: false, reason: 'locked' });
    expect(JSON.stringify(t.state)).toBe(before);
    expect(t.buildingLevel('armory')).toBe(0);
    for (const n of [1, 2]) {
      expect(t.upgradeBuilding('tree')).toEqual({ ok: true });
      expect(t.buildingRequirement('armory')).toBeNull();
      expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
      expect(t.buildingLevel('armory')).toBe(n);
      // the next Armory level needs the next Tree level (until the Tree stops)
      expect(t.buildingRequirement('armory')?.text).toBe(n < 2 ? `World Tree L${n + 1}` : undefined);
    }
    // the Tree stops at L2, so Armory L3 needs only Tree L2
    expect(t.buildingLevel('tree')).toBe(2);
    expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
    expect(t.buildingLevel('armory')).toBe(3);
    expect(t.upgradeBuilding('armory')).toEqual({ ok: false, reason: 'maxed' });
  });

  it('the World Tree stops at L2: no L3, nothing to buy at L2, a save with Tree L3 loads at L2, and every L3 is reachable', () => {
    const t = new Town(load());
    t.debugGive(1000);
    expect(t.meta.buildings.get('tree')!.levels).toHaveLength(3);
    expect(t.maxBuildingLevel('tree')).toBe(2);
    expect(t.upgradeBuilding('tree')).toEqual({ ok: true });
    expect(t.upgradeBuilding('tree')).toEqual({ ok: true });
    expect(t.upgradeBuilding('tree')).toEqual({ ok: false, reason: 'maxed' });
    expect(t.nextBuildingLevel('tree')).toBeNull();
    t.debugSetBuilding('tree', 3);
    expect(t.buildingLevel('tree')).toBe(2);
    // no building asks for more than the Tree can give
    for (const b of t.meta.buildings.values()) for (const lv of b.levels) if (lv.requires) expect(Number(lv.requires.split(':')[1]), `${b.id} ${lv.requires}`).toBeLessThanOrEqual(2);
    for (const id of ['armory', 'heart', 'marrow_gym']) {
      for (let i = 0; i < 3; i++) expect(t.upgradeBuilding(id), `${id} L${i + 1}`).toEqual({ ok: true });
      expect(t.buildingLevel(id)).toBe(3);
    }
    const st = Town.freshState(t.meta);
    st.buildings = { tree: 3 };
    expect(readSave(t.meta, JSON.stringify(st))!.buildings.tree).toBe(2);
  });

  it('the requirement field is generic: any building level can name any building', () => {
    const m = load();
    m.buildings.get('marrow_gym')!.levels[1]!.requires = 'armory:1';
    const t = new Town(m);
    t.debugGive(1000);
    expect(t.buildingRequirement('marrow_gym')?.text).toBe('Armory L1');
    expect(t.upgradeBuilding('marrow_gym')).toEqual({ ok: false, reason: 'locked' });
    t.debugSetBuilding('tree', 1);
    t.upgradeBuilding('armory');
    expect(t.upgradeBuilding('marrow_gym')).toEqual({ ok: true });
  });

  it('a Gym perk needs its Gym level, one is picked at a time, and the pick sums into bonuses', () => {
    const t = new Town(load());
    t.debugGive(500);
    expect(t.bonuses()).toEqual({ maxHp: 0, moveSpeed: 0, dashCharges: 0, attackSpeed: 0, dnaGain: 0, damageTaken: 0 });
    expect(t.pickPerk('vitality')).toBe(false); // the Gym is a ruin
    expect(t.perk()).toBeUndefined();
    t.debugSetBuilding('tree', 1);
    t.upgradeBuilding('marrow_gym');
    expect(t.pickPerk('vitality')).toBe(true);
    expect(t.bonuses().maxHp).toBe(30);
    expect(t.pickPerk('swift')).toBe(true); // replaces the first
    expect(t.perk()?.id).toBe('swift');
    expect(t.bonuses()).toEqual({ maxHp: 0, moveSpeed: 0.15, dashCharges: 0, attackSpeed: 0, dnaGain: 0, damageTaken: 0 });
    expect(t.pickPerk('cilia')).toBe(false); // Gym L2
    expect(t.pickPerk('ghost')).toBe(false);
    expect(t.perk()?.id).toBe('swift'); // a refused pick changes nothing
    expect(t.pickPerk(null)).toBe(true);
    expect(t.perk()).toBeUndefined();
  });

  it('each Gym perk changes the one stat it names, by the number in its data', () => {
    const t = new Town(load());
    t.debugUnlockAll();
    const want: Record<string, [string, number]> = {
      vitality: ['maxHp', 30], swift: ['moveSpeed', 0.15], cilia: ['dashCharges', 1], haste: ['attackSpeed', 0.15], metabolism: ['dnaGain', 0.25], thick_membrane: ['damageTaken', -0.2],
    };
    expect(t.perks().map((p) => p.id)).toEqual(Object.keys(want));
    for (const [id, [stat, amount]] of Object.entries(want)) {
      expect(t.pickPerk(id)).toBe(true);
      const b = t.bonuses();
      expect(b[stat as keyof typeof b], id).toBe(amount);
      expect(Object.entries(b).filter(([, v]) => v !== 0), id).toHaveLength(1);
    }
  });

  it('Gym L1/L2/L3 each offer two perks and need World Tree L1/L2/L3', () => {
    const m = load();
    const gym = m.buildings.get('marrow_gym')!;
    expect(gym.levels.slice(1).map((l) => l.requires)).toEqual(['tree:1', 'tree:2', 'tree:2']);
    for (const lv of [1, 2, 3]) expect(m.perks.size && [...m.perks.values()].filter((p) => p.requires === `marrow_gym:${lv}`)).toHaveLength(2);
    const t = new Town(m);
    t.debugGive(500);
    expect(t.upgradeBuilding('marrow_gym')).toEqual({ ok: false, reason: 'locked' }); // needs World Tree L1
    expect(t.buildingRequirement('marrow_gym')?.text).toBe('World Tree L1');
  });

  it('equip only unlocked things; the weapon owns its secondary', () => {
    const t = new Town(load());
    expect(t.equip('weapon', 'spear')).toBe(false);
    expect(t.weapon().secondary).toBe('heavy_slam');
    t.debugGive(100);
    t.debugSetBuilding('tree', 1);
    t.upgradeBuilding('armory');
    expect(t.equip('weapon', 'spear')).toBe(true);
    expect(t.weapon().secondary).toBe('harpoon');
    expect(t.equip('weapon', 'bow')).toBe(false); // armory L2
  });

  it('finishRun: win keeps all ore + boss blueprint, death keeps half (rounded up); bosses drop no resources', () => {
    const win = new Town(load());
    const w = win.finishRun({ incursion: 'lungs', won: true, loot: { oxygen: 7, iron: 1 } });
    expect(w.total).toEqual({ oxygen: 7, iron: 1 });
    expect(w.lost).toEqual({});
    expect(w.blueprints).toEqual(['acid_grenade']);
    expect(win.state.wins).toEqual({ lungs: 1 });
    const dead = new Town(load());
    const r = dead.finishRun({ incursion: 'lungs', won: false, loot: { oxygen: 7, iron: 1 } });
    expect(r.kept).toEqual({ oxygen: 4, iron: 1 }); // 3.5 -> 4, 0.5 -> 1
    expect(r.lost).toEqual({ oxygen: 3 });
    expect(r.produced).toEqual({});
    expect(r.blueprints).toEqual([]); // the boss drop is a win-only drop
    expect(dead.state.resources).toEqual({ oxygen: 4, iron: 1 });
    expect(dead.state.runs).toBe(1);
    expect(dead.state.wins).toEqual({});
    expect(() => dead.finishRun({ incursion: 'x', won: true, loot: {} })).toThrow(/unknown incursion/);
  });

  it('splitLoot: a win keeps all, a death keeps half of each resource rounded up, kept + lost = the haul', () => {
    expect(splitLoot({ iron: 5, oxygen: 1, glucose: 4 }, true, 0.5)).toEqual({ kept: { iron: 5, oxygen: 1, glucose: 4 }, lost: {} });
    expect(splitLoot({ iron: 5, oxygen: 1, glucose: 4 }, false, 0.5)).toEqual({ kept: { iron: 3, oxygen: 1, glucose: 2 }, lost: { iron: 2, glucose: 2 } });
    expect(splitLoot({}, false, 0.5)).toEqual({ kept: {}, lost: {} });
  });

  it('rollRunLoot stays inside the table; spreadLoot keeps the exact total', () => {
    const meta = load();
    for (let i = 0; i < 50; i++) {
      const l = rollRunLoot(meta, 'lungs');
      expect(l.oxygen).toBeGreaterThanOrEqual(10);
      expect(l.oxygen).toBeLessThanOrEqual(14);
      expect(l.iron ?? 0).toBeLessThanOrEqual(4);
    }
    expect(rollRunLoot(meta, 'brain', () => 0).amino_acid).toBeUndefined();
    expect(rollRunLoot(meta, 'brain', () => 0.999).amino_acid).toBe(1);
    const drops = spreadLoot({ oxygen: 9, iron: 2 }, 4);
    expect(drops).toHaveLength(4);
    const sum: Record<string, number> = {};
    for (const d of drops) for (const [r, n] of Object.entries(d)) sum[r] = (sum[r] ?? 0) + n;
    expect(sum).toEqual({ oxygen: 9, iron: 2 });
    expect(spreadLoot({ oxygen: 3 }, 0)).toEqual([]);
  });

  it('M1 loop: first Lungs win affords the Armory, then spear is equipped', () => {
    const meta = load();
    const t = new Town(meta);
    t.finishRun({ incursion: 'lungs', won: true, loot: rollRunLoot(meta, 'lungs', mid) });
    t.debugSetBuilding('tree', 1); // the Armory waits for the World Tree
    expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
    expect(t.equip('weapon', 'spear')).toBe(true);
  });

  // Gale's pacing targets: run 1 buys the Forge win or die; all five L1s in <= 5 runs (every 2nd run a death); first L2 at run 6-10.
  const order = ['tree', 'armory', 'adaptation_lab', 'heart', 'marrow_gym'];
  /** Greedy player: farm the open incursion that pays what the next unbuilt building lacks; every 2nd run is a death. */
  const play = (t: Town, meta: MetaContent, runs: number, goal: () => string | undefined, buy: () => void) => {
    let n = 0;
    while (n < runs && goal()) {
      const want = goal()!;
      const lack = Object.keys(t.missing(t.nextBuildingLevel(want)!.cost));
      const score = (id: string) => lack.filter((r) => r in meta.incursions.get(id)!.loot).length;
      const inc = t.openIncursions().sort((a, b) => score(b) - score(a))[0]!;
      t.finishRun({ incursion: inc, won: (n + 1) % 2 === 1, loot: rollRunLoot(meta, inc, mid) });
      n++;
      buy();
    }
    return n;
  };

  it('pacing: run 1 buys the Forge, win or die', () => {
    const meta = load();
    for (const won of [true, false]) {
      const t = new Town(meta);
      t.finishRun({ incursion: 'lungs', won, loot: rollRunLoot(meta, 'lungs', mid) });
      t.debugSetBuilding('tree', 1); // the Armory waits for the World Tree
      expect(t.upgradeBuilding('armory')).toEqual({ ok: true });
    }
  });

  it('pacing: all five L1s within 6 runs, every 2nd run a death', () => {
    const meta = load();
    const t = new Town(meta);
    const goal = () => order.find((b) => t.buildingLevel(b) === 0);
    const runs = play(t, meta, 30, goal, () => {
      for (const b of order) if (t.buildingLevel(b) === 0) t.upgradeBuilding(b);
    });
    expect(goal()).toBeUndefined();
    // 5 while bosses paid resources; they pay none now, and the real haul comes from ore nodes (re-tune with the node counts)
    expect(runs).toBeLessThanOrEqual(6);
  });

  it('pacing: stem crystals gate L2, first L2 lands on run 6-10', () => {
    const meta = load();
    const t = new Town(meta);
    for (const b of order) expect(JSON.stringify(t.nextBuildingLevel(b)!.cost)).not.toContain('amino_acid');
    const buy = () => {
      for (const b of order) if (t.buildingLevel(b) === 0) t.upgradeBuilding(b);
    };
    let runs = 0;
    const l2Run = (): number => {
      while (runs < 30) {
        // next target: an unbuilt L1, else the L2 that is closest to affordable
        const total = (b: string) => Object.values(t.missing(t.nextBuildingLevel(b)!.cost)).reduce((x, y) => x + y, 0);
        const want = order.find((b) => t.buildingLevel(b) === 0) ?? order.filter((b) => t.buildingLevel(b) === 1 && !t.buildingRequirement(b)).sort((a, b) => total(a) - total(b))[0]!;
        const lack = Object.keys(t.missing(t.nextBuildingLevel(want)!.cost));
        const score = (id: string) => lack.filter((r) => r in meta.incursions.get(id)!.loot).length;
        const inc = t.openIncursions().sort((a, b) => score(b) - score(a))[0]!;
        t.finishRun({ incursion: inc, won: (runs + 1) % 2 === 1, loot: rollRunLoot(meta, inc, mid) });
        runs++;
        buy();
        if (order.some((b) => t.buildingLevel(b) === 1 && t.upgradeBuilding(b).ok)) return runs;
      }
      return runs;
    };
    const at = l2Run();
    expect(at).toBeGreaterThanOrEqual(6);
    // 8 while the Medicine Lab's L2 (no stem crystal, no requirement) was the first one; the Heart's L2 waits for World Tree L2, which costs one
    expect(at).toBeLessThanOrEqual(10);
  });
});

describe('adaptation lab', () => {
  const real = () => new Town(load());

  it('starter blueprints are built from the start and make the DNA pool (~6)', () => {
    const t = real();
    expect(t.adaptationPool().sort()).toEqual(['infection', 'lunge', 'mitosis', 'shockwave_rings', 'spore_shot', 'synapse']);
    expect(t.specialPool()).toEqual([]);
    expect(t.blueprintList().every((e) => e.status === 'built')).toBe(true);
  });

  it('a blueprint goes hidden -> found -> built; the lab level and the cost gate it', () => {
    const t = real();
    expect(t.blueprintStatus('acid_grenade')).toBe('hidden');
    expect(t.buildBlueprint('acid_grenade')).toEqual({ ok: false, reason: 'notFound' });
    expect(t.findBlueprint('acid_grenade')).toBe(true);
    expect(t.findBlueprint('acid_grenade')).toBe(false); // already found
    expect(t.findBlueprint('nope')).toBe(false);
    expect(t.blueprintList().find((e) => e.def.id === 'acid_grenade')).toMatchObject({ status: 'found', locked: true });
    expect(t.buildBlueprint('acid_grenade')).toEqual({ ok: false, reason: 'locked' });
    t.state.buildings.adaptation_lab = 1;
    expect(t.buildBlueprint('acid_grenade')).toEqual({ ok: false, reason: 'cantAfford', missing: { oxygen: 6, glucose: 6 } });
    t.add({ oxygen: 7, glucose: 6 });
    expect(t.buildBlueprint('acid_grenade')).toEqual({ ok: true });
    expect(t.state.resources).toEqual({ oxygen: 1, glucose: 0 });
    expect(t.adaptationPool()).toContain('acid_grenade');
    expect(t.buildBlueprint('acid_grenade')).toEqual({ ok: false, reason: 'maxed' });
    expect(t.buildBlueprint('nope')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('special blueprints feed the special pool, not the adaptation pool', () => {
    const t = real();
    t.debugUnlockAll();
    expect(t.specialPool().sort()).toEqual(['cytokine_burst', 'engulf']);
    expect(t.adaptationPool()).not.toContain('engulf');
  });

  it('boss blueprints drop on a win; found ones stay found and are kept on death', () => {
    const t = real();
    expect(t.finishRun({ incursion: 'lungs', won: true, loot: {} }).blueprints).toEqual(['acid_grenade']);
    expect(t.finishRun({ incursion: 'lungs', won: true, loot: {} }).blueprints).toEqual([]); // nothing new
    const r = t.finishRun({ incursion: 'gut', won: false, loot: {}, blueprints: ['engulf', 'engulf', 'spore_shot', 'nope'] });
    expect(r.blueprints).toEqual(['engulf']); // dedup; starters and unknown ids are not "found"
    expect(t.blueprintStatus('engulf')).toBe('found');
  });

  it('boss roll: first visit is firstBoss, then a roll over the unlocked pool, stable until the run is settled', () => {
    const t = real();
    t.meta.config.implementedBosses = ['colony_colossus', 'capsid_prime', 'spore_queen', 'gut_worm']; // as if all four had a fight
    expect(t.unlockedBosses('lungs')).toEqual(['colony_colossus']); // capsid_prime and spore_queen need tree:1, gut_worm tree:2
    expect(t.bossFor('lungs', () => 0.99)).toBe('colony_colossus');
    t.state.buildings.tree = 2;
    expect(t.unlockedBosses('lungs')).toEqual(['colony_colossus', 'capsid_prime', 'spore_queen', 'gut_worm']);
    expect(t.bossFor('lungs', () => 0.99)).toBe('colony_colossus'); // kept: reopening the card never rerolls
    t.finishRun({ incursion: 'lungs', won: false, loot: {} });
    expect(t.state.nextBoss.lungs).toBeUndefined();
    expect(t.state.visits.lungs).toBe(1);
    expect([0, 0.4, 0.99].map((r) => { const b = t.bossFor('lungs', () => r); delete t.state.nextBoss.lungs; return b; })).toEqual(['colony_colossus', 'capsid_prime', 'gut_worm']);
    expect(t.bossFor('nowhere')).toBeNull();
  });

  it('the blueprint belongs to the boss: a win against gut_worm drops engulf wherever it was fought, a death drops nothing', () => {
    const t = real();
    t.state.buildings.tree = 2;
    expect(t.finishRun({ incursion: 'lungs', won: false, loot: {}, boss: 'gut_worm' }).blueprints).toEqual([]);
    expect(t.finishRun({ incursion: 'lungs', won: true, loot: {}, boss: 'gut_worm' }).blueprints).toEqual(['engulf']);
    expect(t.blueprintStatus('engulf')).toBe('found');
    // a run settles the boss rolled for it when the report doesn't name one
    t.bossFor('gut', () => 0.5);
    const rolled = t.state.nextBoss.gut!;
    const drop = t.meta.bossMeta.get(rolled)!.blueprint!;
    const wasFound = t.blueprintStatus(drop) === 'found';
    expect(t.finishRun({ incursion: 'gut', won: true, loot: {} }).blueprints).toEqual(wasFound ? [] : [drop]);
  });

  it('a tier boss drops one unfound blueprint of that tier', () => {
    const f = files() as Record<string, any>;
    f['blueprints/cytokine_storm.json'] = { ...f['blueprints/cytokine_storm.json'], tier: 3 }; // keep tier 2 to the test blueprint
    f['blueprints/acid_spit.json'] = { id: 'acid_spit', name: 'Acid Spit', tier: 2, adaptation: 'acid_grenade', cost: { glucose: 5 } };
    f['bosses/spore_queen.json'] = { id: 'spore_queen', blueprintTier: 2 };
    const t = new Town(load(f));
    t.state.buildings.tree = 2;
    expect(t.finishRun({ incursion: 'lungs', won: true, loot: {}, boss: 'spore_queen' }).blueprints).toEqual(['acid_spit']);
  });

  it('a tier boss falls back to a lower tier, then to nothing (a boss pays no resources)', () => {
    const f = files() as Record<string, any>;
    f['blueprints/cytokine_storm.json'] = { ...f['blueprints/cytokine_storm.json'], tier: 3 };
    f['bosses/spore_queen.json'] = { id: 'spore_queen', blueprintTier: 2 }; // no tier-2 blueprint exists
    const t = new Town(load(f));
    const tier1 = [...t.meta.blueprints.values()].filter((b) => !b.starter && b.tier === 1 && t.blueprintStatus(b.id) === 'hidden').map((b) => b.id);
    for (let i = 0; i < tier1.length; i++) {
      const w = t.finishRun({ incursion: 'lungs', won: true, loot: {}, boss: 'spore_queen' });
      expect(w.blueprints.length).toBe(1);
    }
    const before = t.resource('amino_acid');
    const last = t.finishRun({ incursion: 'lungs', won: true, loot: {}, boss: 'spore_queen' });
    expect(last.blueprints).toEqual([]);
    expect(last.total).toEqual(last.produced);
    expect(t.resource('amino_acid')).toBe(before + (last.produced.amino_acid ?? 0));
  });

  it('a saved boss that left the pool, has no fight yet or is no longer unlocked is dropped on load', () => {
    const meta = load();
    const st = Town.freshState(meta);
    st.nextBoss = { lungs: 'gut_worm', gut: 'ghost', nowhere: 'spore_queen' };
    st.visits = { lungs: 2, nowhere: 5 };
    const out = readSave(meta, JSON.stringify(st))!;
    expect(out.nextBoss).toEqual({}); // gut_worm is in the pool but has no fight yet; unknown bosses and parts go too
    expect(new Town(meta, out).bossFor('lungs')).toBe('colony_colossus');
    expect(out.visits).toEqual({ lungs: 2 });
  });

  it('rollBlueprint draws only unfound blueprints, lower tiers likelier, null when none left', () => {
    const t = real();
    const first = t.rollBlueprint(() => 0)!;
    expect(t.blueprintStatus(first)).toBe('hidden');
    expect(t.meta.blueprints.get(first)!.tier).toBe(1);
    expect(t.rollBlueprint(() => 0.999)).toBe('engulf'); // last unfound one in file order
    for (const b of t.meta.blueprints.keys()) t.findBlueprint(b);
    expect(t.rollBlueprint()).toBeNull();
  });

  it('boosts add up over the buildings at their current level (none today)', () => {
    expect(real().boost('nothing')).toBe(0);
  });
});

describe('save', () => {
  it('runs played and the best run survive a reload', () => {
    const meta = load();
    const s = mem();
    const a = new SaveStore(s).load(meta);
    a.town.recordRun({ kills: 12, seconds: 80 });
    a.town.recordRun({ kills: 5, seconds: 200 });
    const b = new SaveStore(s).load(meta);
    expect(b.status).toBe('loaded');
    expect(b.town.state.runs).toBe(2);
    expect(b.town.state.best).toEqual({ kills: 12, seconds: 200, depth: 1 });
  });

  it('a v3 save loads as the current version: runs kept, best starts empty', () => {
    const meta = load();
    const { best: _b, ...v3 } = { ...Town.freshState(meta), version: 3, runs: 4 };
    const out = readSave(meta, JSON.stringify(v3))!;
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.runs).toBe(4);
    expect(out.best).toEqual({ kills: 0, seconds: 0, depth: 0 });
  });

  it('a save from a newer version resets instead of loading', () => {
    const meta = load();
    expect(readSave(meta, JSON.stringify({ ...Town.freshState(meta), version: SAVE_VERSION + 1 }))).toBeNull();
  });

  it('fresh -> autosaves on change -> loads back identical', () => {
    const meta = load();
    const s = mem();
    const a = new SaveStore(s).load(meta);
    expect(a.status).toBe('fresh');
    a.town.add({ oxygen: 12, iron: 3 });
    a.town.upgradeBuilding('armory');
    a.town.equip('weapon', 'spear');
    a.town.setFlag('introSeen');
    const b = new SaveStore(s).load(meta);
    expect(b.status).toBe('loaded');
    expect(b.town.state).toEqual(a.town.state);
    expect(b.town.flag('introSeen')).toBe(true);
  });

  it('corrupt, wrong-shape and future-version saves reset to fresh and keep the bad text', () => {
    const meta = load();
    for (const bad of ['{not json', '[]', JSON.stringify({ version: 1, resources: 'x' }), JSON.stringify({ ...Town.freshState(meta), version: 99 })]) {
      const s = mem();
      s.setItem(SAVE_KEY, bad);
      const r = new SaveStore(s).load(meta);
      expect(r.status).toBe('reset');
      expect(r.town.state).toEqual(Town.freshState(meta));
      expect(s.getItem(`${SAVE_KEY}.bad`)).toBe(bad);
    }
  });

  it('sanitises against changed data: unknown ids dropped, levels clamped, locked loadout falls back', () => {
    const meta = load();
    const st = Town.freshState(meta);
    st.resources = { oxygen: 5, unobtainium: 9 };
    st.buildings = { tree: 99, ghost_hut: 2 };
    st.wins = { lungs: 1, atlantis: 3 };
    st.loadout = { weapon: 'spear', perk: 'haste' }; // nothing built, so not unlocked
    st.blueprints = { acid_grenade: 'found', spore_shot: 'built', ghost_bp: 'built' };
    const out = readSave(meta, JSON.stringify(st))!;
    expect(out.resources).toEqual({ oxygen: 5 });
    expect(out.buildings.tree).toBe(2);
    expect(out.buildings.ghost_hut).toBeUndefined();
    expect(out.wins).toEqual({ lungs: 1 });
    expect(out.loadout).toEqual({ weapon: 'sword' });
    expect(out.blueprints).toEqual({ acid_grenade: 'found' }); // starters are never stored, unknown ids dropped
  });

  it('migrates a v5 save quietly: worn armor and bought Gym levels go, the weapon stays', () => {
    const meta = load();
    const v5 = { ...Town.freshState(meta), version: 5, upgrades: { membrane: 2, cilia: 1 }, loadout: { weapon: 'sword', armor: 'chitin_plate' } } as Record<string, unknown>;
    const out = readSave(meta, JSON.stringify(v5))!;
    expect(out.version).toBe(SAVE_VERSION);
    expect(out).not.toHaveProperty('upgrades');
    expect(out.loadout).toEqual({ weapon: 'sword' });
  });

  it('the picked perk survives a reload; one the Gym no longer offers is dropped', () => {
    const meta = load();
    const s = mem();
    const a = new SaveStore(s).load(meta);
    a.town.debugSetBuilding('marrow_gym', 2);
    a.town.pickPerk('haste');
    const b = new SaveStore(s).load(meta);
    expect(b.town.perk()?.id).toBe('haste');
    expect(b.town.state.loadout).toEqual({ weapon: 'sword', perk: 'haste' });
    b.town.debugSetBuilding('marrow_gym', 0);
    expect(new SaveStore(s).load(meta).town.state.loadout).toEqual({ weapon: 'sword' });
  });

  it('there is no armor anywhere in the data', () => {
    const meta = load();
    expect(JSON.stringify([...meta.buildings.values()]).toLowerCase()).not.toMatch(/\barmor\b|chitin|spiked/);
    expect(meta).not.toHaveProperty('armor');
    expect(meta).not.toHaveProperty('upgrades');
  });

  it('migrates a v1 save: secondary/special leave the loadout, blueprints start empty', () => {
    const meta = load();
    const v1 = { ...Town.freshState(meta), version: 1, loadout: { weapon: 'sword', secondary: 'heavy_slam', special: 'engulf' } } as Record<string, unknown>;
    delete v1.blueprints;
    v1.buildings = { tree: 1, bone_forge: 2, gene_lab: 3 };
    const out = readSave(meta, JSON.stringify(v1))!;
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.best).toEqual({ kills: 0, seconds: 0, depth: 0 });
    expect(out.visits).toEqual({});
    expect(out.loadout).toEqual({ weapon: 'sword' });
    expect(out.blueprints).toEqual({});
    expect(out.buildings.tree).toBe(1);
    expect(out.buildings.armory).toBe(0);
  });

  it('discovered: a fresh town knows its starting stash, add/finishRun/discover widen it', () => {
    const meta = load();
    const t = new Town(meta);
    expect(t.state.discovered).toEqual(Object.keys(meta.config.startResources));
    t.add({ calcium: 2 });
    expect(t.isDiscovered('calcium')).toBe(true);
    expect(t.isDiscovered('iron')).toBe(false);
    t.discover('iron');
    t.discover('ghost'); // unknown ids are ignored
    expect(t.discoveredResources().map((r) => r.id)).toContain('iron');
    expect(t.discoveredResources().map((r) => r.id)).not.toContain('ghost');
    // a run's haul is a discovery, kept or lost
    const u = new Town(meta);
    u.finishRun({ incursion: 'lungs', won: false, loot: { amino_acid: 2 } });
    expect(u.resource('amino_acid')).toBe(1);
    expect(u.isDiscovered('amino_acid')).toBe(true);
  });

  it('discovered resources keep their data order and stay listed at 0 after spending', () => {
    const meta = load();
    const t = new Town(meta);
    t.add({ calcium: 1, glucose: 1, iron: 1 });
    expect(t.discoveredResources().map((r) => r.id)).toEqual(['glucose', 'oxygen', 'iron', 'calcium'].filter((r) => t.isDiscovered(r)));
    t.state.resources.calcium = 0;
    expect(t.discoveredResources().map((r) => r.id)).toContain('calcium');
  });

  it('a v4 save migrates: held resources count as discovered, unknown ids are dropped, a stale list is sanitised', () => {
    const meta = load();
    const { discovered: _d, ...v4 } = { ...Town.freshState(meta), version: 4, resources: { iron: 3, oxygen: 0, stem_crystal: 2 } };
    const out = readSave(meta, JSON.stringify(v4))!;
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.resources).toEqual({ iron: 3, oxygen: 0 });
    expect(out.discovered).toEqual(['iron']);
    const v5 = { ...Town.freshState(meta), discovered: ['glucose', 'ghost'], resources: { iron: 1 } };
    expect(readSave(meta, JSON.stringify(v5))!.discovered.sort()).toEqual(['glucose', 'iron']);
  });

  it('a throwing storage never breaks the game', () => {
    const meta = load();
    const boom: KeyValueStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('x'); } };
    const store = new SaveStore(boom);
    const { town, status } = store.load(meta);
    expect(status).toBe('fresh');
    expect(() => { town.add({ oxygen: 1 }); store.clear(); }).not.toThrow();
  });

  it('debugReset wipes and the wipe is saved', () => {
    const meta = load();
    const s = mem();
    const { town } = new SaveStore(s).load(meta);
    town.debugGive();
    town.debugUnlockAll();
    expect(town.buildingLevel('tree')).toBe(2);
    town.debugReset();
    expect(JSON.parse(s.getItem(SAVE_KEY)!)).toEqual(Town.freshState(meta));
  });

  it('debug setters clamp, ignore unknown ids and save at once', () => {
    const meta = load();
    const s = mem();
    const { town } = new SaveStore(s).load(meta);
    const saved = () => JSON.parse(s.getItem(SAVE_KEY)!) as ReturnType<typeof Town.freshState>;
    town.debugSetResource('iron', 42.7);
    expect(saved().resources.iron).toBe(42);
    town.debugSetResource('iron', -5);
    expect(saved().resources.iron).toBe(0);
    town.debugSetResource('nope', 5);
    expect(saved().resources.nope).toBeUndefined();
    town.debugSetAllResources(999);
    for (const id of meta.resources.keys()) expect(saved().resources[id]).toBe(999);
    for (const id of meta.resources.keys()) expect(saved().discovered).toContain(id);
    town.debugSetDiscovered('iron', false);
    expect(saved().discovered).not.toContain('iron');
    town.debugSetDiscovered('iron', true);
    expect(saved().discovered).toContain('iron');
    town.debugSetDiscovered('nope', true);
    expect(saved().discovered).not.toContain('nope');
    town.debugSetBuilding('armory', 2);
    expect(saved().buildings.armory).toBe(2);
    town.debugSetBuilding('armory', 99);
    expect(saved().buildings.armory).toBe(town.maxBuildingLevel('armory'));
    town.debugSetBuilding('armory', 0);
    expect(saved().buildings.armory).toBe(0);
  });
});
