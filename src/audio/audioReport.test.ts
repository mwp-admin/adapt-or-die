// The F9 audio report and the keep-alive experiment flags (?ka=, ?kafreq=).
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { dbOf, KEEP_ALIVE_DEFAULT, parseKeepAlive, type BackendInfo } from './audioReport';
import { type SfxBackend, SfxEngine } from './SfxEngine';
import { WebAudioBackend } from './WebAudioBackend';

describe('?ka= and ?kafreq=', () => {
  it('default to a -70 dB, 30 Hz hum', () => {
    const d = parseKeepAlive('');
    expect(d).toEqual(KEEP_ALIVE_DEFAULT);
    expect(d.hz).toBe(30);
    expect(dbOf(d.hum)).toBeCloseTo(-70.5, 0);
  });
  it('take a level in dBFS and a pitch in Hz', () => {
    const k = parseKeepAlive('?ka=-50&kafreq=200');
    expect(dbOf(k.hum)).toBeCloseTo(-50, 5);
    expect(k.hz).toBe(200);
    expect(k.on).toBe(true);
  });
  it('?ka=off drops the keep-alive', () => {
    expect(parseKeepAlive('?ka=off').on).toBe(false);
    expect(parseKeepAlive('?ka=OFF').on).toBe(false);
  });
  it('ignore what cannot be read (a typo never silences the game or sets a boost)', () => {
    expect(parseKeepAlive('?ka=loud&kafreq=')).toEqual(KEEP_ALIVE_DEFAULT);
    expect(parseKeepAlive('?kafreq=0').hz).toBe(30);
    expect(parseKeepAlive('?ka=12').hum).toBe(1); // capped at 0 dBFS
  });
});

class FakeParam {
  value = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  cancelScheduledValues() {}
  setTargetAtTime() {}
}
class FakeNode {
  edges: FakeNode[] = [];
  gain = new FakeParam();
  frequency = new FakeParam();
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  Q = new FakeParam();
  loop = false;
  fftSize = 0;
  buffer: unknown;
  curve: unknown;
  type = '';
  constructor(readonly kind: string) {}
  connect(to: FakeNode) {
    this.edges.push(to);
    return to;
  }
  start() {}
  stop() {}
}
class FakeContext {
  currentTime = 12.5;
  sampleRate = 48000;
  baseLatency = 0.01;
  outputLatency = 0.15;
  state = 'running';
  destination = new FakeNode('destination');
  nodes: FakeNode[] = [];
  private make(kind: string) {
    const n = new FakeNode(kind);
    this.nodes.push(n);
    return n;
  }
  createGain = () => this.make('gain');
  createDynamicsCompressor = () => this.make('limiter');
  createWaveShaper = () => this.make('clip');
  createAnalyser = () => this.make('meter');
  createBiquadFilter = () => this.make('filter');
  createOscillator = () => this.make('osc');
  createBufferSource = () => this.make('source');
  createBuffer = () => ({ getChannelData: () => new Float32Array(8) });
  suspend = () => Promise.resolve();
  resume = () => Promise.resolve();
}

/** the keep-alive feeds: nodes wired straight into the destination that are not the meter */
const feeds = (ctx: FakeContext) => ctx.nodes.filter((n) => n.edges.includes(ctx.destination) && n.kind === 'gain');

describe('the keep-alive follows the flags', () => {
  it('feeds a hum and noise by default', () => {
    const ctx = new FakeContext();
    new WebAudioBackend(ctx as unknown as AudioContext);
    expect(feeds(ctx)).toHaveLength(2);
    expect(ctx.nodes.find((n) => n.kind === 'osc')!.frequency.value).toBe(30);
  });
  it('uses the level and pitch asked for', () => {
    const ctx = new FakeContext();
    new WebAudioBackend(ctx as unknown as AudioContext, '/', parseKeepAlive('?ka=-50&kafreq=200'));
    expect(ctx.nodes.find((n) => n.kind === 'osc')!.frequency.value).toBe(200);
    const levels = feeds(ctx).map((n) => dbOf(n.gain.value)).sort((a, b) => b - a);
    expect(levels[0]).toBeCloseTo(-50, 3);
    expect(levels[1]).toBeCloseTo(-53.5, 0);
  });
  it('feeds nothing with ?ka=off', () => {
    const ctx = new FakeContext();
    const b = new WebAudioBackend(ctx as unknown as AudioContext, '/', parseKeepAlive('?ka=off'));
    expect(feeds(ctx)).toHaveLength(0);
    expect(ctx.nodes.some((n) => n.kind === 'osc')).toBe(false);
    expect(b.info().keepAlive.on).toBe(false);
  });
  it('reports the context numbers', () => {
    const info = new WebAudioBackend(new FakeContext() as unknown as AudioContext).info();
    expect(info).toMatchObject({ state: 'running', sampleRate: 48000, baseLatency: 0.01, outputLatency: 0.15, currentTime: 12.5 });
    expect(info.keepAlive).toMatchObject({ on: true, humHz: 30 });
  });
});

