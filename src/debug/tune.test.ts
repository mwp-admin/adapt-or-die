import { describe, expect, it } from 'vitest';
import { ContentStore } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { LiveData } from './liveData';
import { TUNABLES, Tuner, getAt, setAt } from './tune';

function setup() {
  const files = readDataDir('data');
  const store = ContentStore.load(files).store!;
  const data = new LiveData(files, store);
  return { store, data, tuner: new Tuner(data) };
}

describe('paths', () => {
  const json = { a: { list: [{ name: 'x', n: 1 }, { type: 'y', n: 2 }] } };
  it('walks keys, indices, and names/types inside arrays', () => {
    expect(getAt(json, 'a.list.0.n')).toBe(1);
    expect(getAt(json, 'a.list.x.n')).toBe(1);
    expect(getAt(json, 'a.list.y.n')).toBe(2);
    expect(getAt(json, 'a.nope.n')).toBeUndefined();
  });
  it('sets existing and new keys, refuses a missing parent', () => {
    expect(setAt(json, 'a.list.y.n', 5)).toBe(true);
    expect(setAt(json, 'a.list.y.fresh', 7)).toBe(true);
    expect(getAt(json, 'a.list.1.fresh')).toBe(7);
    expect(setAt(json, 'a.gone.n', 1)).toBe(false);
  });
});

describe('Tuner', () => {
  it('every tunable points at a number in the data (a rename breaks here, not silently in the panel)', () => {
    const { tuner } = setup();
    expect(tuner.items().map((i) => i.id).sort()).toEqual(TUNABLES.map((t) => t.id).sort());
  });

  it('reads values from the loaded data, with the slider range around the original', () => {
    const { tuner, store } = setup();
    const speed = tuner.items().find((i) => i.id === 'player.moveSpeed')!;
    expect(speed.value).toBe(store.content.characters.get('player')!.stats.moveSpeed);
    expect(speed.min).toBeLessThan(speed.value);
    expect(speed.max).toBeGreaterThan(speed.value);
    expect(speed.changed).toBe(false);
  });

  it('applies live to the content store and reports the change', () => {
    const { tuner, store } = setup();
    expect(tuner.set('player.moveSpeed', 12)).toEqual([]);
    expect(store.content.characters.get('player')!.stats.moveSpeed).toBe(12);
    expect(tuner.items().find((i) => i.id === 'player.moveSpeed')!.changed).toBe(true);
    tuner.set('dash.speed', 25);
    expect(store.content.skills.get('dash')!.states[0]!.tags!.velocity).toMatchObject({ forward: 25 });
    tuner.set('swing1.damage', 40);
    expect(store.content.skills.get('swing_1')!.states[1]!.effects![0]).toMatchObject({ damage: 40 });
    tuner.set('pack.tell', 1.5);
    expect(store.content.tuning.packs.spawnTell).toBe(1.5);
  });

  it('keeps a wind-up and its telegraph vfx in step', () => {
    const { tuner, store } = setup();
    expect(tuner.set('brute.windup', 2)).toEqual([]);
    const tell = store.content.skills.get('brute_smash')!.states[0]!;
    expect(tell.duration).toBe(2);
    expect(tell.effects!.filter((e) => e.type === 'vfx').every((e) => e.duration === 2)).toBe(true);
  });

  it('sets a knockback scale the files never had, on every character, and shows the code default first', () => {
    const { tuner, store } = setup();
    const k = tuner.items().find((i) => i.id === 'knockScale')!;
    expect(k.value).toBe(0.12);
    expect(tuner.set('knockScale', 0.3)).toEqual([]);
    for (const id of ['player', 'chaser', 'spitter', 'brute']) expect(store.content.characters.get(id)!.stats.knockScale).toBe(0.3);
  });

  it('Copy JSON holds only what changed, by file and path', () => {
    const { tuner } = setup();
    expect(tuner.diff()).toEqual({});
    tuner.set('player.moveSpeed', 10);
    tuner.set('dash.time', 0.25);
    expect(tuner.diff()).toEqual({
      'data/characters/player.json': { 'stats.moveSpeed': 10 },
      'data/skills/dash.json': { 'states.dash.duration': 0.25 },
    });
    expect(JSON.parse(tuner.copyText())).toEqual(tuner.diff());
  });

  it('a value the data rejects changes nothing', () => {
    const { tuner, store } = setup();
    const before = store.content;
    expect(tuner.set('brute.windup', -1).length).toBeGreaterThan(0);
    expect(store.content).toBe(before);
    expect(tuner.diff()).toEqual({});
  });

  it('reset puts one number back and leaves other edits alone; resetAll clears everything', () => {
    const { tuner, store } = setup();
    tuner.set('player.moveSpeed', 10);
    tuner.set('player.maxHp', 150);
    tuner.reset('player.moveSpeed');
    expect(store.content.characters.get('player')!.stats.moveSpeed).toBe(8);
    expect(store.content.characters.get('player')!.stats.maxHp).toBe(150);
    tuner.set('knockScale', 0.5);
    tuner.resetAll();
    expect(tuner.diff()).toEqual({});
    expect(store.content.characters.get('player')!.stats.maxHp).toBe(100);
    expect(store.content.characters.get('brute')!.stats.knockScale).toBeUndefined();
  });
});
