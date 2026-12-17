// The music loop and the ambient bed, from data/tuning/music.json. Everything is a note played through SfxEngine
// (so mute, volumes and voice caps apply) and scheduled a little ahead on the audio clock, so tempo stays steady
// whatever the frame rate. Tracks come in as the intensity (the wave) rises.
import type { MusicTuning } from '../core/content/schema';
import type { LoopHandle, SampleBuffer, SfxEngine } from './SfxEngine';

/** What the game tells the soundscape each frame. */
export interface SoundState {
  /** the wave now underway (0 before the first) */
  wave: number;
  /** any germs alive: the music lulls between waves */
  combat: boolean;
  /** the run is on: false on the title card and after death, which lets the music fall silent */
  playing: boolean;
}

/** A note's frequency: `degree` of the scale (wrapping up an octave), `shift` semitones and `octave` octaves above the root. */
export function noteHz(cfg: Pick<MusicTuning, 'root' | 'scale'>, degree: number, shift = 0, octave = 0): number {
  const n = cfg.scale.length;
  const oct = Math.floor(degree / n);
  const semis = cfg.scale[((degree % n) + n) % n]! + 12 * (oct + octave) + shift;
  return cfg.root * 2 ** (semis / 12);
}

/** 0..1: how hard the music plays for this wave. */
export function intensityFor(cfg: Pick<MusicTuning, 'rampWaves' | 'lull'>, wave: number, combat: boolean): number {
  const base = Math.min(1, Math.max(0, (wave - 1) / (cfg.rampWaves - 1)));
  return Math.min(1, Math.max(0, combat ? base : base - cfg.lull));
}

/** The gain a loop's curve gives at this intensity: linear between its points, flat outside, square-rooted (equal-power crossfade). */
export function loopGain(curve: readonly (readonly [number, number])[], intensity: number): number {
  const pts = [...curve].sort((a, b) => a[0] - b[0]);
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (intensity <= first[0]) return Math.sqrt(first[1]);
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    if (intensity <= x1) {
      const [x0, y0] = pts[i - 1]!;
      return Math.sqrt(y0 + ((y1 - y0) * (intensity - x0)) / (x1 - x0 || 1));
    }
  }
  return Math.sqrt(last[1]);
}

/** Opus in ogg where the browser plays it (smaller), else the mp3 the data names. `canOgg` is injectable for tests. */
export function loopFile(file: string, canOgg: boolean = canPlayOgg()): string {
  return canOgg ? file.replace(/\.mp3$/, '.ogg') : file;
}

let oggOk: boolean | undefined;
function canPlayOgg(): boolean {
  oggOk ??= typeof document !== 'undefined' && document.createElement('audio').canPlayType('audio/ogg; codecs=opus') !== '';
  return oggOk;
}

type LoopEngine = Pick<SfxEngine, 'play' | 'time' | 'live' | 'fetch' | 'buffer' | 'settled' | 'startLoop' | 'busGain'>;

export class Soundscape {
  /** 0..1, eased toward the wave's intensity */
  intensity = 0;
  private next = -1;
  private step = 0;
  private nextBeat = -1;
  private nextFlow = -1;
  private readonly loops = new Map<string, LoopHandle>();

  /** the recorded loops, once every one is loaded (until then, and if one fails, the synth tracks play) */
  get loopsPlaying(): boolean {
    return this.loops.size > 0;
  }

  constructor(
    private readonly sfx: Pick<SfxEngine, 'play' | 'time' | 'live'> & Partial<LoopEngine>,
    private readonly tuning: () => MusicTuning,
  ) {}

  /** Back to the start of the loop (a restarted run). */
  reset(): void {
    this.next = this.nextBeat = this.nextFlow = -1;
    this.step = 0;
    this.intensity = 0;
    // the loops keep running: they restart nothing, they just ease back to the calm mix as the intensity falls
  }

