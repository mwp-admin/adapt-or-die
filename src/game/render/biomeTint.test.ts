import { afterEach, describe, expect, it } from 'vitest';
import { biomeTint, setBiomeTint, tinted } from './biomeTint';
import { readDataDir } from '../../core/content/readDataDir';
import { loadContent } from '../../core/content/loader';

const cfg = loadContent(readDataDir('data')).content!.tuning.scene;

afterEach(() => setBiomeTint(null));

describe('biome tint', () => {
  it('no tint: the very same object comes back', () => {
    expect(tinted(cfg)).toBe(cfg);
  });

  it('leans the fog, lights, floor and walls toward the colour, and leaves the rest alone', () => {
    setBiomeTint({ color: '#0000ff', mix: 0.5 });
    const t = tinted(cfg);
    expect(t.fog.color).not.toBe(cfg.fog.color);
    expect(t.floor.cellColor).not.toBe(cfg.floor.cellColor);
    expect(t.wall.color).not.toBe(cfg.wall.color);
    expect(t.lights.key.intensity).toBe(cfg.lights.key.intensity);
    expect(t.post).toBe(cfg.post);
    expect(tinted(cfg)).toBe(t); // cached
  });

  it('mix 0 changes no colour; mix 1 lands on the tint', () => {
    setBiomeTint({ color: '#ff0000', mix: 0 });
    expect(tinted(cfg).fog.color.toLowerCase()).toBe(cfg.fog.color.toLowerCase());
    setBiomeTint({ color: '#ff0000', mix: 1 });
    expect(tinted(cfg).fog.color).toBe('#ff0000');
    expect(biomeTint()?.mix).toBe(1);
  });

  it('two tints give two different looks', () => {
    setBiomeTint({ color: '#7fb8e8', mix: 0.35 });
    const a = tinted(cfg).floor.cellColor;
    setBiomeTint({ color: '#d9a63a', mix: 0.35 });
    expect(tinted(cfg).floor.cellColor).not.toBe(a);
  });
});
