import type { SfxTuning } from '../core/content/schema';
import { planVoice, type VoicePlan } from './plan';

/** Plays plans. The browser one is `WebAudioBackend`; tests use a recorder. */
export interface SfxBackend {
  /** seconds on the audio clock */
  now(): number;
  /** `gain` is the master volume, 0..1 */
  setMaster(gain: number): void;
  play(plan: VoicePlan): { stop(): void };
  resume(): void;
}

export interface PlayOptions {
  /** multiplies the preset's pitch */
  pitch?: number;
  volume?: number;
}

export interface SfxOptions {
  /** read on every play, so a hot-reloaded sfx.json applies at once */
  tuning: () => SfxTuning;
  volume: () => number;
  /** called once, on the first user gesture (`unlock`): browsers keep audio locked until then */
  createBackend: () => SfxBackend | null;
  random?: () => number;
  muted?: boolean;
  onMuteChange?: (muted: boolean) => void;
}

interface Voice {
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

  constructor(private readonly opts: SfxOptions) {
    this.muted = opts.muted ?? false;
    this.random = opts.random ?? Math.random;
  }

  /** Call from a click / key / pad press. Safe to call again. */
  unlock(): void {
    this.backend ??= this.opts.createBackend();
    this.backend?.setMaster(this.opts.volume());
    this.backend?.resume();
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
    if (!backend || this.muted) return false;
    const t = this.opts.tuning();
    const preset = t.presets[name];
    if (!preset) return false;
    const now = backend.now();
    const last = this.lastAt.get(name);
    if (last !== undefined && now - last < preset.cooldown) return false;
    this.lastAt.set(name, now);

    let pitch = (o.pitch ?? 1) * preset.pitch;
    if (preset.chain) {
      const c = this.chains.get(name);
      const n = c && now - c.at <= preset.chain.window ? c.n + 1 : 0;
      this.chains.set(name, { n, at: now });
      pitch *= 2 ** ((Math.min(n, preset.chain.max) * preset.chain.step) / 12);
    }
    const jitter = preset.jitter ?? t.jitter;
    pitch *= 1 + (this.random() * 2 - 1) * jitter;

    this.voices.splice(0, this.voices.length, ...this.voices.filter((v) => v.end > now));
    while (this.voices.length >= t.maxVoices) this.voices.shift()?.stop();
    backend.setMaster(this.opts.volume());
    const plan = planVoice(preset, pitch, o.volume ?? 1);
    const handle = backend.play(plan);
    this.voices.push({ end: now + plan.duration, stop: () => handle.stop() });
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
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
