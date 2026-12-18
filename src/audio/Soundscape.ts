// The music loop and the ambient bed, from data/tuning/music.json. Everything is a note played through SfxEngine
// (so mute, volumes and voice caps apply) and scheduled a little ahead on the audio clock, so tempo stays steady
// whatever the frame rate. Tracks come in as the intensity (the wave) rises.
import type { MusicTuning, RoomType } from '../core/content/schema';
import type { LoopHandle, SampleBuffer, SfxEngine } from './SfxEngine';

/** Where the music is: the title card, town and map; a run's chambers; the boss chamber; the run just won or lost (a sting, then quiet). */
export type MusicScene = 'town' | 'run' | 'boss' | 'won' | 'dead';

/** What the game tells the soundscape each frame. */
export interface SoundState {
  /** the wave now underway (0 before the first) */
  wave: number;
  /** any germs alive: the music lulls between waves */
  combat: boolean;
  /** the run is on: false on the title card and after death, which lets the synth fall silent */
  playing: boolean;
  /** which music plays (default: the run when `playing`, else the town) */
  scene?: MusicScene;
  /** the boss's phase index while the boss is up (0 = first phase) */
  bossPhase?: number;
  /** the chamber the player stands in (a run only): its type and its tissue palette's id pick the room beds */
  room?: { type: RoomType; palette: string } | null;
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

/** The tracks of each group, in file order. */
function groupsOf<T extends { group: string }>(tracks: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const t of tracks) out.set(t.group, [...(out.get(t.group) ?? []), t]);
  return out;
}

let oggOk: boolean | undefined;
function canPlayOgg(): boolean {
  oggOk ??= typeof document !== 'undefined' && document.createElement('audio').canPlayType('audio/ogg; codecs=opus') !== '';
  return oggOk;
}

type LoopEngine = Pick<SfxEngine, 'play' | 'time' | 'live' | 'fetch' | 'buffer' | 'settled' | 'startLoop' | 'busGain' | 'duckGain' | 'generation'>;

/** A ducking sound is a quick dip: the loops follow it fast instead of at their slow crossfade pace. */
const DUCK_EASE = 0.15;

export class Soundscape {
  /** 0..1, eased toward the wave's intensity */
  intensity = 0;
  private next = -1;
  private step = 0;
  private nextBeat = -1;
  private nextFlow = -1;
  private readonly loops = new Map<string, LoopHandle>();
  /** seconds each running group has had nothing to play */
  private readonly quiet = new Map<string, number>();
  private scene: MusicScene = 'town';
  private readonly goals = new Map<string, number>();
  /** the room beds now running, and how long each has had nothing to play */
  private readonly beds = new Map<string, { handle: LoopHandle; quiet: number }>();
  private wasDucked = false;
  /** the audio engine's generation these loops were started on */
  private generation = 0;

  /** the recorded loops, once every one is loaded (until then, and if one fails, the synth tracks play) */
  get loopsPlaying(): boolean {
    return this.loops.size > 0;
  }

  /** a recorded room bed is running, so the synth blood flow stays out of its way */
  get bedsPlaying(): boolean {
    return this.beds.size > 0;
  }

  /** the scene now playing and the gain each running recorded track and room bed was last asked for (tests and the debug panel) */
  status(): { scene: MusicScene; tracks: Record<string, number>; beds: Record<string, number>; duck: number } {
    const names = (m: Map<string, unknown>) => Object.fromEntries([...m.keys()].map((n) => [n, this.goals.get(n) ?? 0]));
    return { scene: this.scene, tracks: names(this.loops), beds: names(this.beds), duck: this.sfx.duckGain?.('music') ?? 1 };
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
    // the loops keep running: they restart nothing, they just ease to the new scene's mix
  }

