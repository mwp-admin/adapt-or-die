import type { SfxPresetDef, SfxSampleDef, SfxTuning } from '../core/content/schema';
import { formatAudioReport, type BackendInfo } from './audioReport';
import { planVoice, type VoicePlan } from './plan';

/** Plays plans. The browser one is `WebAudioBackend`; tests use a recorder. */
export interface SfxBackend {
  /** seconds on the audio clock */
  now(): number;
  /** `gain` is the master volume, 0..1 */
  setMaster(gain: number): void;
  /** `bus` says where it is mixed: only the sound effects go through the limiter; the music and the ambient bed bypass it, so a pile-up of effects cannot pump them */
  play(plan: VoicePlan, bus?: Bus): { stop(): void };
  resume(): void;
  /** Wakes a context that says "running" while its clock stands still (stop and start again). Backends without one omit it. */
  nudge?(): void;
  /** The audio context's state ('running', 'suspended', 'interrupted', 'closed'); backends without a context omit it (always running). */
  state?(): string;
  /** `onChange` runs when the context changes state or the output device changes; returns the unsubscribe. */
  watch?(onChange: (why: 'state' | 'device') => void): () => void;
  /** Releases the audio device (the engine builds a fresh backend after a stall). */
  close?(): void;
  /** Fetches and decodes a sound file (a path under the site root); null when it can't. Backends without files omit the three below. */
  load?(path: string): Promise<SampleBuffer | null>;
  /** One-shot: `rate` is the playback speed (= pitch), `gain` is linear. `seconds` is how long it lasts (at that rate). */
  playSample?(buf: SampleBuffer, o: { rate: number; gain: number; delay: number; bus?: Bus }): { stop(): void };
  /** The loudest sample of the latest block of output, 0..1 (the debug read of how close the mix is to clipping). */
  level?(): number;
  /** How many dB the master limiter is pulling the mix down right now (0 = not touching it). */
  reduction?(): number;
  /** The context's numbers and the keep-alive in use, for the audio report. */
  info?(): BackendInfo;
  /** A looping sample whose gain can be eased. */
  loop?(buf: SampleBuffer, gain: number, region?: { start?: number; end?: number }, bus?: Bus): LoopHandle;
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

/** Seconds of near-silent output (with something meant to be sounding) before the ring log says so. */
const SILENT_SECONDS = 1.5;
/** The master limiter pulling the mix down by this many dB counts as pumping; the ring log notes how long it lasted. */
const LIMITER_DB = 6;
/** A sound cut with at least this many seconds still to ring is a cut worth noting. */
const AUDIBLE_CUT = 0.25;
/** A gap between two frames at least this long is a hitch worth noting (the stall verdict ignores gaps of 0.5 s and more). */
const HITCH_SECONDS = 0.25;
/** Seconds a file that failed to load waits before its next try, one entry per try (a flaky connection must not cost the session its music). */
const RETRY_AFTER = [2, 5, 12, 30, 60, 120];
/** Seconds after a context starts in which the limiter's reading means nothing (it starts out reporting a deep cut on silence). */
const LIMITER_WARMUP = 2;
/** Seconds the audio clock may drift from the wall clock between two "clock" notes (it runs level with it while the output plays). */
const DRIFT_NOTE = 0.25;
/** How many events the ring log keeps. */
const RING = 60;

export type AudioEventKind = 'rebuild' | 'state' | 'device' | 'stall' | 'hitch' | 'cut' | 'duck' | 'limiter' | 'sample' | 'silent' | 'clock';

/** One "the sound went quiet, or might have" moment: when (the wall clock, seconds), what kind, and the reason in words. */
export interface AudioEvent {
  at: number;
  kind: AudioEventKind;
  why: string;
  /** how many times this same thing happened within a second of each other (a crowd of cuts is one line) */
  n: number;
  key?: string;
}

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
  refused: { muted: number; locked: number; cooldown: number; stolen: number; /** of the cut ones, how many still had a quarter second or more to ring */ heard: number };
  /** sample files decoded / failed */
  samples: { ready: number; failed: number };
  /** the master limiter's pull on the mix right now, in dB (0 = none), and the most it pulled since the page loaded */
  limiter: { now: number; max: number };
  /** the audio clock against the wall clock (`performance.now`), both in seconds since the context started; `drift` = audio minus wall, 0 while the output plays */
  clock: { audio: number; wall: number; drift: number };
  /** the last few ring-log events, newest first (`ago` in seconds) */
  events: { ago: number; kind: AudioEventKind; why: string; n: number }[];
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
  name: string;
  at: number;
  attack: number;
  hold: number;
  release: number;
  music: number;
  ambient: number;
}

