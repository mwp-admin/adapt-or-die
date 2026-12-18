import type { SfxPresetDef, SfxSampleDef, SfxTuning } from '../core/content/schema';
import { planVoice, type VoicePlan } from './plan';

/** Plays plans. The browser one is `WebAudioBackend`; tests use a recorder. */
export interface SfxBackend {
  /** seconds on the audio clock */
  now(): number;
  /** `gain` is the master volume, 0..1 */
  setMaster(gain: number): void;
  play(plan: VoicePlan): { stop(): void };
  resume(): void;
  /** The audio context's state ('running', 'suspended', 'interrupted', 'closed'); backends without a context omit it (always running). */
  state?(): string;
  /** `onChange` runs when the context changes state or the output device changes; returns the unsubscribe. */
  watch?(onChange: (why: 'state' | 'device') => void): () => void;
  /** Releases the audio device (the engine builds a fresh backend after a stall). */
  close?(): void;
  /** Fetches and decodes a sound file (a path under the site root); null when it can't. Backends without files omit the three below. */
  load?(path: string): Promise<SampleBuffer | null>;
  /** One-shot: `rate` is the playback speed (= pitch), `gain` is linear. `seconds` is how long it lasts (at that rate). */
  playSample?(buf: SampleBuffer, o: { rate: number; gain: number; delay: number }): { stop(): void };
  /** The loudest sample of the latest block of output, 0..1 (the debug read of how close the mix is to clipping). */
  level?(): number;
  /** A looping sample whose gain can be eased. */
  loop?(buf: SampleBuffer, gain: number, region?: { start?: number; end?: number }): LoopHandle;
}

/** A decoded sound; opaque to the engine. */
export interface SampleBuffer {
  readonly seconds: number;
}

export interface LoopHandle {
  /** ease to `gain` over about `ease` seconds */
  setGain(gain: number, ease: number): void;
  stop(): void;
}

export interface PlayOptions {
  /** multiplies the preset's pitch */
  pitch?: number;
  volume?: number;
  /** seconds from now to start (music notes are scheduled slightly ahead) */
  delay?: number;
}

export type Bus = 'sfx' | 'music' | 'ambient';

/** Seconds the audio clock may stand still, with the context "running", before the engine builds a new one. */
const STALL_SECONDS = 2;
/** Seconds the clock may stand still when an output device change was just reported (the shorter verdict for a silent new device). */
const DEVICE_STALL_SECONDS = 0.5;
/** Seconds after a device-change event in which the short verdict applies. */
const DEVICE_WINDOW = 5;
/** Seconds between two attempts to resume a context that is not running. */
const RESUME_EVERY = 1;
/** Least seconds between two rebuilds (a device that is truly gone must not make the engine thrash). */
const REBUILD_EVERY = 5;

/** What the debug panel shows of the audio: the context, the voices per bus, the ducks, the last sound, why sounds were refused. */
export interface AudioDiag {
  /** the context's state, or 'locked' before the first gesture, 'none' without audio */
  state: string;
  /** how many times the context was rebuilt (only ever because its clock stood still) */
  rebuilds: number;
  /** 'devicechange' events seen (browsers fire them for no reason; they never rebuild on their own) */
  deviceEvents: number;
  /** resume() calls made on a context that was not running */
  resumes: number;
  /** seconds the audio clock has stood still (0 while it moves) */
  stalled: number;
  voices: Record<Bus, number>;
  /** ducks still holding the music and ambient bed down */
  ducks: number;
  /** the music and ambient gain the ducks give right now (1 = none) */
  ducked: { music: number; ambient: number };
  /** the last sound effect that started (music and the ambient bed don't count), and how many audio-clock seconds ago */
  last: { name: string; ago: number } | null;
  /** sounds refused or cut, by reason */
  refused: { muted: number; locked: number; cooldown: number; stolen: number };
  /** sample files decoded / failed */
  samples: { ready: number; failed: number };
}

