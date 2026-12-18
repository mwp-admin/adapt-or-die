import { dbOf, KEEP_ALIVE_DEFAULT, type BackendInfo, type KeepAliveSetup } from './audioReport';
import type { LayerPlan, VoicePlan } from './plan';
import type { Bus, LoopHandle, SampleBuffer, SfxBackend } from './SfxEngine';

const FLOOR = 0.0001; // exponential ramps cannot reach 0
/**
 * Levels of the keep-alive: a low hum and a little noise, about -70 and -74 dB, a few steps of a 16-bit output, so no device or OS
 * sees digital silence in a quiet gap (a Bluetooth headset or a Mac in power saving puts an idle output to sleep, and the
 * context's clock stops with it). The hum is one narrow line that a lossy Bluetooth codec keeps (it can round a tiny broadband
 * noise down to zero); the noise keeps the whole band from being flat. Both are far below what any headphone makes audible.
 */
/** The noise under the hum is this fraction of the hum's level (0.0002 against 0.0003 by default). */
const NOISE_OF_HUM = 2 / 3;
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

/**
 * Renders plans with WebAudio: oscillators and filtered noise, and recorded samples.
 *
 *   sound effects ── limiter ──┐
 *   music, ambient bed ────────┴─ mix ── master volume ── soft clip ── meter ── out
 *
 * A pile-up of effects (a spin on a crowd, a boss fight) makes the limiter take 15 dB or more off its input for about a
 * second. Anything that goes through it dips with it, so the music and the bed go around it and only meet the effects at
 * the soft clipper, which keeps the sum under full scale.
 */
export class WebAudioBackend implements SfxBackend {
  private readonly master: GainNode;
  /** where each bus enters the graph */
  private readonly inputs: Record<Bus, AudioNode>;
  private readonly noise: AudioBuffer;
  private readonly meter: AnalyserNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly block: Float32Array<ArrayBuffer>;

  /** `base` is the site root that sample paths are relative to (Vite's BASE_URL) */
  /** `ka` is the keep-alive to feed the output (the `?ka=` and `?kafreq=` experiment flags change it) */
  constructor(private readonly ctx: AudioContext, private readonly base = '/', private readonly ka: KeepAliveSetup = KEEP_ALIVE_DEFAULT) {
    this.master = ctx.createGain();
    // Many effects at once (a spin on a crowd) must not clip: a fast compressor takes the bulk off, a soft clipper rounds what is left.
    const limiter = (this.limiter = ctx.createDynamicsCompressor());
    limiter.threshold.value = -12;
    limiter.knee.value = 6;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.16;
    const mix = ctx.createGain();
    const sfx = ctx.createGain();
    const bed = ctx.createGain();
    sfx.connect(limiter).connect(mix);
    bed.connect(mix);
    this.inputs = { sfx, music: bed, ambient: bed };
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    this.block = new Float32Array(this.meter.fftSize);
    mix.connect(this.master).connect(clip).connect(this.meter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.keepAlive(ctx);
  }

  /**
   * A constant, inaudible hum and noise straight into the output (after the limiter, around the master volume, the clipper and
   * the meter, so neither a mute nor the limiter gates it), so the output never goes idle: in the town, in menus and in pause too.
   */
  private keepAlive(ctx: AudioContext): void {
    if (!this.ka.on) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = this.ka.hum * NOISE_OF_HUM;
    src.connect(g).connect(ctx.destination);
    src.start();
    const hum = ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = this.ka.hz;
    const hg = ctx.createGain();
    hg.gain.value = this.ka.hum;
    hum.connect(hg).connect(ctx.destination);
    hum.start();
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

  /** dB the limiter is taking off the mix right now (the node reports it as a negative number). */
  reduction(): number {
    return -this.limiter.reduction;
  }

  info(): BackendInfo {
    const ctx = this.ctx;
    return {
      state: ctx.state,
      sampleRate: ctx.sampleRate,
      baseLatency: ctx.baseLatency ?? 0,
      outputLatency: ctx.outputLatency ?? 0,
      currentTime: ctx.currentTime,
      keepAlive: { on: this.ka.on, humHz: this.ka.hz, humDb: dbOf(this.ka.hum), noiseDb: dbOf(this.ka.hum * NOISE_OF_HUM) },
    };
  }

  setMaster(gain: number): void {
    this.master.gain.value = gain;
  }

  /** Safari reports "interrupted" (a call, a lock screen) where Chrome says "suspended"; both want a resume. */
  resume(): void {
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(() => undefined);
  }

  /** The context says "running" but its clock stands still: stop it and start it again (resume alone does nothing to a running one). */
  nudge(): void {
    if (this.ctx.state !== 'running') return this.resume();
    this.ctx.suspend().then(() => this.ctx.resume()).catch(() => undefined);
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

  play(plan: VoicePlan, bus: Bus = 'sfx'): { stop(): void } {
    const out = this.ctx.createGain();
    out.connect(this.inputs[bus]);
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

  playSample(buf: SampleBuffer, o: { rate: number; gain: number; delay: number; bus?: Bus }): { stop(): void } {
    const src = this.ctx.createBufferSource();
    src.buffer = (buf as unknown as { audio: AudioBuffer }).audio;
    src.playbackRate.value = o.rate;
    const g = this.ctx.createGain();
    g.gain.value = o.gain;
    src.connect(g).connect(this.inputs[o.bus ?? 'sfx']);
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

  loop(buf: SampleBuffer, gain: number, region?: { start?: number; end?: number }, bus: Bus = 'music'): LoopHandle {
    const src = this.ctx.createBufferSource();
    src.buffer = (buf as unknown as { audio: AudioBuffer }).audio;
    src.loop = true;
    if (region?.start !== undefined) src.loopStart = region.start;
    if (region?.end !== undefined) src.loopEnd = region.end;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.inputs[bus]);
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
export function createWebAudioBackend(base = '/', ka: KeepAliveSetup = KEEP_ALIVE_DEFAULT): SfxBackend | null {
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new WebAudioBackend(new Ctor(), base, ka);
  } catch {
    return null;
  }
}
