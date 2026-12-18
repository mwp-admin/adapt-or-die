// The browser backend's wiring, on a fake audio context that only records which node feeds which:
// the sound effects go through the limiter, the music and the ambient bed go around it (so a pile-up of effects cannot pump them).
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { planVoice } from './plan';
import { WebAudioBackend } from './WebAudioBackend';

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
  kind: string;
  gain = new FakeParam();
  frequency = new FakeParam();
  Q = new FakeParam();
  playbackRate = new FakeParam();
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  reduction = 0;
  fftSize = 0;
  curve: unknown;
  buffer: unknown;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  type = '';
  constructor(kind: string) {
    this.kind = kind;
  }
  connect(to: FakeNode) {
    this.edges.push(to);
    return to;
  }
  start() {}
  stop() {}
  getFloatTimeDomainData() {}
}

class FakeContext {
  currentTime = 0;
  sampleRate = 8;
  state = 'running';
  calls: string[] = [];
  suspend() {
    this.calls.push('suspend');
    return Promise.resolve();
  }
  resume() {
    this.calls.push('resume');
    return Promise.resolve();
  }
  destination = new FakeNode('destination');
  nodes: FakeNode[] = [];
  private make(kind: string) {
    const n = new FakeNode(kind);
    this.nodes.push(n);
    return n;
  }
  createGain() {
    return this.make('gain');
  }
  createDynamicsCompressor() {
    return this.make('limiter');
  }
  createWaveShaper() {
    return this.make('clip');
  }
  createAnalyser() {
    return this.make('meter');
  }
  createBiquadFilter() {
    return this.make('filter');
  }
  createOscillator() {
    return this.make('osc');
  }
  createBufferSource() {
    return this.make('source');
  }
  createBuffer() {
    return { getChannelData: () => new Float32Array(8) };
  }
}

/** every path from `from` to the destination, as the kinds of the nodes on it */
function paths(from: FakeNode, dest: FakeNode, seen: string[] = []): string[][] {
  const here = [...seen, from.kind];
  if (from === dest) return [here];
  return from.edges.flatMap((e) => paths(e, dest, here));
}

function setup() {
  const ctx = new FakeContext();
  const backend = new WebAudioBackend(ctx as unknown as AudioContext);
  const buf = { seconds: 1, audio: {} } as never;
  return { ctx, backend, buf };
}

describe('the browser backend mixes by bus', () => {
  it('sends a sound effect sample through the limiter', () => {
    const { ctx, backend, buf } = setup();
    backend.playSample(buf, { rate: 1, gain: 1, delay: 0, bus: 'sfx' });
    const src = ctx.nodes.filter((n) => n.kind === 'source').at(-1)!;
    const all = paths(src, ctx.destination);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((p) => p.includes('limiter'))).toBe(true);
  });

  it('is the default bus for a sample and a synth voice', () => {
    const { ctx, backend, buf } = setup();
    backend.playSample(buf, { rate: 1, gain: 1, delay: 0 });
    expect(paths(ctx.nodes.filter((n) => n.kind === 'source').at(-1)!, ctx.destination).every((p) => p.includes('limiter'))).toBe(true);
    const preset = Object.values(CONTENT.tuning.sfx.presets)[0]!;
    backend.play(planVoice(preset, 1, 1));
    const osc = ctx.nodes.filter((n) => n.kind === 'osc' || n.kind === 'source').at(-1)!;
    expect(paths(osc, ctx.destination).every((p) => p.includes('limiter'))).toBe(true);
  });

  it.each(['music', 'ambient'] as const)('lets a %s loop go around the limiter', (bus) => {
    const { ctx, backend, buf } = setup();
    backend.loop(buf, 1, undefined, bus);
    const src = ctx.nodes.filter((n) => n.kind === 'source').at(-1)!;
    const all = paths(src, ctx.destination);
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((p) => p.includes('limiter'))).toBe(false);
    expect(all.every((p) => p.includes('clip'))).toBe(true); // the soft clipper still keeps the sum under full scale
  });

  it('lets a music sting and a synth music note go around the limiter, too', () => {
    const { ctx, backend, buf } = setup();
    backend.playSample(buf, { rate: 1, gain: 1, delay: 0, bus: 'music' });
    expect(paths(ctx.nodes.filter((n) => n.kind === 'source').at(-1)!, ctx.destination).some((p) => p.includes('limiter'))).toBe(false);
    const preset = Object.values(CONTENT.tuning.sfx.presets)[0]!;
    backend.play(planVoice(preset, 1, 1), 'ambient');
    const osc = ctx.nodes.filter((n) => n.kind === 'osc' || n.kind === 'source').at(-1)!;
    expect(paths(osc, ctx.destination).some((p) => p.includes('limiter'))).toBe(false);
  });

  it('reads the limiter as a positive number of dB', () => {
    const { ctx, backend } = setup();
    ctx.nodes.find((n) => n.kind === 'limiter')!.reduction = -9;
    expect(backend.reduction()).toBe(9);
  });
});

describe('the keep-alive', () => {
  it('feeds an inaudible looping noise straight to the output, around the volume, the clipper and the meter', () => {
    const { ctx } = setup();
    const src = ctx.nodes.find((n) => n.kind === 'source')!;
    expect(src.loop).toBe(true);
    const all = paths(src, ctx.destination);
    expect(all).toEqual([['source', 'gain', 'destination']]);
    const g = ctx.nodes.find((n) => n.kind === 'gain' && n.edges.includes(ctx.destination))!;
    expect(g.gain.value).toBeGreaterThan(0);
    expect(g.gain.value).toBeLessThan(0.001);
  });
  it('also feeds a steady low hum, never digital silence, straight to the output', () => {
    const { ctx } = setup();
    const hum = ctx.nodes.find((n) => n.kind === 'osc' && n.type === 'sine' && paths(n, ctx.destination).length > 0)!;
    expect(paths(hum, ctx.destination)).toEqual([['osc', 'gain', 'destination']]);
    expect(hum.frequency.value).toBeLessThanOrEqual(40);
    const g = hum.edges[0]!;
    expect(g.gain.value).toBeGreaterThan(0.0001); // above one step of a 16-bit output
    expect(g.gain.value).toBeLessThan(0.001); // below -60 dB
  });
  it('stops and resumes a running context on a nudge, and only resumes one that is not running', async () => {
    const { ctx, backend } = setup();
    backend.nudge();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.calls).toEqual(['suspend', 'resume']);
    ctx.calls.length = 0;
    ctx.state = 'interrupted';
    backend.nudge();
    expect(ctx.calls).toEqual(['resume']);
  });
});