class Stub implements SfxBackend {
  t = 0;
  ctxState = 'running';
  listener: ((why: 'state' | 'device') => void) | null = null;
  now() {
    return this.t;
  }
  setMaster() {}
  play() {
    return { stop() {} };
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
    return 0.1234;
  }
  info(): BackendInfo {
    return { state: this.ctxState, sampleRate: 44100, baseLatency: 0.005, outputLatency: 0.2, currentTime: this.t, keepAlive: { on: true, humHz: 30, humDb: -70.5, noiseDb: -74 } };
  }
}

const env = { userAgent: 'TestUA/1.0', url: 'http://x/?ka=-50', visibility: 'visible', focused: true, now: new Date('2026-12-18T16:00:00.000Z') };

function engine() {
  const b = new Stub();
  const sfx = new SfxEngine({ tuning: () => CONTENT.tuning.sfx, volume: () => 1, createBackend: () => b, random: () => 0.5 });
  sfx.unlock();
  const run = (from: number, seconds: number, frozen = false): number => {
    let wall = from;
    for (let i = 0; i < seconds * 60; i++) {
      wall += 1 / 60;
      if (!frozen) b.t += 1 / 60;
      sfx.tick(wall);
    }
    return wall;
  };
  return { sfx, b, run };
}

describe('the audio report', () => {
  it('has the context numbers, the clock, the keep-alive, the counters, the user agent', () => {
    const { sfx, run } = engine();
    run(0, 2);
    const text = sfx.report(env);
    for (const part of ['AUDIO REPORT 2026-12-18T16:00:00.000Z', 'ctx.state: running', 'sampleRate: 44100', 'baseLatency: 5.0 ms', 'outputLatency: 200.0 ms', 'drift', 'keep-alive: on, hum 30 Hz at -70.5 dBFS', 'counters: rebuilt 0', 'output peak', 'url: http://x/?ka=-50', 'userAgent: TestUA/1.0']) {
      expect(text).toContain(part);
    }
  });
  it('says the clock kept time when the context runs fine (the device slept)', () => {
    const { sfx, run } = engine();
    run(0, 2);
    expect(sfx.report(env)).toMatch(/verdict: context running and its clock keeps time.*went to sleep/);
  });
  it('says the clock stood still when it stalls', () => {
    const { sfx, run } = engine();
    const w = run(0, 1);
    run(w, 1, true);
    const text = sfx.report(env);
    expect(text).toMatch(/verdict: context says running but its clock has stood still/);
    expect(text).toContain('stall: audio clock stands still');
  });
  it('says the browser stopped the context when it is suspended', () => {
    const { sfx, b, run } = engine();
    run(0, 1);
    b.ctxState = 'suspended';
    expect(sfx.report(env)).toMatch(/verdict: context is suspended/);
  });
  it('lists the last 20 events with timestamps, newest last', () => {
    const { sfx, b, run } = engine();
    let w = run(0, 1);
    for (let i = 0; i < 30; i++) {
      b.listener?.('device');
      w = run(w, 2); // more than a second apart, so each is its own line
    }
    const lines = sfx.report(env).split('\n');
    const at = lines.findIndex((l) => l.startsWith('events (last 20 of'));
    expect(at).toBeGreaterThan(0);
    const events = lines.slice(at + 1, lines.findIndex((l) => l.startsWith('userAgent')));
    expect(events).toHaveLength(20);
    expect(events[0]).toMatch(/^ {2}\d\d:\d\d:\d\d\.\d{3} \(\d+\.\ds ago\) device/);
    const agos = events.map((l) => Number(/\((\d+\.\d)s ago\)/.exec(l)![1]));
    expect([...agos].sort((a, c) => c - a)).toEqual(agos);
  });
  it('works before the first click (no context yet)', () => {
    const sfx = new SfxEngine({ tuning: () => CONTENT.tuning.sfx, volume: () => 1, createBackend: () => new Stub(), random: () => 0.5 });
    const text = sfx.report(env);
    expect(text).toContain('verdict: no audio context yet');
    expect(text).toContain('userAgent: TestUA/1.0');
  });
});