  update(dt: number, s: SoundState): void {
    const cfg = this.tuning();
    const scene = s.scene ?? (s.playing ? 'run' : 'town');
    if (scene !== this.scene) {
      const sting = scene === 'won' || scene === 'dead' ? cfg.stings[scene] : undefined;
      if (sting && this.sfx.live) this.sfx.play(sting);
      this.scene = scene;
    }
    const gen = this.sfx.generation ?? 0;
    if (gen !== this.generation) {
      // the engine built a new audio context: the loops and beds belong to the old one and are silent. Start over, on the new one.
      this.generation = gen;
      this.loops.clear();
      this.quiet.clear();
      this.beds.clear();
      this.next = this.nextBeat = this.nextFlow = -1;
    }
    const target = scene === 'run' || scene === 'boss' ? intensityFor(cfg, s.wave, s.combat) : 0;
    const d = cfg.smooth * dt;
    this.intensity += Math.max(-d, Math.min(d, target - this.intensity));
    if (!this.sfx.live) {
      // muted or still locked: stay at "now" so unmuting doesn't replay a backlog
      this.next = this.nextBeat = this.nextFlow = -1;
      this.stopLoops();
      this.stopBeds();
      return;
    }
    const now = this.sfx.time;
    const until = now + cfg.lookahead;
    const bedded = this.updateBeds(cfg, dt, scene, s.room ?? null);
    if (scene !== 'town') this.ambient(cfg, now, until, bedded); // the heartbeat and blood flow are the run's; the town has its own theme
    const recorded = this.updateLoops(cfg, dt, scene, s.bossPhase ?? 0);
    if ((scene === 'run' || scene === 'boss') && !recorded) this.music(cfg, now, until);
    else this.next = -1;
    this.wasDucked = (this.sfx.duckGain?.('music') ?? 1) < 1 || (this.sfx.duckGain?.('ambient') ?? 1) < 1;
  }

  private stopLoops(): void {
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
    this.quiet.clear();
  }

  private stopBeds(): void {
    for (const b of this.beds.values()) b.handle.stop();
    this.beds.clear();
  }

  /**
   * The room beds: each bed of the data plays at its volume in the chambers it names (a palette's depth, a room type) and fades to
   * nothing elsewhere, so walking from one room to the next crossfades. Only the beds in use are loaded and running. True while one is.
   */
  private updateBeds(cfg: MusicTuning, dt: number, scene: MusicScene, room: SoundState['room']): boolean {
    const set = cfg.beds;
    const e = this.sfx;
    if (!set || !e.fetch || !e.buffer || !e.settled || !e.startLoop || !e.busGain) return false;
    const inRun = scene === 'run' || scene === 'boss';
    const ogg = canPlayOgg();
    const bus = e.busGain('ambient') * (e.duckGain?.('ambient') ?? 1);
    const ducked = bus < e.busGain('ambient');
    for (const t of set.tracks) {
      const wanted = inRun && room != null && (t.palette !== undefined ? t.palette === room.palette : t.room === room.type);
      const path = set.base + loopFile(t.file, ogg);
      const have = this.beds.get(t.name);
      const goal = wanted ? t.volume * bus : 0;
      this.goals.set(t.name, goal);
      if (!have) {
        if (!wanted) continue;
        if (!e.settled(path)) void e.fetch(path);
        const handle = e.buffer(path) ? e.startLoop(path, 0, undefined, 'ambient') : null;
        if (!handle) continue;
        this.beds.set(t.name, { handle, quiet: 0 });
        handle.setGain(goal, t.ease ?? set.ease);
        continue;
      }
      have.handle.setGain(goal, ducked || this.wasDucked ? Math.min(t.ease ?? set.ease, DUCK_EASE) : (t.ease ?? set.ease));
      have.quiet = wanted ? 0 : have.quiet + dt;
      // faded out for a while: it stops, and starts again from the top when its room comes round
      if (have.quiet > (t.ease ?? set.ease) * 2 + 0.5) {
        have.handle.stop();
        this.beds.delete(t.name);
      }
    }
    return this.beds.size > 0;
  }

