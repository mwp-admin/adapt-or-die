import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SETTINGS_KEY, SettingsStore, loadSettings, sanitizeSettings } from './settings';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe('settings', () => {
  it('starts at the tuned data', () => {
    expect(loadSettings(memory())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('clamps and ignores junk', () => {
    expect(sanitizeSettings({ master: 4, sfx: -1, music: 'loud', shake: NaN, hitstop: 'no', numbers: false })).toEqual({ ...DEFAULT_SETTINGS, master: 1, sfx: 0, numbers: false });
    expect(sanitizeSettings('x')).toEqual(DEFAULT_SETTINGS);
  });

  it('saves on change and reloads', () => {
    const s = memory();
    const a = new SettingsStore(s);
    a.set('music', 0.3);
    a.set('hitstop', false);
    expect(JSON.parse(s.m.get(SETTINGS_KEY)!)).toMatchObject({ music: 0.3, hitstop: false });
    expect(new SettingsStore(s).value).toMatchObject({ music: 0.3, hitstop: false, master: 1 });
  });

  it('tells listeners only about real changes', () => {
    const a = new SettingsStore(memory());
    let n = 0;
    a.onChange(() => n++);
    a.set('shake', 0.5);
    a.set('shake', 0.5);
    a.set('shake', 7); // clamps to 1
    expect(n).toBe(2);
    expect(a.value.shake).toBe(1);
  });

  it('survives a corrupt save and a storage that throws', () => {
    const bad = { getItem: () => '{nope', setItem: () => { throw new Error('full'); }, removeItem: () => {} };
    const a = new SettingsStore(bad);
    expect(a.value).toEqual(DEFAULT_SETTINGS);
    expect(() => a.set('master', 0.2)).not.toThrow();
    expect(a.value.master).toBe(0.2);
  });
});
