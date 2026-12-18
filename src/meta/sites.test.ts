import { describe, expect, it } from 'vitest';
import layout from '../scenes/body_map.layout.json';
import shapes from '../scenes/body_map.shapes.json';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from './loader';
import { readSave } from './save';
import { levelSizeText, runSetup } from './runSetup';
import { MAX_SITES, resourcePool, rollSites, seededRng, siteLevel } from './sites';
import { Town } from './town';

const meta = () => loadMeta(readDataDir('data/meta')).meta!;
const town = () => new Town(meta());

describe('bosses that have a fight', () => {
  it('only the Colony Colossus is implemented today, and every body part still lists the others in its data pool', () => {
    const m = meta();
    expect(m.config.implementedBosses).toEqual(['colony_colossus']);
    for (const inc of m.incursions.values()) expect(inc.bosses.length).toBeGreaterThan(1);
  });

  it('every boss a site or a visit rolls is implemented (many seeds, every body part, every building level)', () => {
    const m = meta();
    const real = new Set(m.config.implementedBosses);
    for (const open of [true, false]) {
      for (let tree = 0; tree <= 3; tree++) {
        const t = new Town(m);
        t.meta.config.openWorld = open;
        t.state.buildings.tree = tree;
        for (const id of m.incursions.keys()) {
          expect(t.unlockedBosses(id).every((b) => real.has(b)), `${id} pool`).toBe(true);
          for (let seed = 0; seed < 40; seed++) {
            for (const s of rollSites(m.incursions.get(id)!, t.unlockedBosses(id), MAX_SITES, seededRng(seed), seed % 2 === 0)) expect(real.has(s.boss), `${id} site ${s.id}`).toBe(true);
            const boss = t.bossFor(id, seededRng(seed));
            if (boss) expect(real.has(boss)).toBe(true);
            delete t.state.nextBoss[id];
          }
        }
      }
    }
  });

  it('town.sitesFor (the body map and the chain legs) never rolls an unimplemented boss, and a kept roll for one is dropped', () => {
    const m = meta();
    const t = new Town(m);
    for (let i = 0; i < 30; i++) {
      for (const id of m.incursions.keys()) {
        for (const s of t.sitesFor(id, seededRng(i))) expect(s.boss).toBe('colony_colossus');
      }
      t.state.siteSeed = i;
      t.state.sites = {};
    }
    t.state.nextBoss.gut = 'gut_worm'; // an old save kept one
    expect(t.bossFor('gut')).toBe('colony_colossus');
  });

  it('an old save that kept a site or a boss without a fight loads without it (the part rolls new ones)', () => {
    const m = meta();
    const st = new Town(m).state;
    st.nextBoss = { gut: 'gut_worm', lungs: 'colony_colossus' };
    const sites = new Town(m).sitesFor('gut', seededRng(3));
    st.sites = { gut: sites.map((s) => ({ ...s, boss: 'spore_queen' })), lungs: new Town(m).sitesFor('lungs', seededRng(4)) };
    const out = readSave(m, JSON.stringify(st))!;
    expect(out.nextBoss).toEqual({ lungs: 'colony_colossus' });
    expect(Object.keys(out.sites)).toEqual(['lungs']);
  });
});
const seeded = (n: number) => seededRng(n);

