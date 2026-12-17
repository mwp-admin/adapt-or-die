// The adapt moment: slow-mo timeline, i-frames, the elastic grow curve and the part animation on the cell.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Character } from '../core';
import { AdaptMoment, elastic, pulse } from './adaptMoment';
import { CellLook, resolveLooks } from './render/CellLook';
import { CONTENT } from './testkit';

const T = CONTENT.tuning.adapt;

describe('data/tuning/adapt.json', () => {
  it('loads: slow-mo ~0.3 for ~0.3 s, a sound for safe and risky picks', () => {
    expect(T.slowmo.scale).toBeCloseTo(0.3);
    expect(T.slowmo.hold).toBeCloseTo(0.3);
    expect(CONTENT.tuning.sfx.events[T.sfx]).toBeDefined();
    expect(CONTENT.tuning.sfx.events[T.risky.sfx]).toBeDefined();
    expect(CONTENT.tuning.readability.iframes.steadyTags).toContain(T.invulnerable.steadyTag);
  });
});

describe('elastic', () => {
  it('starts at 0, lands on exactly 1 and overshoots to about `peak` on the way', () => {
    expect(elastic(0, 1.4, 1)).toBe(0);
    expect(elastic(1, 1.4, 1)).toBe(1);
    let max = 0;
    for (let i = 0; i <= 200; i++) max = Math.max(max, elastic(i / 200, 1.4, 1));
    expect(max).toBeGreaterThan(1.3);
    expect(max).toBeLessThan(1.5);
  });
  it('without overshoot it just eases in', () => {
    for (let i = 0; i <= 20; i++) expect(elastic(i / 20, 1, 1)).toBeLessThanOrEqual(1);
  });
});

describe('pulse', () => {
  it('swells to the peak in the middle and is back to 1 at both ends', () => {
    expect(pulse(0, 1.45)).toBe(1);
    expect(pulse(1, 1.45)).toBe(1);
    expect(pulse(0.5, 1.45)).toBeGreaterThan(1.3);
  });
});

describe('AdaptMoment', () => {
  const make = () => {
    const ch = new Character('player');
    return { ch, m: new AdaptMoment(ch, () => T) };
  };

  it('is at full speed when idle', () => {
    expect(make().m.timeScale()).toBe(1);
  });

  it('runs the world slow for `hold`, eases back over `recover`, then is done', () => {
    const { m } = make();
    m.start();
    expect(m.timeScale()).toBeCloseTo(T.slowmo.scale);
    m.step(T.slowmo.hold - 0.01);
    expect(m.timeScale()).toBeCloseTo(T.slowmo.scale);
    m.step(0.01 + T.slowmo.recover / 2);
    const mid = m.timeScale();
    expect(mid).toBeGreaterThan(T.slowmo.scale);
    expect(mid).toBeLessThan(1);
    m.step(1);
    expect(m.timeScale()).toBe(1);
    expect(m.active).toBe(false);
  });

  it('germs can not hurt the cell for `invulnerable.duration`, and it does not blink meanwhile', () => {
    const { ch, m } = make();
    m.start();
    expect(ch.tags.has(T.invulnerable.tag)).toBe(true);
    expect(ch.tags.has(T.invulnerable.steadyTag)).toBe(true);
    m.step(T.invulnerable.duration - 0.05);
    expect(ch.tags.has(T.invulnerable.tag)).toBe(true);
    m.step(0.1);
    expect(ch.tags.has(T.invulnerable.tag)).toBe(false);
    expect(ch.tags.has(T.invulnerable.steadyTag)).toBe(false);
  });

  it('a second pick restarts the beat without stacking tags; end() drops everything', () => {
    const { ch, m } = make();
    m.start();
    m.step(0.2);
    m.start();
    m.step(0.1);
    expect(m.timeScale()).toBeCloseTo(T.slowmo.scale);
    m.end();
    expect(ch.tags.has(T.invulnerable.tag)).toBe(false);
    expect(m.timeScale()).toBe(1);
  });

  it('leaves another source of invulnerable alone', () => {
    const { ch, m } = make();
    const other = ch.tags.add('invulnerable');
    m.start();
    m.end();
    expect(ch.tags.has('invulnerable')).toBe(true);
    other();
    expect(ch.tags.has('invulnerable')).toBe(false);
  });
});

describe('CellLook.play', () => {
  const R = 0.5;
  const setup = () => {
    const parent = new THREE.Group();
    const look = new CellLook(parent, R);
    look.set(resolveLooks([{ id: 'lunge', rank: 1 }, { id: 'spore_shot', rank: 1 }], CONTENT.adaptations));
    return look;
  };
  const scales = (look: CellLook, id: string): number[] => {
    const out: number[] = [];
    (look as unknown as { pivots: Map<string, THREE.Object3D[]> }).pivots.get(id)!.forEach((o) => out.push(o.scale.x));
    return out;
  };

  it('a new part starts at nothing, overshoots, then settles at full size; the others stay put', () => {
    const look = setup();
    look.play('lunge', 'grow', () => T);
    expect(Math.max(...scales(look, 'lunge'))).toBeLessThan(0.01);
    expect(scales(look, 'spore_shot').every((s) => s === 1)).toBe(true);
    let peak = 0;
    for (let t = 0; t < T.grow.duration + 0.05; t += 0.01) {
      look.update(0.01);
      peak = Math.max(peak, ...scales(look, 'lunge'));
    }
    expect(peak).toBeGreaterThan(1.2);
    expect(scales(look, 'lunge').every((s) => s === 1)).toBe(true);
  });

  it('a rank-up pulses the part that is already there', () => {
    const look = setup();
    look.play('spore_shot', 'pulse', () => T);
    look.update(T.pulse.duration / 2);
    expect(Math.max(...scales(look, 'spore_shot'))).toBeGreaterThan(1.3);
    look.update(T.pulse.duration);
    expect(scales(look, 'spore_shot').every((s) => s === 1)).toBe(true);
  });

  it('a rebuild mid-grow keeps the animation going on the new meshes', () => {
    const look = setup();
    look.play('lunge', 'grow', () => T);
    look.update(0.05);
    look.set(resolveLooks([{ id: 'lunge', rank: 1 }, { id: 'spore_shot', rank: 2 }], CONTENT.adaptations));
    expect(Math.max(...scales(look, 'lunge'))).toBeLessThan(0.6);
  });
});
