import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { type Bus, type SfxBackend, SfxEngine } from './SfxEngine';
import { intensityFor, noteHz, Soundscape } from './Soundscape';
import type { VoicePlan } from './plan';

const sfxCfg = CONTENT.tuning.sfx;
const music = CONTENT.tuning.music;

class Recorder implements SfxBackend {
  t = 0;
  master = 1;
  plans: { at: number; plan: VoicePlan }[] = [];
  stopped = 0;
  now() {
    return this.t;
  }
  setMaster(g: number) {
    this.master = g;
  }
  play(plan: VoicePlan) {
    this.plans.push({ at: this.t, plan });
    return { stop: () => this.stopped++ };
  }
  resume() {}
}

function make(opts: { random?: () => number; bus?: Partial<Record<Bus, number>>; muted?: boolean } = {}) {
  const rec = new Recorder();
  const sfx = new SfxEngine({
    tuning: () => sfxCfg,
    volume: () => 1,
    busVolume: (b) => opts.bus?.[b] ?? 1,
    createBackend: () => rec,
    random: opts.random ?? (() => 0.5),
    muted: opts.muted,
  });
  sfx.unlock();
  return { rec, sfx };
}
const gain = (p: VoicePlan) => p.layers[0]!.gain;
const freq = (p: VoicePlan, i = 0) => p.layers[i]!.f0;

describe('sfx variation', () => {
  it('repeats differ in pitch and volume', () => {
    let n = 0;
    const seq = [0.1, 0.9, 0.5, 0.2, 0.8, 0.4];
    const { rec, sfx } = make({ random: () => seq[n++ % seq.length]! });
    sfx.play('jump');
    rec.t += 1;
    sfx.play('jump');
    const [a, b] = rec.plans.map((p) => p.plan);
    expect(freq(a!)).not.toBeCloseTo(freq(b!), 1);
    expect(gain(a!)).not.toBeCloseTo(gain(b!), 3);
  });
  it('volume stays within the jitter band', () => {
    const lo = make({ random: () => 0 });
    const hi = make({ random: () => 1 });
    lo.sfx.play('jump');
    hi.sfx.play('jump');
    const ratio = gain(hi.rec.plans[0]!.plan) / gain(lo.rec.plans[0]!.plan);
    expect(ratio).toBeCloseTo((1 + sfxCfg.volumeJitter) / (1 - sfxCfg.volumeJitter), 2);
  });
  it('combo hits climb in pitch, a swing and its finisher share one ladder, and a pause resets it', () => {
    const { rec, sfx } = make();
    const hz: number[] = [];
    for (const name of ['hit', 'hit', 'hit_heavy']) {
      sfx.play(name);
      hz.push(freq(rec.plans.at(-1)!.plan));
      rec.t += 0.4;
    }
    expect(hz[1]!).toBeGreaterThan(hz[0]! * 1.05);
    // hit_heavy's first layer is lower, so compare it with its own un-chained pitch
    const solo = make();
    solo.sfx.play('hit_heavy');
    expect(hz[2]! / freq(solo.rec.plans[0]!.plan)).toBeCloseTo(2 ** (3 / 12), 2);
    rec.t += 5;
    sfx.play('hit');
    expect(freq(rec.plans.at(-1)!.plan)).toBeCloseTo(hz[0]!, 3);
  });
  it('hits and kills carry a low layer under the click', () => {
    for (const name of ['hit', 'hit_heavy', 'kill']) {
      const low = sfxCfg.presets[name]!.layers.filter((l) => l.wave === 'sine' && typeof l.freq !== 'number' && l.freq![0] <= 120 && l.gain >= 0.7);
      expect(low.length, name).toBeGreaterThan(0);
    }
  });
});

