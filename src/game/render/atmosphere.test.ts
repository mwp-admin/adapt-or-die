import { describe, expect, it } from 'vitest';
import scene from '../../../data/tuning/scene.json';
import type { SceneTuning } from '../../core/content/schema';
import { blendLook, makeLook, wetHeight } from './atmosphere';

const cfg = scene as unknown as SceneTuning;
const boss = cfg.atmosphere.moods.boss!;

describe('blendLook', () => {
  it('is the plain scene with no mood, or none of the way in', () => {
    const plain = blendLook(makeLook(), cfg, undefined, 1);
    const zero = blendLook(makeLook(), cfg, boss, 0);
    expect(plain.fogNear).toBe(cfg.fog.near);
    expect(plain.keyScale).toBe(1);
    expect(plain.poolRadius).toBe(cfg.atmosphere.pool.radius);
    expect(zero.fogFar).toBe(plain.fogFar);
    expect(zero.vignette).toBe(cfg.post.vignette.strength);
  });
  it('lands on the mood at 1 and between at 0.5', () => {
    const full = blendLook(makeLook(), cfg, boss, 1);
    expect(full.fogFar).toBe(boss.fog.far);
    expect(full.keyScale).toBe(boss.keyScale);
    expect(full.edgeDark).toBe(boss.pool.edgeDark);
    expect(full.rimColor.getHexString()).toBe(boss.rim.color.slice(1));
    const half = blendLook(makeLook(), cfg, boss, 0.5);
    expect(half.keyScale).toBeCloseTo((1 + boss.keyScale) / 2);
  });
  it('makes the boss chamber darker with a hotter rim than the plain arena', () => {
    expect(boss.keyScale).toBeLessThan(1);
    expect(boss.pool.edgeDark).toBeLessThan(cfg.atmosphere.pool.edgeDark);
    expect(boss.rim.scale).toBeGreaterThan(1);
  });
});

describe('wetHeight', () => {
  it('is deterministic, bounded and wraps without a seam', () => {
    const a = wetHeight(32, 5);
    expect(wetHeight(32, 5)).toEqual(a);
    expect(Math.max(...a.map(Math.abs))).toBeLessThanOrEqual(1);
    // the sines have whole frequencies: the step across the wrap is no bigger than any other step
    const step = (i: number, j: number): number => Math.abs(a[i]! - a[j]!);
    let worst = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 31; x++) worst = Math.max(worst, step(y * 32 + x, y * 32 + x + 1));
    for (let y = 0; y < 32; y++) expect(step(y * 32 + 31, y * 32)).toBeLessThanOrEqual(worst + 1e-6);
  });
});
