// The audio must not go quiet for good: a context the browser suspended is resumed, a stalled one is replaced,
// and no voice, duck or cooldown can hold the sound effects down.
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { type SfxBackend, SfxEngine } from './SfxEngine';
import { Soundscape } from './Soundscape';
import type { VoicePlan } from './plan';

const sfxCfg = CONTENT.tuning.sfx;
const music = CONTENT.tuning.music;

class Ctx implements SfxBackend {
  t = 0;
  ctxState = 'running';
  resumes = 0;
  nudges = 0;
  closed = false;
  stopped = 0;
  shots: { path: string; delay: number }[] = [];
  loops: { path: string; stopped: boolean }[] = [];
  listener: ((why: 'state' | 'device') => void) | null = null;
  seconds = 0.5;
  now() {
    return this.t;
  }
  setMaster() {}
  play(_plan: VoicePlan) {
    return { stop: () => this.stopped++ };
  }
  resume() {
    this.resumes++;
  }
  nudge() {
    this.nudges++;
  }
  state() {
    return this.ctxState;
  }
  watch(on: (why: 'state' | 'device') => void) {
    this.listener = on;
    return () => void (this.listener = null);
  }
  close() {
    this.closed = true;
  }
  async load(path: string) {
    return { seconds: this.seconds, path } as { seconds: number };
  }
  playSample(buf: { seconds: number }, o: { delay: number }) {
    this.shots.push({ path: (buf as unknown as { path: string }).path, delay: o.delay });
    return { stop: () => this.stopped++ };
  }
  loop(buf: { seconds: number }) {
    const l = { path: (buf as unknown as { path: string }).path, stopped: false };
    this.loops.push(l);
    return { setGain: () => undefined, stop: () => void (l.stopped = true) };
  }
}

async function make() {
  const made: Ctx[] = [];
  const sfx = new SfxEngine({
    tuning: () => sfxCfg,
    volume: () => 1,
    createBackend: () => {
      const c = new Ctx();
      made.push(c);
      return c;
    },
    random: () => 0.5,
  });
  sfx.unlock();
  await new Promise((r) => setTimeout(r, 0));
  return { sfx, made, ctx: () => made.at(-1)! };
}

/** frames of 1/60 s of wall time from `from`, the audio clock moving with it unless `frozen` */
function run(sfx: SfxEngine, ctx: Ctx, from: number, seconds: number, frozen = false): number {
  let wall = from;
  for (let i = 0; i < seconds * 60; i++) {
    wall += 1 / 60;
    if (!frozen) ctx.t += 1 / 60;
    sfx.tick(wall);
  }
  return wall;
}

describe('a suspended audio context', () => {
  it.each(['suspended', 'interrupted'])('is asked to resume every second while it is %s, not on every frame', async (state) => {
    const { sfx, ctx } = await make();
    const base = ctx().resumes; // unlock asked once
    ctx().ctxState = state;
    run(sfx, ctx(), 0, 3.5);
    expect(ctx().resumes - base).toBeGreaterThanOrEqual(3);
    expect(ctx().resumes - base).toBeLessThanOrEqual(4);
    expect(sfx.diag().state).toBe(state);
  });
  it('is left alone while running', async () => {
    const { sfx, ctx } = await make();
    const base = ctx().resumes;
    run(sfx, ctx(), 0, 5);
    expect(ctx().resumes).toBe(base);
    expect(sfx.diag().rebuilds).toBe(0);
  });
  it('resumes at once on a state change and when the page comes back', async () => {
    const { sfx, ctx } = await make();
    const base = ctx().resumes;
    ctx().ctxState = 'suspended';
    ctx().listener!('state');
    expect(ctx().resumes).toBe(base + 1);
    sfx.wake();
    expect(ctx().resumes).toBe(base + 2);
  });
  it('wake before the first gesture does nothing', () => {
    const sfx = new SfxEngine({ tuning: () => sfxCfg, volume: () => 1, createBackend: () => new Ctx() });
    expect(() => sfx.wake()).not.toThrow();
    expect(sfx.diag().state).toBe('locked');
  });
});