describe('buses', () => {
  it('each bus has its own volume', () => {
    const { rec, sfx } = make({ bus: { sfx: 0.5, music: 0.25, ambient: 0 } });
    sfx.play('m_kick');
    sfx.play('jump');
    sfx.play('bed_beat');
    const g = (i: number) => gain(rec.plans[i]!.plan);
    const full = make();
    full.sfx.play('m_kick');
    full.sfx.play('jump');
    expect(g(0) / gain(full.rec.plans[0]!.plan)).toBeCloseTo(0.25, 1);
    expect(g(1) / gain(full.rec.plans[1]!.plan)).toBeCloseTo(0.5, 1);
    expect(g(2)).toBe(0);
  });
  it('music notes never push sound effects out of their voice pool', () => {
    const { rec, sfx } = make();
    sfx.play('player_death'); // a long voice
    for (let i = 0; i < sfxCfg.busVoices.music + 5; i++) sfx.play('m_pad');
    expect(rec.stopped).toBe(5);
    expect(sfx.active).toBe(1 + sfxCfg.busVoices.music);
  });
  it('a delayed note starts later and counts as sounding until it ends', () => {
    const { rec, sfx } = make();
    sfx.play('m_kick', { delay: 0.1 });
    const plan = rec.plans[0]!.plan;
    expect(Math.min(...plan.layers.map((l) => l.start))).toBeCloseTo(0.1, 5);
    expect(plan.duration).toBeGreaterThan(0.3);
  });
  it('every preset used by music, the ambient bed and the game events exists, and music presets are on the music bus', () => {
    for (const t of music.tracks) {
      expect(sfxCfg.presets[t.preset], t.preset).toBeDefined();
      expect(sfxCfg.presets[t.preset]!.bus).toBe('music');
      expect(sfxCfg.presets[t.preset]!.cooldown, `${t.preset} cooldown`).toBe(0);
    }
    expect(sfxCfg.presets[music.ambient.heartbeat.preset]!.bus).toBe('ambient');
    expect(sfxCfg.presets[music.ambient.flow.preset]!.bus).toBe('ambient');
    for (const [ev, e] of Object.entries(sfxCfg.events)) expect(sfxCfg.presets[e.sfx], ev).toBeDefined();
  });
});

describe('music maths', () => {
  it('notes come from the scale and wrap up an octave', () => {
    expect(noteHz(music, 0)).toBeCloseTo(music.root, 5);
    expect(noteHz(music, music.scale.length)).toBeCloseTo(music.root * 2, 5);
    expect(noteHz(music, 0, 0, 1)).toBeCloseTo(music.root * 2, 5);
    expect(noteHz(music, 0, -12)).toBeCloseTo(music.root / 2, 5);
    expect(noteHz(music, -1)).toBeLessThan(music.root);
  });
  it('intensity follows the wave and drops between waves', () => {
    expect(intensityFor(music, 0, true)).toBe(0);
    expect(intensityFor(music, 1, true)).toBe(0);
    expect(intensityFor(music, music.rampWaves, true)).toBe(1);
    expect(intensityFor(music, 20, true)).toBe(1);
    expect(intensityFor(music, 4, false)).toBeCloseTo(intensityFor(music, 4, true) - music.lull, 5);
    expect(intensityFor(music, 1, false)).toBe(0);
  });
});