export interface SfxOptions {
  /** read on every play, so a hot-reloaded sfx.json applies at once */
  tuning: () => SfxTuning;
  volume: () => number;
  /** each bus's own volume on top of the master (default 1) */
  busVolume?: (bus: Bus) => number;
  /** called once, on the first user gesture (`unlock`): browsers keep audio locked until then */
  createBackend: () => SfxBackend | null;
  random?: () => number;
  muted?: boolean;
  onMuteChange?: (muted: boolean) => void;
}

/** One sound holding the music and the ambient bed down: sinks over `attack`, stays `hold`, comes back over `release`. */
interface Duck {
  at: number;
  attack: number;
  hold: number;
  release: number;
  music: number;
  ambient: number;
}

interface Voice {
  bus: Bus;
  key?: string;
  end: number;
  stop(): void;
}

/**
 * The mixer in front of the synth: looks presets up by name, adds random pitch, climbs chains,
 * caps simultaneous voices and honours mute + master volume. No sound is special-cased here.
 */
export class SfxEngine {
  muted: boolean;
  /** sounds that actually played, by preset (for tests and the debug panel) */
  readonly played: Record<string, number> = {};
  private backend: SfxBackend | null = null;
  private readonly voices: Voice[] = [];
  private readonly lastAt = new Map<string, number>();
  private readonly chains = new Map<string, { n: number; at: number }>();
  private readonly random: () => number;
  /** decoded files by path; null = tried and failed (the synth plays instead) */
  private readonly buffers = new Map<string, SampleBuffer | null>();
  private readonly loading = new Set<string>();
  private readonly lastFile = new Map<string, number>();
  private readonly ducks: Duck[] = [];
  /** bumped whenever the backend is replaced: whatever holds nodes of the old one (loops) must start over */
  generation = 0;
  private unwatch: (() => void) | null = null;
  private resumes = 0;
  private rebuilds = 0;
  private deviceEvents = 0;
  private deviceAt = -Infinity;
  private lastTry = -Infinity;
  private lastRebuild = -Infinity;
  private lastWall = -Infinity;
  private clock = -1;
  private clockMoved = false;
  private stalled = 0;
  private last: { name: string; at: number } | null = null;
  private readonly refused = { muted: 0, locked: 0, cooldown: 0, stolen: 0 };

  constructor(private readonly opts: SfxOptions) {
    this.muted = opts.muted ?? false;
    this.random = opts.random ?? Math.random;
  }

  /** Call from a click / key / pad press. Safe to call again. */
  unlock(): void {
    if (!this.backend) {
      this.backend = this.opts.createBackend();
      this.watch();
    }
    this.backend?.setMaster(this.opts.volume());
    this.backend?.resume();
    this.preload();
  }

  /** The page came back (focus, visible): resume a context the browser suspended. Does nothing before the first gesture. */
  wake(): void {
    this.kick();
  }

  /** Asks a context that is not running to resume (and counts it, for the debug read-out). */
  private kick(): void {
    const backend = this.backend;
    if (!backend) return;
    if ((backend.state?.() ?? 'running') !== 'running') this.resumes++;
    backend.resume();
  }

  private watch(): void {
    this.unwatch?.();
    this.unwatch =
      this.backend?.watch?.((why) => {
        // A context that left "running" comes back with the next resume. A device event proves nothing by itself (macOS and
        // Bluetooth fire it all the time, and the browser moves a live context to the new output on its own): it only makes
        // `tick` judge the clock faster for a few seconds, and a context whose clock keeps moving is never replaced.
        if (why === 'device') {
          this.deviceEvents++;
          this.deviceAt = this.lastWall;
        }
        this.kick();
      }) ?? null;
  }