interface Voice {
  bus: Bus;
  name: string;
  key?: string;
  /** audio-clock second the voice starts sounding (a scheduled note is later than now) */
  start: number;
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
  /** files that failed to load, and when (wall seconds) the next try is due */
  private readonly retries = new Map<string, { tries: number; at: number }>();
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
  /** audio and wall time of the first look at this context, and the drift last written to the ring log */
  private clockBase: { audio: number; wall: number } | null = null;
  private driftNoted = 0;
  private stalled = 0;
  private last: { name: string; at: number } | null = null;
  private readonly refused = { muted: 0, locked: 0, cooldown: 0, stolen: 0, heard: 0 };
  private readonly ring: AudioEvent[] = [];
  /** the loops now running and the gain each was last asked for (the ring log's "something should be audible") */
  private readonly loops = new Set<{ gain: number }>();
  private stalledSince = -1;
  private nudged = false;
  private silentFor = 0;
  private silentLogged = false;
  private lastLevelAt = -Infinity;
  private limiting: { since: number; max: number } | null = null;
  private duckEp: { since: number; min: number } | null = null;
  private limiterNow = 0;
  private limiterMax = 0;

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
          this.note('device', `output device change reported; ${this.clockText()}`);
        } else {
          this.note('state', `context ${this.backend?.state?.() ?? 'running'}; ${this.clockText()}`);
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
    if (gap >= HITCH_SECONDS && gap < 1e6) this.note('hitch', `frame took ${gap.toFixed(2)}s`);
    this.retryLoads(wall);
    this.watchLimiter(backend, wall);
    this.watchClock(backend, wall);
    this.watchOutput(backend, gap);
    this.watchDuckEpisode(backend.now());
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
      if (this.stalledSince >= 0) this.note('stall', `clock moved again after ${(wall - this.stalledSince).toFixed(1)}s`);
      this.stalledSince = -1;
      this.stalled = 0;
      this.nudged = false;
    } else if (gap < 0.5) {
      // (a long gap between frames is a hidden tab or a hitch, not a verdict)
      this.stalled += gap;
      if (this.stalled >= 0.3 && this.stalledSince < 0) {
        this.stalledSince = wall - this.stalled;
        this.nudged = false;
        this.note('stall', `audio clock stands still; ${this.clockText()}`);
      }
      // first try to wake it (an idle output stream, a "running" context that lost its device); only a context that stays stuck is replaced
      if (this.stalledSince >= 0 && !this.nudged && this.clockMoved) {
        this.nudged = true;
        this.resumes++;
        this.note('stall', `asked the stuck context to stop and resume; ${this.clockText()}`);
        if (backend.nudge) backend.nudge();
        else backend.resume();
      }
      const limit = wall - this.deviceAt <= DEVICE_WINDOW ? DEVICE_STALL_SECONDS : STALL_SECONDS;
      if (this.clockMoved && this.stalled >= limit) this.rebuild(wall, `clock stood still ${this.stalled.toFixed(1)}s`);
    }
  }

  /** The audio clock against the wall clock since this context started (0 drift = the output has played the whole time). */
  private clockRead(): { audio: number; wall: number; drift: number } {
    const base = this.clockBase;
    const audio = this.backend?.now() ?? 0;
    if (!base || !Number.isFinite(this.lastWall)) return { audio: 0, wall: 0, drift: 0 };
    const a = audio - base.audio;
    const w = this.lastWall - base.wall;
    return { audio: a, wall: w, drift: a - w };
  }

  private clockText(): string {
    const c = this.clockRead();
    return `audio clock ${c.audio.toFixed(1)}s, wall ${c.wall.toFixed(1)}s, ${c.drift < 0 ? 'behind' : 'ahead'} ${Math.abs(c.drift).toFixed(1)}s`;
  }

  /**
   * Audio time (`currentTime`) against wall time (`performance.now`): while the output plays they move together; an output that
   * went to sleep (a Bluetooth headset) stops the audio clock and the gap grows. One note each time the gap moves by a quarter second.
   */
  private watchClock(backend: SfxBackend, wall: number): void {
    if (!this.clockBase) this.clockBase = { audio: backend.now(), wall };
    const d = this.clockRead().drift;
    if (Math.abs(d - this.driftNoted) >= DRIFT_NOTE) {
      this.driftNoted = d;
      this.note('clock', this.clockText(), 'clock');
    }
  }

  /** The master limiter: notes an episode of it pulling the mix down hard (what makes music and ambience duck under a big fight). */
  private watchLimiter(backend: SfxBackend, wall: number): void {
    const db = backend.now() < LIMITER_WARMUP ? 0 : (backend.reduction?.() ?? 0);
    this.limiterNow = db;
    this.limiterMax = Math.max(this.limiterMax, db);
    if (this.limiting) {
      this.limiting.max = Math.max(this.limiting.max, db);
      if (db < LIMITER_DB / 2) {
        this.note('limiter', `pulled the mix down ${this.limiting.max.toFixed(0)} dB for ${(wall - this.limiting.since).toFixed(1)}s`);
        this.limiting = null;
      }
    } else if (db >= LIMITER_DB) {
      this.limiting = { since: wall, max: db };
    }
  }

  /**
   * The output itself: with a context running, not muted, and a loop up or a sound playing, the meter must read something.
   * Near-silence for a moment is the dropout, whatever caused it, and is noted once per episode.
   */
  private watchOutput(backend: SfxBackend, gap: number): void {
    if (!backend.level || this.muted || (backend.state?.() ?? 'running') !== 'running') {
      this.silentFor = 0;
      this.silentLogged = false;
      return;
    }
    const now = backend.now();
    const loud = [...this.loops].some((l) => l.gain > 0.02) || this.voices.some((v) => v.end > now && v.start <= now);
    if (!loud || backend.level() > 0.0005) {
      this.silentFor = 0;
      this.silentLogged = false;
      return;
    }
    this.silentFor += gap < 0.5 ? gap : 0;
    if (this.silentFor >= SILENT_SECONDS && !this.silentLogged) {
      this.silentLogged = true;
      this.note('silent', `output is silent (${this.active} voices, ${this.loops.size} loops, music duck x${this.duckGain('music').toFixed(2)}, clock ${this.stalled > 0 ? 'still' : 'moving'}; ${this.clockText()})`);
    }
  }

  /** The music held down by ducks: one note per stretch, with how long it lasted and how low it went (a chain of kills can hold it down for long). */
  private watchDuckEpisode(now: number): void {
    const g = Math.min(this.duckGain('music'), this.duckGain('ambient')); // (this also drops the ducks that are over)
    if (g < 0.95) {
      this.duckEp = this.duckEp ? { ...this.duckEp, min: Math.min(this.duckEp.min, g) } : { since: now, min: g };
    } else if (this.duckEp) {
      const len = now - this.duckEp.since;
      if (len >= 1) this.note('duck', `music and ambience held down to x${this.duckEp.min.toFixed(2)} for ${len.toFixed(1)}s`);
      this.duckEp = null;
    }
  }

  /** Throws the audio context away and builds a new one; the decoded files are kept. Rate-limited; `tick` calls it only for a stalled clock. */
  rebuild(wall = this.lastWall, why = 'asked for'): void {
    const old = this.backend;
    if (!old || wall - this.lastRebuild < REBUILD_EVERY) return;
    this.lastRebuild = wall;
    this.note('rebuild', `new audio context: ${why}; ${this.clockText()}; ${this.voices.length} voices and ${this.loops.size} loops dropped`);
    this.stalledSince = -1;
    this.loops.clear();
    this.rebuilds++;
    this.stalled = 0;
    this.clock = -1;
    this.clockMoved = false;
    this.clockBase = null;
    this.driftNoted = 0;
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

  /** Notes a moment the sound went quiet (or might have), newest last. The debug panel shows the last few; `events()` has them all. */
  private note(kind: AudioEventKind, why: string, key?: string): void {
    const at = Number.isFinite(this.lastWall) ? this.lastWall : 0;
    const prev = this.ring[this.ring.length - 1];
    if (key !== undefined && prev?.key === key && at - prev.at < 1) {
      prev.n++;
      prev.at = at;
      prev.why = why;
      return;
    }
    this.ring.push({ at, kind, why, n: 1, key });
    if (this.ring.length > RING) this.ring.shift();
  }

  /** The whole ring log, oldest first (tests and the debug probes). */
  events(): readonly AudioEvent[] {
    return this.ring;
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
      limiter: { now: this.limiterNow, max: this.limiterMax },
      clock: this.clockRead(),
      events: this.ring.slice(-5).reverse().map((e) => ({ ago: Math.max(0, (Number.isFinite(this.lastWall) ? this.lastWall : 0) - e.at), kind: e.kind, why: e.why, n: e.n })),
    };
  }

  /** The audio report (F9): the diag, the ring log and the context's numbers as one block of text to paste into a chat. */
  report(env: { userAgent: string; url: string; visibility: string; focused: boolean; now: Date }): string {
    return formatAudioReport({
      diag: this.diag(),
      events: this.ring,
      info: this.backend?.info?.() ?? null,
      wall: Number.isFinite(this.lastWall) ? this.lastWall : 0,
      peak: this.backend?.level?.() ?? null,
      env,
    });
  }

  /** Starts loading every sample the tuning names (cheap to repeat; a hot-reloaded sfx.json picks up new files). */
  preload(): void {
    if (!this.backend?.load) return;
    const t = this.opts.tuning();
    for (const s of Object.values(t.samples)) for (const f of s.files) this.fetch(t.sampleBase + f);
  }

  /** Fetches one file once; resolves with its buffer, or null if it could not be loaded (it is tried again later: see `tick`). */
  fetch(path: string): Promise<SampleBuffer | null> {
    const have = this.buffers.get(path);
    if (have !== undefined) return Promise.resolve(have);
    if (!this.backend?.load || this.loading.has(path)) return Promise.resolve(null);
    return this.load(path);
  }

  private load(path: string): Promise<SampleBuffer | null> {
    this.loading.add(path);
    const failed = (why: string): null => {
      this.buffers.set(path, null);
      this.loading.delete(path);
      const tries = (this.retries.get(path)?.tries ?? 0) + 1;
      const wait = RETRY_AFTER[tries - 1];
      if (wait !== undefined) this.retries.set(path, { tries, at: (Number.isFinite(this.lastWall) ? this.lastWall : 0) + wait });
      else this.retries.delete(path);
      this.note('sample', `${path} ${why}${wait !== undefined ? `; trying again in ${wait}s` : '; given up'}`);
      return null;
    };
    return this.backend!.load!(path).then(
      (b) => {
        if (!b) return failed('did not load (not found)');
        this.buffers.set(path, b);
        this.loading.delete(path);
        this.retries.delete(path);
        return b;
      },
      (err: unknown) => failed(`did not load: ${err instanceof Error ? err.message : String(err)}`),
    );
  }

  /** Tries the files that failed again once their wait is over; one that comes back replaces the failure (the music then picks it up). */
  private retryLoads(wall: number): void {
    for (const [path, r] of this.retries) {
      if (wall < r.at || this.loading.has(path)) continue;
      r.at = Infinity; // (until this try says how it went)
      void this.load(path);
    }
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
  startLoop(path: string, gain: number, region?: { start?: number; end?: number }, bus: Bus = 'music'): LoopHandle | null {
    const buf = this.buffers.get(path);
    if (!this.backend?.loop || !buf) return null;
    this.backend.setMaster(this.opts.volume());
    const handle = this.backend.loop(buf, gain, region, bus);
    const mine = { gain };
    this.loops.add(mine);
    return {
      setGain: (g, ease) => {
        mine.gain = g;
        handle.setGain(g, ease);
      },
      stop: () => {
        this.loops.delete(mine);
        handle.stop();
      },
    };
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
    for (let own = this.voices.filter((v) => v.bus === bus); own.length >= cap; ) this.steal(this.quietest(own), `${bus} bus full (${cap})`);
    backend.setMaster(this.opts.volume());
    const plan = planVoice(preset, pitch, volume);
    if (o.delay) {
      for (const l of plan.layers) l.start += o.delay;
      plan.duration += o.delay;
    }
    const handle = backend.play(plan, bus);
    this.voices.push({ bus, name, start: now + (o.delay ?? 0), end: now + plan.duration, stop: () => handle.stop() });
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
    for (const [match, max, why] of [[(v: Voice) => v.key === key, def.maxVoices, `${name} has ${def.maxVoices} at a time`], [(v: Voice) => v.bus === def.bus, cap, `${def.bus} bus full (${cap})`]] as const) {
      // (counted fresh for each limit: the first one's steal must not be stolen again by the second)
      for (const own = this.voices.filter(match); own.length >= max; ) this.steal(this.quietest(own), why);
    }
    backend.setMaster(this.opts.volume());
    const delay = o.delay ?? 0;
    if (def.duck) {
      this.ducks.push({ name, at: now + delay, ...def.duck });
    }
    const handle = backend.playSample!(pick.buf!, { rate, gain, delay, bus: def.bus });
    this.voices.push({ bus: def.bus, name, key, start: now + delay, end: now + delay + pick.buf!.seconds / rate, stop: () => handle.stop() });
    if (def.bus === 'sfx') this.last = { name, at: now + delay };
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  /**
   * The voice a full bus gives up: the one nearest its end (it is the quietest already, and cutting it costs the least),
   * not the oldest, which may be a long telegraph or roar that still has a second to ring. Removes it from `own`.
   */
  private quietest(own: Voice[]): Voice {
    let at = 0;
    for (let i = 1; i < own.length; i++) if (own[i]!.end < own[at]!.end) at = i;
    return own.splice(at, 1)[0]!;
  }

  /** Cuts a voice of a full bus or sound to make room. */
  private steal(old: Voice, why: string): void {
    old.stop();
    this.refused.stolen++;
    const now = this.backend?.now() ?? 0;
    // (a sound that had all but finished, or not yet begun, is no audible cut)
    if (old.end - now >= AUDIBLE_CUT && old.start <= now) this.refused.heard++;
    if (old.end - now >= AUDIBLE_CUT && old.start <= now) this.note('cut', `${old.name} (${old.bus}) cut ${(now - old.start).toFixed(1)}s in, ${(old.end - now).toFixed(1)}s left: ${why}`, `cut:${old.name}`);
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