describe('Soundscape', () => {
  const state = { wave: 1, combat: true, playing: true };
  /** runs `secs` of 60 fps frames; notes by track preset */
  function play(wave: number, secs: number, over: Partial<typeof state> = {}) {
    const { rec, sfx } = make();
    const sc = new Soundscape(sfx, () => music);
    sc.update(0.016, { ...state, wave, ...over });
    sc.intensity = intensityFor(music, wave, true);
    rec.plans.length = 0;
    for (let t = 0; t < secs; t += 1 / 60) {
      rec.t += 1 / 60;
      sc.update(1 / 60, { ...state, wave, ...over });
    }
    return { rec, sc };
  }
  /** how many plans each preset got */
  const counts = (rec: Recorder) => {
    const out: Record<string, number> = {};
    for (const { plan } of rec.plans) {
      const name = Object.entries(sfxCfg.presets).find(([, p]) => p.layers.length === plan.layers.length && p.layers.every((l, i) => l.wave === plan.layers[i]!.wave && l.decay === plan.layers[i]!.decay))?.[0] ?? '?';
      out[name] = (out[name] ?? 0) + 1;
    }
    return out;
  };

  it('a quiet first wave has the pad and the ambient bed, no drums', () => {
    const c = counts(play(1, 6).rec);
    expect(c.m_pad).toBeGreaterThan(0);
    expect(c.bed_beat).toBeGreaterThan(0);
    expect(c.m_kick).toBeUndefined();
    expect(c.m_snare).toBeUndefined();
  });
  it('later waves add tracks and play faster', () => {
    const early = play(1, 8);
    const late = play(8, 8);
    const total = (r: Recorder) => r.plans.length;
    expect(total(late.rec)).toBeGreaterThan(total(early.rec) * 3);
    const c = counts(late.rec);
    expect(c.m_kick).toBeGreaterThan(0);
    expect(c.m_snare).toBeGreaterThan(0);
    expect(c.m_lead).toBeGreaterThan(0);
    // 124 bpm: a kick on steps 0, 8, 14 of each 16-step bar
    const bars = (8 * 124) / 60 / 4;
    expect(c.m_kick! / 3).toBeGreaterThan(bars * 0.8);
  });
  it('notes land on a steady grid ahead of the clock, whatever the frame rate', () => {
    const { rec, sfx } = make();
    const sc = new Soundscape(sfx, () => music);
    sc.intensity = 1;
    // a janky 10 fps
    for (let i = 0; i < 100; i++) {
      rec.t += 0.1;
      sc.update(0.1, { wave: 8, combat: true, playing: true });
    }
    const kicks = rec.plans.filter((p) => p.plan.layers[0]!.f0 > 100 && p.plan.layers[0]!.f1 < 50);
    const times = kicks.map((k) => k.at + k.plan.layers[0]!.start).sort((a, b) => a - b);
    const step = 60 / 124 / 4;
    for (let i = 1; i < times.length; i++) {
      const gap = (times[i]! - times[i - 1]!) / step;
      expect(Math.abs(gap - Math.round(gap))).toBeLessThan(0.05);
    }
    expect(times.length).toBeGreaterThan(8);
  });
  it('is silent while muted and does not replay a backlog on unmute', () => {
    const { rec, sfx } = make({ muted: true });
    const sc = new Soundscape(sfx, () => music);
    for (let i = 0; i < 600; i++) {
      rec.t += 1 / 60;
      sc.update(1 / 60, { wave: 3, combat: true, playing: true });
    }
    expect(rec.plans.length).toBe(0);
    sfx.setMuted(false);
    sc.update(1 / 60, { wave: 3, combat: true, playing: true });
    expect(rec.plans.length).toBeLessThan(40);
  });
  it('the music stops with the run (death card, title) but the bed keeps going', () => {
    const c = counts(play(5, 6, { playing: false }).rec);
    expect(c.bed_beat).toBeGreaterThan(0);
    expect(c.m_pad).toBeUndefined();
    expect(c.m_kick).toBeUndefined();
  });
  it('intensity eases toward the target and tracks fade in', () => {
    const { sfx } = make();
    const sc = new Soundscape(sfx, () => music);
    sc.update(1, { wave: 8, combat: true, playing: true });
    expect(sc.intensity).toBeCloseTo(music.smooth, 5);
    for (let i = 0; i < 200; i++) sc.update(0.1, { wave: 8, combat: true, playing: true });
    expect(sc.intensity).toBe(1);
    sc.update(0.1, { wave: 8, combat: true, playing: false });
    expect(sc.intensity).toBeLessThan(1);
  });
});
