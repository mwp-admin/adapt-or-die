import type { SfxPresetDef } from '../core/content/schema';

/** One oscillator or noise burst, with every frequency already scaled by the pitch. */
export interface LayerPlan {
  wave: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';
  f0: number;
  f1: number;
  filter?: { type: 'lowpass' | 'highpass' | 'bandpass'; f0: number; f1: number; q: number };
  start: number;
  attack: number;
  decay: number;
  gain: number;
}

/** What to play, free of any audio API: the synth renders it, tests read it. */
export interface VoicePlan {
  layers: LayerPlan[];
  /** seconds until the last layer is silent */
  duration: number;
}

const ends = (v: number | [number, number]): [number, number] => (typeof v === 'number' ? [v, v] : v);

/** Turns a preset (data) into a plan. `pitch` multiplies every frequency; `volume` every gain. */
export function planVoice(preset: SfxPresetDef, pitch: number, volume: number): VoicePlan {
  const layers = preset.layers.map((l): LayerPlan => {
    const [f0, f1] = ends(l.freq ?? 1);
    const plan: LayerPlan = {
      wave: l.wave,
      f0: f0 * pitch,
      f1: f1 * pitch,
      start: l.delay,
      attack: l.attack,
      decay: l.decay,
      gain: l.gain * preset.gain * volume,
    };
    if (l.filter) {
      const [a, b] = ends(l.filter.freq);
      plan.filter = { type: l.filter.type, f0: a * pitch, f1: b * pitch, q: l.filter.q };
    }
    return plan;
  });
  return { layers, duration: Math.max(...layers.map((l) => l.start + l.attack + l.decay)) };
}