  /**
   * Called every frame with the wall clock in seconds (`performance.now() / 1000`): keeps the audio alive.
   * A context that is not running (the browser suspends it on a blur, a device change, power saving) is asked to resume
   * every second, with no gesture needed once the page has had one. A context that says "running" while its clock stands
   * still (the device went away) is replaced by a new one.
   */
  tick(wall: number): void {
    const backend = this.backend;
    if (!backend) return;
    const gap = wall - this.lastWall;
    this.lastWall = wall;
    const state = backend.state?.() ?? 'running';
    if (state !== 'running') {
      this.stalled = 0;
      if (wall - this.lastTry >= RESUME_EVERY) {
        this.lastTry = wall;
        this.kick();
      }
      return;
    }
    const clock = backend.now();
    if (clock !== this.clock) {
      this.clockMoved = this.clock >= 0; // the first reading is only a baseline
      this.clock = clock;
      this.stalled = 0;
    } else if (gap < 0.5) {
      // (a long gap between frames is a hidden tab or a hitch, not a verdict)
      this.stalled += gap;
      const limit = wall - this.deviceAt <= DEVICE_WINDOW ? DEVICE_STALL_SECONDS : STALL_SECONDS;
      if (this.clockMoved && this.stalled >= limit) this.rebuild(wall);
    }
  }

  /** Throws the audio context away and builds a new one; the decoded files are kept. Rate-limited; `tick` calls it only for a stalled clock. */
  rebuild(wall = this.lastWall): void {
    const old = this.backend;
    if (!old || wall - this.lastRebuild < REBUILD_EVERY) return;
    this.lastRebuild = wall;
    this.rebuilds++;
    this.stalled = 0;
    this.clock = -1;
    this.clockMoved = false;
    this.deviceAt = -Infinity;
    this.unwatch?.();
    for (const v of this.voices.splice(0)) {
      try {
        v.stop();
      } catch {
        /* the old context may already be gone */
      }
    }
    try {
      old.close?.();
    } catch {
      /* same */
    }
    // the new context's clock starts at 0: nothing timed on the old one means anything now
    this.ducks.length = 0;
    this.lastAt.clear();
    this.chains.clear();
    this.backend = this.opts.createBackend();
    this.generation++;
    this.watch();
    this.backend?.setMaster(this.opts.volume());
    this.backend?.resume();
  }

  private refuse(why: 'cooldown'): false {
    this.refused[why]++;
    return false;
  }

  /** What the audio is doing, for the debug panel and the tests. */
  diag(): AudioDiag {
    const backend = this.backend;
    const now = backend?.now() ?? 0;
    const voices = { sfx: 0, music: 0, ambient: 0 };
    for (const v of this.voices) if (v.end > now) voices[v.bus]++;
    const bufs = [...this.buffers.values()];
    return {
      state: backend ? (backend.state?.() ?? 'running') : 'locked',
      rebuilds: this.rebuilds,
      deviceEvents: this.deviceEvents,
      resumes: this.resumes,
      stalled: this.stalled,
      voices,
      ducks: this.ducks.length,
      ducked: { music: this.duckGain('music'), ambient: this.duckGain('ambient') },
      last: this.last ? { name: this.last.name, ago: now - this.last.at } : null,
      refused: { ...this.refused },
      samples: { ready: bufs.filter(Boolean).length, failed: bufs.filter((b) => b === null).length },
    };
  }

  /** Starts loading every sample the tuning names (cheap to repeat; a hot-reloaded sfx.json picks up new files). */
  preload(): void {
    if (!this.backend?.load) return;
    const t = this.opts.tuning();
    for (const s of Object.values(t.samples)) for (const f of s.files) this.fetch(t.sampleBase + f);
  }

  /** Fetches one file once; resolves with its buffer, or null if it could not be loaded. */
  fetch(path: string): Promise<SampleBuffer | null> {
    const have = this.buffers.get(path);
    if (have !== undefined) return Promise.resolve(have);
    if (!this.backend?.load || this.loading.has(path)) return Promise.resolve(null);
    this.loading.add(path);
    return this.backend.load(path).then(
      (b) => (this.buffers.set(path, b), this.loading.delete(path), b),
      () => (this.buffers.set(path, null), this.loading.delete(path), null),
    );
  }

  /** The loaded buffer for a file, or null while it is loading or if it failed. */
  buffer(path: string): SampleBuffer | null {
    return this.buffers.get(path) ?? null;
  }

  /** Has this file finished loading (or failed, or can this backend not load files at all)? */
  settled(path: string): boolean {
    return this.buffers.has(path) || !this.backend?.load;
  }