describe('run sites', () => {
  it('every body part rolls 4-6 sites, each with 2-3 resources from its pool and a boss from its pool', () => {
    const t = town();
    for (const inc of t.meta.incursions.values()) {
      const sites = t.sitesFor(inc.id, seeded(7));
      expect(sites.length).toBeGreaterThanOrEqual(4);
      expect(sites.length).toBeLessThanOrEqual(6);
      for (const s of sites) {
        expect(s.resources.length).toBeGreaterThanOrEqual(2);
        expect(s.resources.length).toBeLessThanOrEqual(3);
        expect(new Set(s.resources).size).toBe(s.resources.length);
        for (const r of s.resources) expect(resourcePool(inc)).toContain(r);
        expect(inc.bosses).toContain(s.boss);
      }
      expect(new Set(sites.map((s) => s.id)).size).toBe(sites.length);
      expect(new Set(sites.map((s) => s.slot)).size).toBe(sites.length);
    }
  });

  it('the zoomed map has a spot for every site', () => {
    expect(layout.siteSlots.length).toBeGreaterThanOrEqual(MAX_SITES);
    for (const inc of town().meta.incursions.values()) expect(inc.sites.count[1]).toBeLessThanOrEqual(layout.siteSlots.length);
  });

  it('a site is named after the map spot it sits on, and every spot name is the picture\'s', () => {
    const t = town();
    const regions = shapes.regions as Record<string, { sites: { area: string }[] }>;
    for (const inc of t.meta.incursions.values()) {
      const spots = regions[inc.id]?.sites.map((x) => x.area);
      if (!spots) continue;
      expect(inc.sites.names, `${inc.id}: names must follow the spots of body_map.shapes.json`).toEqual(spots);
      for (let seed = 1; seed <= 20; seed++) {
        for (const site of rollSites(inc, inc.bosses, MAX_SITES, seeded(seed))) expect(site.name).toBe(spots[site.slot]);
      }
    }
  });

  it('the same seed rolls the same sites; another seed rolls others', () => {
    const inc = meta().incursions.get('gut')!;
    const bosses = inc.bosses;
    const a = rollSites(inc, bosses, MAX_SITES, seeded(1));
    expect(rollSites(inc, bosses, MAX_SITES, seeded(1))).toEqual(a);
    expect(rollSites(inc, bosses, MAX_SITES, seeded(2))).not.toEqual(a);
  });

  it('sites are kept until the next return to town, and a reload keeps them', () => {
    const t = town();
    const first = t.sitesFor('lungs');
    expect(t.sitesFor('lungs', () => 0.123)).toEqual(first); // asking again never rerolls
    const reloaded = readSave(t.meta, JSON.stringify(t.state))!;
    expect(new Town(t.meta, reloaded).sitesFor('lungs')).toEqual(first);
    t.rerollSites();
    expect(t.state.sites).toEqual({});
    const again = t.sitesFor('lungs');
    expect(again).not.toEqual(first);
  });

  it('a save from before sites loads with none, and sites of a removed boss or resource are dropped', () => {
    const t = town();
    const { sites: _s, siteSeed: _seed, ...old } = t.state;
    const loaded = readSave(t.meta, JSON.stringify(old))!;
    expect(loaded.sites).toEqual({});
    t.sitesFor('gut');
    const bad = JSON.parse(JSON.stringify(t.state));
    bad.sites.gut[0].resources = ['unobtainium'];
    expect(readSave(t.meta, JSON.stringify(bad))!.sites.gut).toBeUndefined();
  });

  it('the first Lungs visit has the Colony Colossus on its first site', () => {
    const t = town();
    expect(t.sitesFor('lungs')[0]!.boss).toBe('colony_colossus');
  });

  it('runSetup carries the site\'s resources, boss and size into the run', () => {
    const t = town();
    const site = t.sitesFor('gut', seeded(3)).find((s) => s.boss !== 'colony_colossus') ?? t.sitesFor('gut')[0]!;
    const s = runSetup(t, 'gut', site.id);
    expect(s.site).toBe(site.id);
    expect(s.resources).toEqual(site.resources);
    expect(s.boss).toBe(site.boss);
    expect(s.fightBoss).toBe('colony_colossus'); // only the Colossus fights until step 5
    expect(s.name).toContain(site.name);
    expect(s.level).toEqual(siteLevel(t.meta.incursions.get('gut')!.level!, site.size));
    expect(() => runSetup(t, 'gut', 'gut_99')).toThrow(/unknown site/);
    expect(runSetup(t, 'gut').resources).toEqual(resourcePool(t.meta.incursions.get('gut')!).filter((r) => t.meta.resources.has(r))); // a run without a site takes the part's pool, the list its region card shows
  });

  it('size moves chambers, half as many branches and packs, inside the limits', () => {
    const level = { chambers: [4, 5], branches: [1, 2], packs: 8 } as const;
    expect(siteLevel(level as never, 0)).toEqual({ chambers: [4, 5], branches: [1, 2], packs: 8 });
    expect(siteLevel(level as never, 1)).toEqual({ chambers: [5, 6], branches: [1, 2], packs: 10 });
    expect(siteLevel(level as never, -2)).toEqual({ chambers: [2, 3], branches: [0, 1], packs: 4 });
    expect(levelSizeText(siteLevel(level as never, 1))).toContain('5-6 chambers');
  });
});
