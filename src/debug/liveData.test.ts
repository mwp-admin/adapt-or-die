import { describe, expect, it } from 'vitest';
import { ContentStore } from '../core';
import { readDataDir } from '../core/content/readDataDir';
import { LiveData, dataName, knownTags } from './liveData';

function setup() {
  const files = readDataDir('data');
  const store = ContentStore.load(files).store!;
  const data = new LiveData(files, store);
  let reloads = 0;
  store.onChange(() => reloads++);
  return { files, store, data, reloads: () => reloads };
}

const DASH = 'skills/dash.json';

describe('LiveData', () => {
  it('lists every data file by its data/ name', () => {
    const { data, files } = setup();
    expect(data.list()).toHaveLength(Object.keys(files).length);
    expect(data.list().map((f) => f.name)).toContain('data/skills/dash.json');
  });

  it('applies a valid edit: content changes, file is marked edited', () => {
    const { data, store, reloads } = setup();
    const json = JSON.parse(data.text(DASH));
    json.cooldown = 2;
    expect(data.apply(DASH, JSON.stringify(json))).toEqual([]);
    expect(store.content.skills.get('dash')!.cooldown).toBe(2);
    expect(data.list().find((f) => f.key === DASH)!.edited).toBe(true);
    expect(JSON.parse(data.text(DASH)).cooldown).toBe(2);
    expect(reloads()).toBe(1);
  });

  it('rejects broken JSON and schema errors, keeping the old content', () => {
    const { data, store, reloads } = setup();
    const before = store.content;
    const syntax = data.apply(DASH, '{ "id": "dash", ');
    expect(syntax).toHaveLength(1);
    expect(syntax[0]).toMatchObject({ file: 'data/skills/dash.json', path: '' });
    expect(syntax[0]!.message).toMatch(/^invalid JSON/);

    const json = JSON.parse(data.text(DASH));
    json.priority = 'high';
    const schema = data.apply(DASH, JSON.stringify(json));
    expect(schema).toEqual([expect.objectContaining({ file: 'data/skills/dash.json', path: 'priority' })]);
    expect(store.content).toBe(before);
    expect(data.list().find((f) => f.key === DASH)!.edited).toBe(false);
    expect(reloads()).toBe(0);
  });

  it('reverts an edit back to the original', () => {
    const { data, store } = setup();
    const json = JSON.parse(data.text(DASH));
    const original = json.cooldown;
    json.cooldown = 5;
    data.apply(DASH, JSON.stringify(json));
    expect(data.revert(DASH)).toEqual([]);
    expect(store.content.skills.get('dash')!.cooldown).toBe(original);
    expect(data.list().find((f) => f.key === DASH)!.edited).toBe(false);
  });

  it('takes a file changed on disk and drops a panel edit of it', () => {
    const { data, store } = setup();
    const json = JSON.parse(data.text(DASH));
    data.apply(DASH, JSON.stringify({ ...json, cooldown: 5 }));
    expect(data.fromDisk('data/skills/dash.json', { ...json, cooldown: 0.9 })).toEqual([]);
    expect(store.content.skills.get('dash')!.cooldown).toBe(0.9);
    expect(data.list().find((f) => f.key === DASH)!.edited).toBe(false);
    expect(data.fromDisk('data/skills/dash.json', { ...json, cooldown: -1, nope: 1 })).not.toEqual([]);
    expect(store.content.skills.get('dash')!.cooldown).toBe(0.9);
  });
});

describe('dataName', () => {
  it('normalizes glob and readDataDir keys', () => {
    expect(dataName('../../../data/skills/dash.json')).toBe('data/skills/dash.json');
    expect(dataName('skills/dash.json')).toBe('data/skills/dash.json');
    expect(dataName('config.json')).toBe('data/config.json');
  });
});

describe('knownTags', () => {
  it('collects skill tags, requires and data-less state tags, not data tags like velocity', () => {
    const tags = knownTags(setup().store.content);
    expect(tags).toEqual(expect.arrayContaining(['dash', 'grounded', 'airborne', 'invulnerable', 'passThrough']));
    expect(tags).not.toContain('velocity');
  });
});