  /** Every file the tuning names that is decoded and ready. */
  get samplesReady(): number {
    return [...this.buffers.values()].filter(Boolean).length;
  }

  /** Starts a looping file (music). Null until it has loaded, or without a backend. */
  startLoop(path: string, gain: number, region?: { start?: number; end?: number }): LoopHandle | null {
    const buf = this.buffers.get(path);
    if (!this.backend?.loop || !buf) return null;
    this.backend.setMaster(this.opts.volume());
    return this.backend.loop(buf, gain, region);
  }

  /** The volume control of a bus (what loops multiply their gain by). */
  busGain(bus: Bus): number {
    this.backend?.setMaster(this.opts.volume());
    return this.opts.busVolume?.(bus) ?? 1;
  }

  /**
   * The gain the sounds that duck (`duck` in a sample def: the boss's roar, a sting) hold a bus to right now, 1 when none does.
   * Loops and music notes multiply by it; sound effects are never ducked.
   */
  duckGain(bus: Bus): number {
    if (bus === 'sfx' || !this.backend || this.ducks.length === 0) return 1;
    const now = this.backend.now();
    let gain = 1;
    for (let i = this.ducks.length - 1; i >= 0; i--) {
      const d = this.ducks[i]!;
      const t = now - d.at;
      if (t > d.attack + d.hold + d.release) {
        this.ducks.splice(i, 1);
        continue;
      }
      const k = t < 0 ? 0 : t < d.attack ? t / d.attack : t < d.attack + d.hold ? 1 : 1 - (t - d.attack - d.hold) / d.release;
      gain = Math.min(gain, 1 - (1 - d[bus]) * k);
    }
    return gain;
  }

  /** How hot the output is right now (peak, 0..1; 0 without a backend that meters). For tests and the debug panel. */
  level(): number {
    return this.backend?.level?.() ?? 0;
  }

  /** the audio clock in seconds (0 until unlocked) */
  get time(): number {
    return this.backend?.now() ?? 0;
  }

  /** Is anything going to sound: unlocked and not muted? */
  get live(): boolean {
    return this.backend !== null && !this.muted;
  }

  get unlocked(): boolean {
    return this.backend !== null;
  }

  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    if (muted) this.stopAll();
    this.opts.onMuteChange?.(muted);
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Plays the sound a game event is mapped to (`events` in sfx.json). */
  event(name: string): boolean {
    const e = this.opts.tuning().events[name];
    return e ? this.play(e.sfx, { pitch: e.pitch, volume: e.volume }) : false;
  }

