import type { LayerPlan, VoicePlan } from './plan';
import type { SfxBackend } from './SfxEngine';

const FLOOR = 0.0001; // exponential ramps cannot reach 0
const TAIL = 0.03;

/** Renders plans with WebAudio: oscillators and filtered noise through one master gain and a limiter. */
export class WebAudioBackend implements SfxBackend {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;

  constructor(private readonly ctx: AudioContext) {
    this.master = ctx.createGain();
    // Many voices at once (a spin on a crowd) must not clip.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    this.master.connect(limiter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  now(): number {
    return this.ctx.currentTime;
  }

  setMaster(gain: number): void {
    this.master.gain.value = gain;
  }

  resume(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(plan: VoicePlan): { stop(): void } {
    const out = this.ctx.createGain();
    out.connect(this.master);
    const t0 = this.ctx.currentTime;
    const sources = plan.layers.map((l) => this.layer(l, t0, out));
    return {
      stop: () => {
        const t = this.ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setValueAtTime(out.gain.value, t);
        out.gain.linearRampToValueAtTime(0, t + 0.015);
        for (const s of sources) s.stop(t + 0.02);
      },
    };
  }

  private layer(l: LayerPlan, t0: number, out: AudioNode): AudioScheduledSourceNode {
    const start = t0 + l.start;
    const end = start + l.attack + l.decay;
    let src: AudioScheduledSourceNode;
    if (l.wave === 'noise') {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noise;
      n.loop = true;
      src = n;
    } else {
      const o = this.ctx.createOscillator();
      o.type = l.wave;
      o.frequency.setValueAtTime(l.f0, start);
      if (l.f1 !== l.f0) o.frequency.exponentialRampToValueAtTime(l.f1, end);
      src = o;
    }
    let node: AudioNode = src;
    if (l.filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = l.filter.type;
      f.Q.value = l.filter.q;
      f.frequency.setValueAtTime(l.filter.f0, start);
      if (l.filter.f1 !== l.filter.f0) f.frequency.exponentialRampToValueAtTime(l.filter.f1, end);
      node.connect(f);
      node = f;
    }
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(FLOOR, start);
    g.gain.linearRampToValueAtTime(Math.max(l.gain, FLOOR), start + l.attack);
    g.gain.exponentialRampToValueAtTime(FLOOR, end);
    node.connect(g).connect(out);
    src.start(start);
    src.stop(end + TAIL);
    return src;
  }
}

/** The browser's audio, or null where there is none (old browsers, headless without a device). */
export function createWebAudioBackend(): SfxBackend | null {
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new WebAudioBackend(new Ctor());
  } catch {
    return null;
  }
}