  /**
   * Keeps the recorded tracks running and crossfaded. False means there are none to play (no loops in the data, or a file
   * failed), so the synth tracks do. While the files are still loading it is true and quiet: the synth must not start
   * a bar that the recording then replaces.
   */
  private updateLoops(cfg: MusicTuning, dt: number, scene: MusicScene, bossPhase: number): boolean {
    const set = cfg.loops;
    const e = this.sfx;
    if (!set || !e.fetch || !e.buffer || !e.settled || !e.startLoop || !e.busGain) return false;
    const ogg = canPlayOgg();
    const path = (t: (typeof set.tracks)[number]) => set.base + loopFile(t.file, ogg);
    for (const t of set.tracks) if (!e.settled(path(t))) void e.fetch(path(t));
    if (set.tracks.some((t) => e.settled!(path(t)) && !e.buffer!(path(t)))) return this.stopLoops(), false;
    const bus = e.busGain(this.busName) * (e.duckGain?.(this.busName) ?? 1);
    const ducked = bus < e.busGain(this.busName);
    const ending = scene === 'won' || scene === 'dead';
    for (const [group, tracks] of groupsOf(set.tracks)) {
      // what each track should be at: its curve in the scenes it belongs to, nothing elsewhere
      const goal = tracks.map((t) => (!ending && t.when.includes(scene as 'town' | 'run' | 'boss') && (scene !== 'boss' || bossPhase >= t.phase) ? loopGain(t.curve, this.intensity) * t.volume * bus : 0));
      const wanted = goal.some((g) => g > 0);
      if (!tracks.some((t) => this.loops.has(t.name))) {
        // a group starts the moment it is wanted and loaded, at its first bar, all its tracks on the same tick
        if (!wanted || !tracks.every((t) => e.buffer!(path(t)))) continue;
        for (const t of tracks) {
          const h = e.startLoop!(path(t), 0, { start: t.loopStart, end: t.loopEnd });
          if (h) this.loops.set(t.name, h);
        }
        this.quiet.set(group, 0);
      }
      tracks.forEach((t, i) => {
        this.goals.set(t.name, goal[i]!);
        const ease = ending ? set.endEase : (t.ease ?? set.ease);
        this.loops.get(t.name)?.setGain(goal[i]!, ducked || this.wasDucked ? Math.min(ease, DUCK_EASE) : ease);
      });
      // once faded out for a while it stops, so the next time it plays from the top
      const silent = wanted ? 0 : (this.quiet.get(group) ?? 0) + dt;
      this.quiet.set(group, silent);
      if (silent > Math.max(set.ease, set.endEase, ...tracks.map((t) => t.ease ?? 0)) * 2 + 0.5) {
        for (const t of tracks) (this.loops.get(t.name)?.stop(), this.loops.delete(t.name));
        this.quiet.delete(group);
      }
    }
    return true;
  }
  private readonly busName = 'music' as const;

  /** the heartbeat, and the blood flow unless a recorded bed is running (it has its own flow) */
  private ambient(cfg: MusicTuning, now: number, until: number, bedded: boolean): void {
    const { heartbeat, flow } = cfg.ambient;
    const duck = this.sfx.duckGain?.('ambient') ?? 1;
    if (this.nextBeat < now - 0.5) this.nextBeat = now;
    while (this.nextBeat < until) {
      this.sfx.play(heartbeat.preset, { volume: heartbeat.volume * duck, delay: Math.max(0, this.nextBeat - now) });
      this.nextBeat += 60 / heartbeat.bpm;
    }
    if (this.nextFlow < now - 0.5) this.nextFlow = now;
    while (this.nextFlow < until) {
      if (!bedded) this.sfx.play(flow.preset, { volume: flow.volume * duck, delay: Math.max(0, this.nextFlow - now) });
      this.nextFlow += flow.every;
    }
  }

  private music(cfg: MusicTuning, now: number, until: number): void {
    const len = cfg.tracks[0]?.steps.length ?? 16;
    const duck = this.sfx.duckGain?.('music') ?? 1;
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
          this.sfx.play(t.preset, { pitch: t.pitched ? noteHz(cfg, deg, shift, t.octave) : 1, volume: t.volume * fade * duck, delay });
        }
      }
      const bpm = cfg.bpm[0] + (cfg.bpm[1] - cfg.bpm[0]) * this.intensity;
      this.next += 60 / bpm / 4;
      this.step++;
    }
  }
}
