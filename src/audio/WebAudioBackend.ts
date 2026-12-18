import type { LayerPlan, VoicePlan } from './plan';
import type { LoopHandle, SampleBuffer, SfxBackend } from './SfxEngine';

const FLOOR = 0.0001; // exponential ramps cannot reach 0
const TAIL = 0.03;
/** the output is levelled so peaks stay under this, however many voices play */
const CEILING = 0.97;
/** where the soft clipper starts to round peaks off (of full scale) */
const KNEE = 0.78;

/** Transfer curve of the last stage: untouched below the knee, then rounded off toward the ceiling (never above it). */
export function softClipCurve(samples = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= KNEE ? a : KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE)));
  }
  return curve;
}

/** Renders plans with WebAudio: oscillators and filtered noise through one master gain and a limiter. */
export class WebAudioBackend implements SfxBackend {
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly meter: AnalyserNode;
  private readonly block: Float32Array<ArrayBuffer>;

  /** `base` is the site root that sample paths are relative to (Vite's BASE_URL) */
  constructor(private readonly ctx: AudioContext, private readonly base = '/') {
    this.master = ctx.createGain();
    // Many voices at once (a spin on a crowd) must not clip: a fast compressor takes the bulk off, a soft clipper rounds what is left.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 6;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    this.block = new Float32Array(this.meter.fftSize);
    this.master.connect(limiter).connect(clip).connect(this.meter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  now(): number {
    return this.ctx.currentTime;
  }

  /** The loudest sample of the last ~46 ms of output (0..1): a debug read, polled by the e2e and the debug panel. */
  level(): number {
    this.meter.getFloatTimeDomainData(this.block);
    let peak = 0;
    for (const v of this.block) peak = Math.max(peak, Math.abs(v));
    return peak;
  }

  setMaster(gain: number): void {
    this.master.gain.value = gain;
  }

  /** Safari reports "interrupted" (a call, a lock screen) where Chrome says "suspended"; both want a resume. */
  resume(): void {
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => undefined);
  }

  state(): string {
    return this.ctx.state;
  }

  watch(onChange: (why: 'state' | 'device') => void): () => void {
    const state = () => onChange('state');
    const device = () => onChange('device');
    this.ctx.addEventListener('statechange', state);
    const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    devices?.addEventListener?.('devicechange', device);
    return () => {
      this.ctx.removeEventListener('statechange', state);
      devices?.removeEventListener?.('devicechange', device);
    };
  }

  close(): void {
    this.ctx.close().catch(() => undefined);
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

  async load(path: string): Promise<SampleBuffer | null> {
    const res = await fetch(this.base + path);
    if (!res.ok) return null;
    const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
    return { seconds: buf.duration, audio: buf } as SampleBuffer;
  }

  playSample(buf: SampleBuffer, o: { rate: number; gain: number; delay: number }): { stop(): void } {
    const src = this.ctx.createBufferSource();
    src.buffer = (buf as unknown as { audio: AudioBuffer }).audio;
    src.playbackRate.value = o.rate;
    const g = this.ctx.createGain();
    g.gain.value = o.gain;
    src.connect(g).connect(this.master);
    src.start(this.ctx.currentTime + o.delay);
    return {
      stop: () => {
        const t = this.ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(0, t + 0.02);
        src.stop(t + 0.03);
      },
    };
  }

  loop(buf: SampleBuffer, gain: number, region?: { start?: number; end?: number }): LoopHandle {
    const src = this.ctx.createBufferSource();
    src.buffer = (buf as unknown as { audio: AudioBuffer }).audio;
    src.loop = true;
    if (region?.start !== undefined) src.loopStart = region.start;
    if (region?.end !== undefined) src.loopEnd = region.end;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.master);
    src.start();
    return {
      setGain: (v, ease) => g.gain.setTargetAtTime(v, this.ctx.currentTime, Math.max(0.01, ease / 3)),
      stop: () => {
        const t = this.ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(0, t + 0.1);
        src.stop(t + 0.12);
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
export function createWebAudioBackend(base = '/'): SfxBackend | null {
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new WebAudioBackend(new Ctor(), base);
  } catch {
    return null;
  }
}