  update(dt: number, s: SoundState): void {
    const cfg = this.tuning();
    const target = s.playing ? intensityFor(cfg, s.wave, s.combat) : 0;
    const d = cfg.smooth * dt;
    this.intensity += Math.max(-d, Math.min(d, target - this.intensity));
    if (!this.sfx.live) {
      // muted or still locked: stay at "now" so unmuting doesn't replay a backlog
      this.next = this.nextBeat = this.nextFlow = -1;
      this.stopLoops();
      return;
    }
    const now = this.sfx.time;
    const until = now + cfg.lookahead;
    this.ambient(cfg, now, until);
    const recorded = this.updateLoops(cfg, s);
    if (s.playing && !recorded) this.music(cfg, now, until);
    else this.next = -1;
  }

  private stopLoops(): void {
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
  }

  /**
   * Keeps the recorded loops running and crossfaded. False means there are none to play (no loops in the data, or a file
   * failed), so the synth tracks do. While the files are still loading it is true and quiet: the synth must not start
   * a bar that the recording then replaces.
   */
  private updateLoops(cfg: MusicTuning, s: SoundState): boolean {
    const set = cfg.loops;
    const e = this.sfx;
    if (!set || !e.fetch || !e.buffer || !e.settled || !e.startLoop || !e.busGain) return false;
    const ogg = canPlayOgg();
    const paths = set.tracks.map((t) => set.base + loopFile(t.file, ogg));
    for (const p of paths) if (!e.settled(p)) void e.fetch(p);
    if (this.loops.size === 0) {
      if (!paths.every((p) => e.buffer!(p))) return !paths.every((p) => e.settled!(p));
      // all start on the same tick, so loops of one length stay in step
      set.tracks.forEach((t, i) => {
        const h = e.startLoop!(paths[i]!, 0, { start: t.loopStart, end: t.loopEnd });
        if (h) this.loops.set(t.name, h);
      });
      if (this.loops.size !== set.tracks.length) return this.stopLoops(), false;
    }
    const bus = e.busGain(this.busName);
    const idle = s.playing ? 1 : set.idle;
    for (const t of set.tracks) this.loops.get(t.name)?.setGain(loopGain(t.curve, this.intensity) * t.volume * idle * bus, set.ease);
    return true;
  }
  private readonly busName = 'music' as const;

  private ambient(cfg: MusicTuning, now: number, until: number): void {
    const { heartbeat, flow } = cfg.ambient;
    if (this.nextBeat < now - 0.5) this.nextBeat = now;
    while (this.nextBeat < until) {
      this.sfx.play(heartbeat.preset, { volume: heartbeat.volume, delay: Math.max(0, this.nextBeat - now) });
      this.nextBeat += 60 / heartbeat.bpm;
    }
    if (this.nextFlow < now - 0.5) this.nextFlow = now;
    while (this.nextFlow < until) {
      this.sfx.play(flow.preset, { volume: flow.volume, delay: Math.max(0, this.nextFlow - now) });
      this.nextFlow += flow.every;
    }
  }

  private music(cfg: MusicTuning, now: number, until: number): void {
    const len = cfg.tracks[0]?.steps.length ?? 16;
    if (this.next < now - 0.5) this.next = now;
    while (this.next < until) {
      const bar = Math.floor(this.step / len) % cfg.progression.length;
      const at = this.step % len;
      const delay = Math.max(0, this.next - now);
      for (const t of cfg.tracks) {
        const note = t.steps[at];
        if (note === null || note === undefined) continue;
        if (this.intensity < t.from || this.intensity > t.to) continue;
        const fade = Math.min(1, (this.intensity - t.from) / cfg.fadeIn);
        const shift = t.follow ? cfg.progression[bar]! : 0;
        for (const deg of Array.isArray(note) ? note : [note]) {
          this.sfx.play(t.preset, { pitch: t.pitched ? noteHz(cfg, deg, shift, t.octave) : 1, volume: t.volume * fade, delay });
        }
      }
      const bpm = cfg.bpm[0] + (cfg.bpm[1] - cfg.bpm[0]) * this.intensity;
      this.next += 60 / bpm / 4;
      this.step++;
    }
  }
}
