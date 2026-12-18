import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from './loader';
import { levelSizeText, runSetup } from './runSetup';
import { Town } from './town';

const town = () => new Town(loadMeta(readDataDir('data/meta')).meta!);

describe('run setup', () => {
  it('each incursion carries its own level size, tint and threat', () => {
    const t = town();
    const [lungs, gut, brain] = ['lungs', 'gut', 'brain'].map((id) => runSetup(t, id));
    expect(lungs!.level!.chambers).toEqual([3, 4]);
    expect(gut!.level!.chambers).toEqual([4, 5]);
    expect(new Set([lungs, gut, brain].map((s) => s!.tint!.color)).size).toBe(3);
    expect([lungs!.threat, gut!.threat, brain!.threat]).toEqual([1, 2, 3]);
  });

  it('a run holds the resources of its incursion, all of them defined', () => {
    const t = town();
    for (const id of ['lungs', 'gut', 'brain']) {
      const { resources } = runSetup(t, id);
      expect(resources.length).toBeGreaterThan(0);
      for (const r of resources) expect(t.meta.resources.has(r)).toBe(true);
    }
  });

  it('the first Lungs visit is the Colony Colossus; the rolled boss stays until the run is settled', () => {
    const t = town();
    expect(runSetup(t, 'lungs').boss).toBe('colony_colossus');
    const gutBoss = runSetup(t, 'gut').boss;
    for (let i = 0; i < 5; i++) expect(runSetup(t, 'gut').boss).toBe(gutBoss);
  });

  it('every boss fights as the Colony Colossus until the others exist', () => {
    const t = town();
    t.meta.config.implementedBosses.push('gut_worm'); // as if its fight were registered but not built yet
    t.state.nextBoss.gut = 'gut_worm';
    const s = runSetup(t, 'gut');
    expect(s.boss).toBe('gut_worm');
    expect(s.fightBoss).toBe('colony_colossus');
  });

  it('a settled run rolls the next visit anew and counts the run', () => {
    const t = town();
    runSetup(t, 'gut');
    t.finishRun({ incursion: 'gut', won: false, loot: {}, kills: 7, seconds: 40 });
    expect(t.state.nextBoss.gut).toBeUndefined();
    expect(t.state.visits.gut).toBe(1);
    expect(t.state.runs).toBe(1);
    expect(t.state.best).toEqual({ kills: 7, seconds: 40, depth: 1 });
  });

  it('size text', () => {
    expect(levelSizeText({ chambers: [3, 4], branches: [1, 1] })).toBe('3-4 chambers, 1 side branches');
    expect(levelSizeText(null)).toContain('chambers');
  });

  it('unknown incursion throws', () => {
    expect(() => runSetup(town(), 'atlantis')).toThrow(/unknown incursion/);
  });
});
