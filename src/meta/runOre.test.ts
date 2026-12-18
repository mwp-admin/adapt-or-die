import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { CONTENT } from '../game/testkit';
import { generateLevel } from '../world/level';
import { loadMeta } from './loader';
import { runSetup } from './runSetup';
import { resourcePool, seededRng } from './sites';
import { Town } from './town';

const meta = () => loadMeta(readDataDir('data/meta')).meta!;

/** The ore a run on this setup would hold: the level main.ts generates for it. */
const oreOf = (resources: readonly string[], seed: number) => generateLevel(CONTENT.rooms, CONTENT.tuning.level, seed, { tune: CONTENT.tuning.ore, resources }).ore;

describe('what a run drops is what its card lists', () => {
  it('every ore node of a site run is one of the site\'s listed resources, and each listed one can drop', () => {
    const t = new Town(meta());
    let nodes = 0;
    for (let visit = 1; visit <= 12; visit++) {
      t.rerollSites(seededRng(visit));
      for (const inc of t.meta.incursions.values()) {
        for (const site of t.sitesFor(inc.id, seededRng(visit))) {
          const setup = runSetup(t, inc.id, site.id);
          expect(setup.resources, `${site.id} run list`).toEqual(site.resources);
          const listed = new Set(site.resources);
          const dropped = new Set<string>();
          for (let seed = 1; seed <= 6; seed++) {
            for (const n of oreOf(setup.resources, visit * 100 + seed)) {
              expect(listed.has(n.resource), `${site.id} (${[...listed]}) dropped ${n.resource}`).toBe(true);
              dropped.add(n.resource);
              nodes++;
            }
          }
          expect([...dropped].sort(), `${site.id} over six levels`).toEqual([...listed].sort());
        }
      }
    }
    expect(nodes).toBeGreaterThan(500);
  });

  it('a run with no site holds the part\'s own ore pool, which is what its region card lists', () => {
    const t = new Town(meta());
    for (const inc of t.meta.incursions.values()) {
      const setup = runSetup(t, inc.id);
      expect(setup.resources, `${inc.id} run list`).toEqual(resourcePool(inc));
      for (const n of oreOf(setup.resources, 5)) expect(resourcePool(inc)).toContain(n.resource);
    }
  });
});
