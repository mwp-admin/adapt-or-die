// Every way the sound can go quiet is written to a ring log (what the debug panel's "quiet log" shows), and the two real
// causes found with it are fixed: a file that failed to load once was lost for the session, and a full bus cut the oldest
// sound (a long telegraph or roar) instead of the one nearest its end.
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { type SfxBackend, SfxEngine } from './SfxEngine';
import { Soundscape } from './Soundscape';
import type { VoicePlan } from './plan';

const sfxCfg = CONTENT.tuning.sfx;
const music = CONTENT.tuning.music;

class Ctx implements SfxBackend {
  t = 0;
  /** seconds each file lasts (default 0.5) */
  seconds: Record<string, number> = {};
  /** how many times each file must fail before it loads */
  failures: Record<string, number> = {};
  loads: Record<string, number> = {};
  stops: string[] = [];
  loops: { path: string; stopped: boolean; gain: number }[] = [];
  red = 0;
  peak = 0.2;
  ctxState = 'running';
  listener: ((why: 'state' | 'device') => void) | null = null;
  now() {
    return this.t;
  }
  setMaster() {}
  play(_plan: VoicePlan) {
    return { stop: () => undefined };
  }
  resume() {}
  state() {
    return this.ctxState;
  }
  watch(on: (why: 'state' | 'device') => void) {
    this.listener = on;
    return () => void (this.listener = null);
  }
  level() {
    return this.peak;
  }
  reduction() {
    return this.red;
  }
  async load(path: string) {
    this.loads[path] = (this.loads[path] ?? 0) + 1;
    if (this.loads[path]! <= (this.failures[path] ?? 0)) throw new Error('Failed to fetch');
    return { seconds: this.seconds[path] ?? 0.5, path } as { seconds: number };
  }
  playSample(buf: { seconds: number }) {
    const path = (buf as unknown as { path: string }).path;
    return { stop: () => this.stops.push(path) };
  }
  loop(buf: { seconds: number }) {
    const l = { path: (buf as unknown as { path: string }).path, stopped: false, gain: 0 };
    this.loops.push(l);
    return { setGain: (g: number) => void (l.gain = g), stop: () => void (l.stopped = true) };
  }
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function make(setup?: (c: Ctx) => void) {
  const made: Ctx[] = [];
  const sfx = new SfxEngine({
    tuning: () => sfxCfg,
    volume: () => 1,
    createBackend: () => {
      const c = new Ctx();
      setup?.(c);
      made.push(c);
      return c;
    },
    random: () => 0.5,
  });
  sfx.unlock();
  await settle();
  return { sfx, ctx: () => made.at(-1)! };
}

/** frames of 1/60 s from wall `from`; the audio clock moves with them unless `frozen` */
function run(sfx: SfxEngine, ctx: Ctx, from: number, seconds: number, frozen = false): number {
  let wall = from;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    wall += 1 / 60;
    if (!frozen) ctx.t += 1 / 60;
    sfx.tick(wall);
  }
  return wall;
}

const kinds = (sfx: SfxEngine) => sfx.events().map((e) => e.kind);
const fileOf = (name: string) => sfxCfg.sampleBase + sfxCfg.samples[name]!.files[0]!;
/** sfx-bus samples with no cooldown and no per-sound cap of their own: only the bus cap can cut them */
const free = Object.keys(sfxCfg.samples).filter((n) => {
  const s = sfxCfg.samples[n]!;
  return s.bus === 'sfx' && !s.cooldown && s.maxVoices >= sfxCfg.maxVoices && s.files.length === 1 && !s.duck;
});

