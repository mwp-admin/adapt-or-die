import { describe, expect, it } from 'vitest';
import { CONTENT } from './testkit';
import { type DirectorHooks, WaveDirector, waveContents, type WavesDef } from './waves';

const def: WavesDef = {
  id: 'waves',
  firstDelay: 2,
  nextAfter: 20,
  nextWhenClearedAfter: 2,
  spawnMinDist: 7,
  spawnTell: 0.8,
  list: [{ chaser: 3 }, { chaser: 4, spitter: 1 }],
  afterLast: { repeatLast: true, hpMulPerWave: 1.15, addOneEvery: 2 },
};

function setup(over: Partial<DirectorHooks> = {}) {
  const spawned: { id: string; hpMul: number }[] = [];
  const log: string[] = [];
  let alive = 0;
  const d = new WaveDirector(
    () => def,
    {
      spawn: (id, _x, _z, hpMul) => {
        spawned.push({ id, hpMul });
        alive++;
      },
      pickPoint: () => ({ x: 1, z: 2 }),
      alive: () => alive,
      active: () => true,
      waveStart: (w, n) => log.push(`start ${w} x${n}`),
      cleared: (w) => log.push(`cleared ${w}`),
      ...over,
    },
  );
  const run = (sec: number) => {
    for (let t = 0; t < sec * 60; t++) d.update(1 / 60);
  };
  return { d, spawned, log, run, killAll: () => (alive = 0) };
}

describe('waveContents', () => {
  it('reads the list, then repeats the last wave with +1 germ every addOneEvery and rising HP', () => {
    expect(waveContents(def, 0)).toEqual({ counts: [['chaser', 3]], hpMul: 1 });
    expect(waveContents(def, 1).hpMul).toBe(1);
    expect(waveContents(def, 2)).toEqual({ counts: [['chaser', 4], ['spitter', 1]], hpMul: 1.15 });
    const w3 = waveContents(def, 3);
    expect(w3.counts).toEqual([['chaser', 5], ['spitter', 1]]);
    expect(w3.hpMul).toBeCloseTo(1.15 ** 2);
    expect(waveContents(def, 5).counts).toEqual([['chaser', 5], ['spitter', 2]]);
  });
  it('stops after the list when repeatLast is off', () => {
    expect(waveContents({ ...def, afterLast: { ...def.afterLast, repeatLast: false } }, 2).counts).toEqual([]);
  });
  it('the shipped waves.json only names real germs', () => {
    const w = CONTENT.tuning.waves;
    for (let n = 0; n < 8; n++) for (const [id] of waveContents(w, n).counts) expect(CONTENT.characters.has(id)).toBe(true);
  });
});

describe('WaveDirector', () => {
  it('waits firstDelay, shows tells for spawnTell, then spawns the germs', () => {
    const { d, spawned, log, run } = setup();
    run(1.9);
    expect(d.wave).toBe(0);
    run(0.2);
    expect(d.wave).toBe(1);
    expect(d.pending).toHaveLength(3);
    expect(spawned).toHaveLength(0);
    run(0.9);
    expect(spawned).toHaveLength(3);
    expect(d.pending).toHaveLength(0);
    expect(log).toEqual(['start 1 x3']);
  });
  it('starts the next wave 2 s after a clear, or 20 s after the last start, whichever is first', () => {
    const a = setup();
    a.run(3.5);
    a.killAll();
    a.run(0.1);
    expect(a.log).toEqual(['start 1 x3', 'cleared 1']);
    a.run(1.8);
    expect(a.d.wave).toBe(1);
    a.run(0.3);
    expect(a.d.wave).toBe(2);

    const b = setup();
    b.run(2.1 + 19.8);
    expect(b.d.wave).toBe(1);
    b.run(0.4);
    expect(b.d.wave).toBe(2);
  });
  it('does nothing while inactive (dead / paused)', () => {
    let on = false;
    const { d, run } = setup({ active: () => on });
    run(30);
    expect(d.wave).toBe(0);
    on = true;
    run(2.1);
    expect(d.wave).toBe(1);
  });
  it('reset starts over from firstDelay and drops tells', () => {
    const { d, run, spawned } = setup();
    run(2.2);
    d.reset();
    expect(d.wave).toBe(0);
    expect(d.pending).toHaveLength(0);
    run(1.9);
    expect(d.wave).toBe(0);
    expect(spawned).toHaveLength(0);
  });
  it('skips a germ when there is no floor point for it', () => {
    const { d, run } = setup({ pickPoint: () => null });
    run(2.1);
    expect(d.wave).toBe(1);
    expect(d.pending).toHaveLength(0);
  });
});
