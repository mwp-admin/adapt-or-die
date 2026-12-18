import { describe, expect, it } from 'vitest';
import { CameraDirector, type CameraFeel, type CameraSense } from './CameraDirector';

const feel: CameraFeel = {
  moveLead: 1,
  maxLead: 2,
  leadSharpness: 5,
  zoom: { chamber: 1.05, boss: 1.2, sharpness: 2 },
  roomBias: { amount: 0.2, max: 2, sharpness: 2 },
  transition: { time: 1, follow: 0.5 },
  intro: { zoom: 0.8, panIn: 0.5, panOut: 0.5, hold: 0.5 },
  punch: { clear: 0.04, boss: 0.1, decay: 4 },
};
const sense = (over: Partial<CameraSense> = {}): CameraSense => ({ x: 0, z: 0, move: { x: 0, y: 0 }, aim: { x: 0, y: 1 }, zone: null, ...over });
const make = (f: CameraFeel | null = feel) => new CameraDirector(() => f ?? undefined, () => 1.5);
const run = (d: CameraDirector, seconds: number, s: CameraSense) => {
  let frame = d.update(0, s);
  for (let t = 0; t < seconds; t += 1 / 60) frame = d.update(1 / 60, s);
  return frame;
};

describe('CameraDirector', () => {
  it('is the plain follow when the data has no feel block', () => {
    const f = make(null).update(1 / 60, sense({ x: 3, z: 4, move: { x: 1, y: 0 } }));
    expect(f).toMatchObject({ x: 3, z: 5.5, zoom: 1, follow: 1 }); // just the aim lead
  });

  it('leans toward the aim and the move, eased and capped', () => {
    const d = make();
    const first = d.update(1 / 60, sense({ move: { x: 1, y: 0 } }));
    expect(first.z).toBeLessThan(0.3); // nothing snaps on the first frame
    const settled = run(d, 3, sense({ move: { x: 1, y: 0 }, aim: { x: 1, y: 0 } }));
    expect(Math.hypot(settled.x, settled.z)).toBeCloseTo(2, 3); // aim 1.5 + move 1 is capped at maxLead
  });

  it('widens in a chamber and most in the boss chamber, and goes back when the boss is dead', () => {
    const d = make();
    const chamber = { id: 'c1', kind: 'combat', cx: 0, cz: 0 };
    expect(run(d, 5, sense({ zone: chamber })).zoom).toBeCloseTo(1.05, 2);
    const boss = { id: 'b', kind: 'boss', cx: 0, cz: 0 };
    expect(run(d, 5, sense({ zone: boss })).zoom).toBeCloseTo(1.2, 2);
    d.bossDefeated();
    expect(run(d, 5, sense({ zone: boss })).zoom).toBeCloseTo(1.05, 2);
  });

  it('softens the follow after a threshold, then returns to full', () => {
    const d = make();
    run(d, 2, sense());
    const f = d.update(1 / 60, sense({ zone: { id: 'c1', kind: 'combat', cx: 0, cz: 0 } }));
    expect(f.follow).toBeCloseTo(0.5, 1);
    expect(run(d, 2, sense({ zone: { id: 'c1', kind: 'combat', cx: 0, cz: 0 } })).follow).toBe(1);
  });

  it('drifts toward the chamber centre by the bias fraction, capped', () => {
    const d = make();
    const f = run(d, 5, sense({ x: -5, aim: { x: 0, y: 0 }, zone: { id: 'c1', kind: 'combat', cx: 0, cz: 0 } }));
    expect(f.x).toBeCloseTo(-5 + 1, 1);
    const far = run(make(), 5, sense({ x: -50, aim: { x: 0, y: 0 }, zone: { id: 'c1', kind: 'combat', cx: 0, cz: 0 } }));
    expect(far.x).toBeCloseTo(-48, 1);
  });

  it('pans to the boss and back, and a skip starts the way back sooner', () => {
    const calm = sense({ aim: { x: 0, y: 0 } });
    const d = make();
    d.startIntro(10, 0, 4);
    expect(d.introActive).toBe(true);
    const mid = run(d, 1.5, calm);
    expect(mid.x).toBeCloseTo(10, 1);
    expect(mid.zoom).toBeCloseTo(0.8, 2);
    expect(run(d, 4, calm).x).toBeCloseTo(0, 1);
    expect(d.introActive).toBe(false);

    const s = make();
    s.startIntro(10, 0, 4);
    run(s, 1, calm);
    s.skipIntro();
    run(s, 0.6, calm);
    expect(s.introActive).toBe(false);
  });

  it('punches in on a kill and settles; the shake setting scales it and 0 turns it off', () => {
    const d = make();
    d.punch('boss', 1);
    expect(d.update(0, sense()).zoom).toBeCloseTo(0.9, 3);
    expect(run(d, 3, sense()).zoom).toBeCloseTo(1, 2);
    const half = make();
    half.punch('boss', 0.5);
    expect(half.update(0, sense()).zoom).toBeCloseTo(0.95, 3);
    const off = make();
    off.punch('clear', 0);
    expect(off.update(0, sense()).zoom).toBe(1);
  });

  it('reset forgets the intro and every ease', () => {
    const d = make();
    d.startIntro(10, 0, 4);
    run(d, 1, sense());
    d.reset();
    expect(d.introActive).toBe(false);
    expect(d.update(0, sense({ aim: { x: 0, y: 0 } }))).toMatchObject({ x: 0, z: 0, zoom: 1 });
  });
});