describe('a stalled audio context', () => {
  it('is replaced when it says running but its clock stands still', async () => {
    const { sfx, made, ctx } = await make();
    const wall = run(sfx, ctx(), 0, 1); // the clock moves: it has worked
    run(sfx, ctx(), wall, 3, true);
    expect(made).toHaveLength(2);
    expect(made[0]!.closed).toBe(true);
    expect(sfx.diag().rebuilds).toBe(1);
    expect(sfx.generation).toBe(1);
  });
  it('is first asked to stop and resume, once, and replaced only if it stays stuck', async () => {
    const { sfx, made, ctx } = await make();
    const wall = run(sfx, ctx(), 0, 1);
    const w = run(sfx, ctx(), wall, 0.7, true);
    expect(ctx().nudges).toBe(1);
    expect(made).toHaveLength(1);
    run(sfx, ctx(), w, 3, true);
    expect(made[0]!.nudges).toBe(1);
    expect(made).toHaveLength(2);
    expect(sfx.events().some((e) => e.kind === 'stall' && /stop and resume/.test(e.why))).toBe(true);
  });
  it('a nudge that wakes the clock keeps the context', async () => {
    const { sfx, made, ctx } = await make();
    let wall = run(sfx, ctx(), 0, 1);
    wall = run(sfx, ctx(), wall, 0.7, true);
    run(sfx, ctx(), wall, 3);
    expect(ctx().nudges).toBe(1);
    expect(made).toHaveLength(1);
    expect(sfx.diag().rebuilds).toBe(0);
  });
  it('is not replaced when its clock never started (no output device at all)', async () => {
    const { sfx, made, ctx } = await make();
    run(sfx, ctx(), 0, 10, true);
    expect(made).toHaveLength(1);
  });
  it('is not judged across a long gap between frames (a hidden tab)', async () => {
    const { sfx, made, ctx } = await make();
    run(sfx, ctx(), 0, 1);
    sfx.tick(100);
    sfx.tick(200);
    sfx.tick(300);
    expect(made).toHaveLength(1);
  });
  it('is replaced no more than once in five seconds', async () => {
    const { sfx, made, ctx } = await make();
    let wall = run(sfx, ctx(), 0, 1);
    wall = run(sfx, ctx(), wall, 3, true); // the first one stalls
    expect(made).toHaveLength(2);
    wall = run(sfx, ctx(), wall, 1); // the new clock moves
    wall = run(sfx, ctx(), wall, 3, true); // and stalls again within 5 s of the rebuild
    expect(made).toHaveLength(2);
    run(sfx, ctx(), wall, 3, true);
    expect(made).toHaveLength(3);
  });
  it('a device-change event while the clock moves changes nothing: no rebuild, no voice stopped, loops and ducks kept', async () => {
    const { sfx, made, ctx } = await make();
    let wall = run(sfx, ctx(), 0, 1);
    expect(sfx.play('boss_roar')).toBe(true);
    const duck = sfx.duckGain('music');
    for (let i = 0; i < 6; i++) {
      ctx().listener!('device'); // macOS / Bluetooth fire these at will
      wall = run(sfx, ctx(), wall, 2);
    }
    expect(made).toHaveLength(1);
    expect(ctx().closed).toBe(false);
    expect(ctx().stopped).toBe(0);
    expect(sfx.generation).toBe(0);
    expect(sfx.diag().rebuilds).toBe(0);
    expect(sfx.diag().deviceEvents).toBe(6);
    expect(sfx.duckGain('music')).toBeLessThanOrEqual(duck + 1);
  });
  it('a device-change event on a context whose clock then stands still: replaced within a second', async () => {
    const { sfx, made, ctx } = await make();
    const wall = run(sfx, ctx(), 0, 1);
    ctx().listener!('device');
    run(sfx, ctx(), wall, 0.4, true);
    expect(made).toHaveLength(1);
    run(sfx, ctx(), wall + 0.4, 0.4, true);
    expect(made).toHaveLength(2);
    expect(sfx.diag().rebuilds).toBe(1);
  });
  it('a new context builds with a clock that restarts, so no cooldown or duck carries over', async () => {
    const { sfx, made, ctx } = await make();
    ctx().t = 100;
    expect(sfx.play('boss_roar')).toBe(true);
    ctx().t += 0.5;
    expect(sfx.duckGain('music')).toBeLessThan(1);
    sfx.rebuild(10);
    expect(made).toHaveLength(2);
    expect(made[1]!.t).toBe(0);
    expect(sfx.duckGain('music')).toBe(1);
    // a sound played at t=100 with a long cooldown would have blocked this one on the new clock
    expect(sfx.play('boss_roar')).toBe(true);
    expect(made[1]!.shots).toHaveLength(1);
  });
  it('keeps the decoded files across a rebuild', async () => {
    const { sfx, ctx } = await make();
    const ready = sfx.samplesReady;
    expect(ready).toBeGreaterThan(0);
    sfx.rebuild(10);
    expect(sfx.samplesReady).toBe(ready);
    expect(sfx.play('kill')).toBe(true);
  });
});