describe('a file that failed to load', () => {
  const loop = music.loops!.tracks.find((t) => t.name === 'run')!;
  const loopPath = music.loops!.base + loop.file; // (no ogg without a browser)
  const kill = fileOf('kill');

  it('is fetched again after a wait, and the quiet log says so', async () => {
    const { sfx, ctx } = await make((c) => (c.failures[kill] = 2));
    const c = ctx();
    expect(sfx.buffer(kill)).toBeNull();
    expect(sfx.diag().samples.failed).toBeGreaterThan(0);
    expect(sfx.events().at(-1)).toMatchObject({ kind: 'sample' });
    expect(sfx.events().at(-1)!.why).toContain('trying again');
    const wall = run(sfx, c, 0, 2.5); // the first wait is 2 s
    await settle();
    expect(c.loads[kill]).toBe(2); // the second try fails again
    expect(sfx.buffer(kill)).toBeNull();
    run(sfx, c, wall, 6);
    await settle();
    expect(c.loads[kill]).toBe(3);
    expect(sfx.buffer(kill)).not.toBeNull();
    expect(sfx.diag().samples.failed).toBe(0);
  });

  it('gives up after its last try, so a file that is really gone costs nothing', async () => {
    const { sfx, ctx } = await make((c) => (c.failures[kill] = 99));
    const c = ctx();
    let wall = 0;
    for (let i = 0; i < 8; i++) {
      wall = run(sfx, c, wall, 130);
      await settle();
    }
    expect(c.loads[kill]).toBe(7); // the first try and six more
    expect(sfx.events().filter((e) => e.kind === 'sample').at(-1)!.why).toContain('given up');
  });

  it('brings the recorded music back: the loop that missed once plays after its retry', async () => {
    const { sfx, ctx } = await make((c) => (c.failures[loopPath] = 1));
    const c = ctx();
    const sc = new Soundscape(sfx, () => music);
    const state = { wave: 3, combat: true, playing: true, scene: 'run' as const, room: null };
    for (let i = 0; i < 4; i++) {
      sc.update(0.016, state);
      await settle();
    }
    expect(sc.loopsPlaying).toBe(false); // lost for now (the synth plays in its place)
    run(sfx, c, 0, 2.5);
    await settle();
    for (let i = 0; i < 6; i++) {
      sc.update(0.016, state);
      await settle();
    }
    expect(sc.loopsPlaying).toBe(true);
    expect(c.loops.some((l) => l.path === loopPath)).toBe(true);
  });
});

describe('a full bus', () => {
  /** sfx-bus sounds with a file of their own and no duck: distinct names, so only the bus cap can cut them */
  const names = Object.keys(sfxCfg.samples).filter((n) => {
    const d = sfxCfg.samples[n]!;
    const mine = Object.entries(sfxCfg.samples).filter(([, o]) => o.files.some((f) => d.files.includes(f)));
    return d.bus === 'sfx' && !d.duck && mine.length === 1;
  });
  const cap = sfxCfg.maxVoices;
  const lasting = (long: string, others: number) => (c: Ctx) => {
    for (const n of names) for (const f of sfxCfg.samples[n]!.files) c.seconds[sfxCfg.sampleBase + f] = n === long ? 20 : others;
  };

  it('has enough sounds in the data to fill it', () => expect(names.length).toBeGreaterThan(cap + 4));

  it('gives up the voice nearest its end, not the oldest: a long sound keeps ringing', async () => {
    const long = names[0]!;
    const { sfx, ctx } = await make(lasting(long, 0.6));
    const c = ctx();
    expect(sfx.play(long)).toBe(true); // the oldest voice, and the longest
    for (const n of names.slice(1, cap + 6)) {
      c.t += 0.01;
      expect(sfx.play(n)).toBe(true);
    }
    expect(sfx.diag().refused.stolen).toBeGreaterThan(0);
    expect(c.stops.length).toBe(sfx.diag().refused.stolen);
    expect(c.stops.some((p) => sfxCfg.samples[long]!.files.some((f) => p.endsWith(f)))).toBe(false);
  });

  it('notes a cut that was heard: what it was, how much was left, and why', async () => {
    const { sfx, ctx } = await make(lasting('', 2));
    const c = ctx();
    sfx.tick(1);
    for (const n of names.slice(0, cap + 6)) {
      c.t += 0.02;
      sfx.play(n);
    }
    const cuts = sfx.events().filter((e) => e.kind === 'cut');
    expect(cuts).toHaveLength(6);
    expect(cuts[0]!.why).toMatch(new RegExp(`^${names[0]} \\(sfx\\) cut 0\\.\\d+s in, 1\\.\\d+s left: sfx bus full \\(${cap}\\)$`));
    expect(sfx.diag().refused.heard).toBe(6);
  });

  it('merges a crowd of cuts of the same sound into one line with a count', async () => {
    const own = names.find((n) => !sfxCfg.samples[n]!.cooldown)!;
    const { sfx, ctx } = await make(lasting('', 2));
    const c = ctx();
    sfx.tick(1);
    for (let i = 0; i < 9; i++) {
      c.t += 0.02;
      sfx.play(own);
    }
    const cuts = sfx.events().filter((e) => e.kind === 'cut');
    expect(cuts).toHaveLength(1);
    expect(cuts[0]!.n).toBe(9 - sfxCfg.samples[own]!.maxVoices);
    expect(cuts[0]!.why).toContain('at a time');
  });

  it('does not note a cut of a sound that had all but finished', async () => {
    const { sfx, ctx } = await make(lasting('', 0.3));
    const c = ctx();
    for (const n of names.slice(0, cap + 4)) {
      c.t += 0.001;
      sfx.play(n);
    }
    expect(sfx.diag().refused.stolen).toBe(4);
    expect(sfx.diag().refused.heard).toBe(4); // 0.3 s left is still heard
    const { sfx: quick, ctx: qc } = await make(lasting('', 0.1));
    for (const n of names.slice(0, cap + 4)) {
      qc().t += 0.001;
      quick.play(n);
    }
    expect(quick.diag().refused.stolen).toBe(4);
    expect(quick.diag().refused.heard).toBe(0);
    expect(kinds(quick)).not.toContain('cut');
  });
});

