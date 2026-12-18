import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../game/testkit';
import { DoorClock, doorFrame, phaseLength } from './doorAnim';

const T = CONTENT.tuning.interact.door;

describe('doorFrame', () => {
  it('is a whole hot plug while shut, and gone once open', () => {
    expect(doorFrame('shut', 0, T)).toMatchObject({ visible: true, peel: 0, cool: 0 });
    expect(doorFrame('open', 0, T).visible).toBe(false);
  });

  it('slams in: peeled at first, whole at the end, brightest on the way', () => {
    expect(doorFrame('closing', 0, T).peel).toBe(1);
    const end = doorFrame('closing', T.closeTime, T);
    expect(end.peel).toBe(0);
    expect(end.glow).toBeCloseTo(T.glow);
    expect(doorFrame('closing', T.closeTime * 0.4, T).glow).toBeGreaterThan(T.glow);
  });

  it('opens in order: waits hot, turns cool, peels apart, disappears', () => {
    const wait = doorFrame('opening', T.openDelay * 0.5, T);
    expect(wait.cool).toBe(0);
    expect(wait.peel).toBe(0);
    const turning = doorFrame('opening', T.openDelay + T.turnTime * 0.5, T);
    expect(turning.cool).toBeGreaterThan(0);
    expect(turning.cool).toBeLessThan(1);
    expect(turning.peel).toBe(0);
    const peeling = doorFrame('opening', T.openDelay + T.turnTime + T.peelTime * 0.5, T);
    expect(peeling.cool).toBe(1);
    expect(peeling.peel).toBeGreaterThan(0);
    expect(peeling.visible).toBe(true);
    expect(doorFrame('opening', phaseLength('opening', T), T).visible).toBe(false);
  });

  it('never leaves its ranges', () => {
    for (const phase of ['closing', 'shut', 'opening', 'open'] as const) {
      for (let t = 0; t <= 3; t += 0.05) {
        const f = doorFrame(phase, t, T);
        expect(f.peel).toBeGreaterThanOrEqual(0);
        expect(f.peel).toBeLessThanOrEqual(1);
        expect(f.cool).toBeGreaterThanOrEqual(0);
        expect(f.cool).toBeLessThanOrEqual(1);
        expect(f.glow).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('DoorClock', () => {
  const run = (c: DoorClock, seconds: number, dt = 1 / 60) => {
    let landed = 0;
    let peelStarts = 0;
    for (let t = 0; t < seconds; t += dt) {
      const r = c.step(dt);
      if (r.landed) landed++;
      if (r.frame.peelStarts) peelStarts++;
    }
    return { landed, peelStarts };
  };

  it('lock slams once, then stays shut; unlock opens once, then stays open', () => {
    const c = new DoorClock(() => T);
    expect(c.lock()).toBe(true);
    expect(c.lock()).toBe(false);
    expect(run(c, 1).landed).toBe(1);
    expect(c.phase).toBe('shut');
    expect(c.unlock()).toBe(true);
    expect(c.unlock()).toBe(false);
    expect(run(c, 3).peelStarts).toBe(1);
    expect(c.phase).toBe('open');
  });

  it('a snap is instant and silent', () => {
    const c = new DoorClock(() => T);
    c.snap(true);
    expect(c.phase).toBe('shut');
    expect(run(c, 1)).toEqual({ landed: 0, peelStarts: 0 });
  });

  it('a chamber cleared mid-slam opens from where it is', () => {
    const c = new DoorClock(() => T);
    c.lock();
    run(c, T.closeTime / 2);
    expect(c.unlock()).toBe(true);
    expect(c.phase).toBe('opening');
  });
});