describe('nothing holds the sound effects down', () => {
  it('a long voice does not block new sounds: the oldest is cut for them, and a voice that ended frees its slot', async () => {
    const { sfx, ctx } = await make();
    const c = ctx();
    c.seconds = 600; // a sample that lasts ten minutes
    // load a long file under a name of its own
    const long = Object.keys(sfxCfg.samples).find((n) => sfxCfg.samples[n]!.bus === 'sfx' && !sfxCfg.samples[n]!.cooldown && n !== 'boss_roar')!;
    const cap = sfxCfg.maxVoices;
    const heard: boolean[] = [];
    for (let i = 0; i < cap * 3; i++) {
      c.t += 0.5;
      heard.push(sfx.play(long));
    }
    expect(heard.every(Boolean)).toBe(true);
    expect(sfx.diag().voices.sfx).toBeLessThanOrEqual(cap);
    // each cut stops the voice once, however many limits it was over
    expect(c.stopped).toBe(sfx.diag().refused.stolen);
  });
  it('voices that have ended are not counted', async () => {
    const { sfx, ctx } = await make();
    const c = ctx();
    for (let i = 0; i < 6; i++) {
      c.t += 5; // each is over long before the next
      expect(sfx.play('kill')).toBe(true);
    }
    expect(sfx.diag().voices.sfx).toBe(1);
    expect(sfx.diag().refused.stolen).toBe(0);
  });
  it('a duck ends after its attack, hold and release, and never outlasts the audio clock', async () => {
    const { sfx, ctx } = await make();
    sfx.play('boss_die');
    const d = sfxCfg.samples.boss_die!.duck!;
    expect(sfx.diag().ducks).toBe(1);
    ctx().t = d.attack + d.hold + d.release + 0.01;
    expect(sfx.duckGain('music')).toBe(1);
    expect(sfx.diag().ducks).toBe(0);
  });
  it('every duck in the data is over within four seconds', () => {
    for (const [name, s] of Object.entries(sfxCfg.samples)) if (s.duck) expect(s.duck.attack + s.duck.hold + s.duck.release, name).toBeLessThan(4);
  });
  it('the debug read-out names the last effect, and why sounds were refused', async () => {
    const { sfx, ctx } = await make();
    ctx().t = 3;
    sfx.play('kill');
    ctx().t = 5;
    expect(sfx.diag().last).toEqual({ name: 'kill', ago: 2 });
    expect(sfx.play('germ_hurt')).toBe(true);
    expect(sfx.play('germ_hurt')).toBe(false); // inside its cooldown
    expect(sfx.diag().refused.cooldown).toBe(1);
    sfx.setMuted(true);
    sfx.play('kill');
    expect(sfx.diag().refused.muted).toBe(1);
    expect(sfx.diag().samples.ready).toBeGreaterThan(0);
  });
});

describe('the soundscape after a rebuild', () => {
  it('starts its loops again on the new context', async () => {
    const { sfx, made, ctx } = await make();
    const sc = new Soundscape(sfx, () => music);
    const tick = async () => {
      sc.update(0.016, { wave: 3, combat: true, playing: true, scene: 'run', room: null });
      await new Promise((r) => setTimeout(r, 0));
      sc.update(0.016, { wave: 3, combat: true, playing: true, scene: 'run', room: null });
    };
    await tick();
    expect(ctx().loops.length).toBeGreaterThan(0);
    const before = ctx().loops.length;
    sfx.rebuild(10);
    expect(made).toHaveLength(2);
    await tick();
    expect(ctx().loops.length).toBeGreaterThanOrEqual(before);
    expect(ctx()).toBe(made[1]);
  });
});

describe('the audio clock against the wall clock', () => {
  it('reads level with the wall clock while the output plays, and writes nothing to the ring log', async () => {
    const { sfx, ctx } = await make();
    run(sfx, ctx(), 0, 10);
    const c = sfx.diag().clock;
    expect(Math.abs(c.drift)).toBeLessThan(0.1);
    expect(c.wall).toBeGreaterThan(9.5);
    expect(sfx.events().filter((e) => e.kind === 'clock')).toEqual([]);
  });
  it('falls behind when the output sleeps, and the ring log says by how much', async () => {
    const { sfx, ctx } = await make();
    const wall = run(sfx, ctx(), 0, 2);
    run(sfx, ctx(), wall, 1.5, true); // the output went to sleep: the audio clock stands still
    const c = sfx.diag().clock;
    expect(c.drift).toBeLessThan(-1.2);
    const e = sfx.events().find((x) => x.kind === 'clock')!;
    expect(e.why).toMatch(/audio clock .*s, wall .*s, behind /);
    expect(sfx.events().some((x) => x.kind === 'stall' && /audio clock \d/.test(x.why))).toBe(true);
  });
});