  /** Returns whether anything started (muted, locked, cooling down and unknown names are silent). */
  play(name: string, o: PlayOptions = {}): boolean {
    const backend = this.backend;
    if (!backend || this.muted) {
      this.refused[this.muted ? 'muted' : 'locked']++;
      return false;
    }
    const t = this.opts.tuning();
    const sample = t.samples[name];
    if (sample && backend.playSample) {
      const played = this.playSample(name, sample, t, backend, o);
      if (played !== null) return played;
    }
    const preset = t.presets[name];
    if (!preset) return false;
    const now = backend.now();
    const last = this.lastAt.get(name);
    if (last !== undefined && now - last < preset.cooldown) return this.refuse('cooldown');
    this.lastAt.set(name, now);

    let pitch = (o.pitch ?? 1) * preset.pitch * this.chainPitch(name, preset.chain, now);
    pitch *= 1 + (this.random() * 2 - 1) * (preset.jitter ?? t.jitter);
    const vj = preset.volumeJitter ?? t.volumeJitter;
    const volume = (o.volume ?? 1) * (1 + (this.random() * 2 - 1) * vj) * (this.opts.busVolume?.(preset.bus) ?? 1);

    const bus = preset.bus;
    const cap = bus === 'sfx' ? t.maxVoices : t.busVoices[bus];
    this.voices.splice(0, this.voices.length, ...this.voices.filter((v) => v.end > now));
    for (let own = this.voices.filter((v) => v.bus === bus); own.length >= cap; ) this.steal(own.shift()!);
    backend.setMaster(this.opts.volume());
    const plan = planVoice(preset, pitch, volume);
    if (o.delay) {
      for (const l of plan.layers) l.start += o.delay;
      plan.duration += o.delay;
    }
    const handle = backend.play(plan);
    this.voices.push({ bus, end: now + plan.duration, stop: () => handle.stop() });
    if (bus === 'sfx') this.last = { name, at: now + (o.delay ?? 0) };
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  /** The pitch multiplier of a chain: repeats within its window climb. 1 without a chain. */
  private chainPitch(name: string, chain: SfxPresetDef['chain'], now: number): number {
    if (!chain) return 1;
    const key = chain.group ?? name;
    const c = this.chains.get(key);
    const n = c && now - c.at <= chain.window ? c.n + 1 : 0;
    this.chains.set(key, { n, at: now });
    return 2 ** ((Math.min(n, chain.max) * chain.step) / 12);
  }

  /**
   * Plays a recorded sound. Returns null when none of its files has loaded yet, so the caller falls back to the preset.
   */
  private playSample(name: string, def: SfxSampleDef, t: SfxTuning, backend: SfxBackend, o: PlayOptions): boolean | null {
    const ready = def.files.map((f, i) => ({ i, buf: this.buffers.get(t.sampleBase + f) })).filter((x) => x.buf);
    if (ready.length === 0) return null;
    const now = backend.now();
    const last = this.lastAt.get(name);
    if (last !== undefined && now - last < def.cooldown) return this.refuse('cooldown');
    this.lastAt.set(name, now);
    // never the same variant twice in a row
    const prev = this.lastFile.get(name);
    const pool = ready.length > 1 ? ready.filter((x) => x.i !== prev) : ready;
    const pick = pool[Math.min(pool.length - 1, Math.floor(this.random() * pool.length))]!;
    this.lastFile.set(name, pick.i);
    // a sound's recorded version climbs its preset's chain too (combo swings, DNA pickups)
    const rate = (o.pitch ?? 1) * def.pitch * this.chainPitch(name, t.presets[name]?.chain, now) * (1 + (this.random() * 2 - 1) * def.pitchJitter);
    const gain = def.volume * (o.volume ?? 1) * (1 + (this.random() * 2 - 1) * t.volumeJitter) * (this.opts.busVolume?.(def.bus) ?? 1);
    // the oldest copy of this sound goes when it has too many; the bus cap applies as for synth voices
    const key = `sample:${name}`;
    const cap = def.bus === 'sfx' ? t.maxVoices : t.busVoices[def.bus];
    this.voices.splice(0, this.voices.length, ...this.voices.filter((v) => v.end > now));
    for (const [match, max] of [[(v: Voice) => v.key === key, def.maxVoices], [(v: Voice) => v.bus === def.bus, cap]] as const) {
      // (counted fresh for each limit: the first one's steal must not be stolen again by the second)
      for (const own = this.voices.filter(match); own.length >= max; ) this.steal(own.shift()!);
    }
    backend.setMaster(this.opts.volume());
    const delay = o.delay ?? 0;
    if (def.duck) this.ducks.push({ at: now + delay, ...def.duck });
    const handle = backend.playSample!(pick.buf!, { rate, gain, delay });
    this.voices.push({ bus: def.bus, key, end: now + delay + pick.buf!.seconds / rate, stop: () => handle.stop() });
    if (def.bus === 'sfx') this.last = { name, at: now + delay };
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  /** Cuts the oldest voice of a full bus or sound to make room. */
  private steal(old: Voice): void {
    old.stop();
    this.refused.stolen++;
    const at = this.voices.indexOf(old);
    if (at >= 0) this.voices.splice(at, 1);
  }

  /** How many voices are still sounding. */
  get active(): number {
    const now = this.backend?.now() ?? 0;
    return this.voices.filter((v) => v.end > now).length;
  }

  private stopAll(): void {
    for (const v of this.voices.splice(0)) v.stop();
  }
}
