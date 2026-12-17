// The music loop and the ambient bed, from data/tuning/music.json. Everything is a note played through SfxEngine
// (so mute, volumes and voice caps apply) and scheduled a little ahead on the audio clock, so tempo stays steady
// whatever the frame rate. Tracks come in as the intensity (the wave) rises.
import type { MusicTuning } from '../core/content/schema';
import type { SfxEngine } from './SfxEngine';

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

export class Soundscape {
  /** 0..1, eased toward the wave's intensity */
  intensity = 0;
  private next = -1;
  private step = 0;
  private nextBeat = -1;
  private nextFlow = -1;

  constructor(
    private readonly sfx: Pick<SfxEngine, 'play' | 'time' | 'live'>,
    private readonly tuning: () => MusicTuning,
  ) {}

  /** Back to the start of the loop (a restarted run). */
  reset(): void {
    this.next = this.nextBeat = this.nextFlow = -1;
    this.step = 0;
    this.intensity = 0;
  }

  update(dt: number, s: SoundState): void {
    const cfg = this.tuning();
    const target = s.playing ? intensityFor(cfg, s.wave, s.combat) : 0;
    const d = cfg.smooth * dt;
    this.intensity += Math.max(-d, Math.min(d, target - this.intensity));
    if (!this.sfx.live) {
      // muted or still locked: stay at "now" so unmuting doesn't replay a backlog
      this.next = this.nextBeat = this.nextFlow = -1;
      return;
    }
    const now = this.sfx.time;
    const until = now + cfg.lookahead;
    this.ambient(cfg, now, until);
    if (s.playing) this.music(cfg, now, until);
    else this.next = -1;
  }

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
