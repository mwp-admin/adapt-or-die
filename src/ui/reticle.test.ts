import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { ReticleState, reticleOrigin, reticleSvg } from './reticle';

describe('reticle', () => {
  const cfg = CONTENT.tuning.aim.reticle;

  it('is much bigger than a stock cursor and its size is data', () => {
    expect(cfg.size).toBeGreaterThanOrEqual(48);
    expect(cfg.size).toBeLessThanOrEqual(64);
    expect(reticleSvg(cfg)).toContain(`width="${cfg.size}"`);
  });

  it('centres the crosshair on the pointer', () => {
    expect(reticleOrigin(100, 80, 56)).toEqual({ left: 72, top: 52 });
  });

  it('draws a dark outline under the white stroke', () => {
    const svg = reticleSvg(cfg);
    expect(svg.indexOf('rgba(10,12,20')).toBeLessThan(svg.indexOf('#fff'));
  });

  it('shows while the game owns the mouse once the pointer is seen; hides when a UI needs it', () => {
    const s = new ReticleState(cfg.size);
    s.setWanted(true);
    expect(s.visible).toBe(false); // the pointer has not been seen yet
    s.move(300, 200);
    expect(s.visible).toBe(true);
    expect(s.transform).toBe(`translate(${300 - cfg.size / 2}px,${200 - cfg.size / 2}px)`);
    s.setWanted(false);
    expect(s.visible).toBe(false);
    s.setWanted(true);
    expect(s.visible).toBe(true);
  });
});