describe('the quiet log', () => {
  it('starts empty and shows the newest five, newest first', async () => {
    const { sfx, ctx } = await make();
    expect(sfx.diag().events).toEqual([]);
    const c = ctx();
    let wall = 0;
    for (let i = 0; i < 7; i++) {
      c.t += 1; // the output plays on through the gap, so the audio clock keeps level with the wall clock
      wall = run(sfx, c, wall + 1, 0.05) + 0.4; // a frame gap of 0.4 s each time
      c.t += 0.4;
    }
    const shown = sfx.diag().events;
    expect(shown).toHaveLength(5);
    expect(shown.every((e) => e.kind === 'hitch')).toBe(true);
    expect(shown[0]!.ago).toBeLessThan(shown[4]!.ago);
  });

  it('writes the reason a context was replaced, and the stall that led to it', async () => {
    const { sfx, ctx } = await make();
    const wall = run(sfx, ctx(), 0, 1);
    run(sfx, ctx(), wall, 3, true);
    expect(kinds(sfx)).toEqual(expect.arrayContaining(['stall', 'rebuild']));
    const why = sfx.events().find((e) => e.kind === 'rebuild')!.why;
    expect(why).toMatch(/clock stood still 2\.\d+s/);
  });

  it('notes a context state change and a device event', async () => {
    const { sfx, ctx } = await make();
    ctx().ctxState = 'suspended';
    ctx().listener!('state');
    ctx().listener!('device');
    const [state, device] = sfx.events();
    expect([state!.kind, device!.kind]).toEqual(['state', 'device']);
    expect(state!.why).toMatch(/^context suspended; audio clock /);
    expect(device!.why).toMatch(/^output device change reported; audio clock /);
    expect(sfx.events()).toHaveLength(2);
  });

  it('notes when the limiter pulled the mix down hard, and for how long; not the reading of a context just started', async () => {
    const { sfx, ctx } = await make();
    const c = ctx();
    c.red = 17; // the first seconds of a context report a deep cut on silence
    let wall = run(sfx, c, 0, 1.5);
    c.red = 0;
    wall = run(sfx, c, wall, 1);
    expect(kinds(sfx)).not.toContain('limiter');
    c.red = 9;
    wall = run(sfx, c, wall, 0.5);
    expect(sfx.diag().limiter).toMatchObject({ max: 9 });
    expect(sfx.diag().limiter.now).toBe(9);
    c.red = 1;
    run(sfx, c, wall, 0.1);
    const ev = sfx.events().find((e) => e.kind === 'limiter')!;
    expect(ev.why).toMatch(/9 dB for 0\.[45]/);
  });

  it('notes music held down by ducks once they let go, with how low and how long', async () => {
    const { sfx, ctx } = await make();
    const c = ctx();
    sfx.preload();
    await settle();
    sfx.play('boss_roar');
    const d = sfxCfg.samples.boss_roar!.duck!;
    run(sfx, c, 0, d.attack + d.hold + d.release + 0.2);
    const ev = sfx.events().find((e) => e.kind === 'duck');
    expect(ev?.why).toMatch(/held down to x0\.3\d for 2\.\d+s/);
    expect(sfx.diag().ducks).toBe(0);
  });

  it('notes output that stays silent while a loop should be sounding, once, and not while it is meant to be quiet', async () => {
    const { sfx, ctx } = await make();
    const c = ctx();
    c.peak = 0;
    let wall = run(sfx, c, 0, 3); // nothing is meant to sound: no verdict
    expect(kinds(sfx)).not.toContain('silent');
    const path = fileOf('kill');
    await sfx.fetch(path);
    const h = sfx.startLoop(path, 0.5)!;
    expect(h).not.toBeNull();
    wall = run(sfx, c, wall, 1);
    expect(kinds(sfx)).not.toContain('silent');
    wall = run(sfx, c, wall, 1);
    expect(kinds(sfx).filter((k) => k === 'silent')).toHaveLength(1);
    wall = run(sfx, c, wall, 3);
    expect(kinds(sfx).filter((k) => k === 'silent')).toHaveLength(1); // once per episode
    c.peak = 0.3; // it comes back, then the loop fades out on purpose
    wall = run(sfx, c, wall, 1);
    h.setGain(0, 1);
    c.peak = 0;
    run(sfx, c, wall, 4);
    expect(kinds(sfx).filter((k) => k === 'silent')).toHaveLength(1);
  });
});
