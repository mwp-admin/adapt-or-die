import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../game/testkit';
import { Footsteps } from './Footsteps';
import { type Bus, type SfxBackend, SfxEngine } from './SfxEngine';
import { intensityFor, loopFile, loopGain, noteHz, Soundscape, type MusicScene } from './Soundscape';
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
    for (const [ev, e] of Object.entries(sfxCfg.events)) expect(sfxCfg.presets[e.sfx] ?? sfxCfg.samples[e.sfx], ev).toBeDefined();
  });
});

describe('loop file', () => {
  it('swaps .mp3 for .ogg only when the browser plays opus', () => {
    expect(loopFile('music_combat.mp3', true)).toBe('music_combat.ogg');
    expect(loopFile('music_combat.mp3', false)).toBe('music_combat.mp3');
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
  const state: { wave: number; combat: boolean; playing: boolean; scene?: MusicScene } = { wave: 1, combat: true, playing: true };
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
  it('the synth music stops with the run (death card) but the bed keeps going', () => {
    const c = counts(play(5, 6, { playing: false, scene: 'dead' }).rec);
    expect(c.bed_beat).toBeGreaterThan(0);
    expect(c.m_pad).toBeUndefined();
    expect(c.m_kick).toBeUndefined();
  });
  it('the town (title card, town, map) has neither the synth music nor the run\'s bed', () => {
    const c = counts(play(0, 6, { playing: false, combat: false }).rec);
    expect(c).toEqual({});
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

// --- recorded samples ---------------------------------------------------------------------------------------------

class SampleRecorder extends Recorder {
  loaded: string[] = [];
  shots: { path: string; rate: number; gain: number; delay: number }[] = [];
  loops: { path: string; gain: number[]; stopped: boolean; region?: { start?: number; end?: number } }[] = [];
  fail = new Set<string>();
  async load(path: string) {
    this.loaded.push(path);
    return this.fail.has(path) ? null : ({ seconds: 0.5, path } as { seconds: number });
  }
  playSample(buf: { seconds: number }, o: { rate: number; gain: number; delay: number }) {
    this.shots.push({ path: (buf as unknown as { path: string }).path, ...o });
    return { stop: () => this.stopped++ };
  }
  loop(buf: { seconds: number }, gain: number, region?: { start?: number; end?: number }) {
    const l = { path: (buf as unknown as { path: string }).path, gain: [gain], stopped: false, region };
    this.loops.push(l);
    return { setGain: (g: number) => void l.gain.push(g), stop: () => void (l.stopped = true) };
  }
}

async function makeSampled(random: () => number = () => 0.5) {
  const rec = new SampleRecorder();
  const sfx = new SfxEngine({ tuning: () => sfxCfg, volume: () => 1, createBackend: () => rec, random });
  sfx.unlock();
  await new Promise((r) => setTimeout(r, 0));
  return { rec, sfx };
}

describe('recorded sounds', () => {
  it('loads every file the tuning names, under sampleBase', async () => {
    const { rec } = await makeSampled();
    const want = new Set(Object.values(sfxCfg.samples).flatMap((s) => s.files.map((f) => sfxCfg.sampleBase + f)));
    expect(new Set(rec.loaded)).toEqual(want);
  });
  it('plays the recording instead of the synth once loaded', async () => {
    const { rec, sfx } = await makeSampled();
    expect(sfx.play('kill')).toBe(true);
    expect(rec.shots).toHaveLength(1);
    expect(rec.plans).toHaveLength(0);
    expect(sfx.played.kill).toBe(1);
  });
  it('falls back to the synth before the files arrive, and for files that failed', async () => {
    const rec = new SampleRecorder();
    rec.fail = new Set(Object.values(sfxCfg.samples).flatMap((s) => s.files.map((f) => sfxCfg.sampleBase + f)));
    const sfx = new SfxEngine({ tuning: () => sfxCfg, volume: () => 1, createBackend: () => rec });
    sfx.unlock();
    expect(sfx.play('kill')).toBe(true); // nothing decoded yet
    await new Promise((r) => setTimeout(r, 0));
    rec.t += 1;
    expect(sfx.play('kill')).toBe(true); // all failed
    expect(rec.shots).toHaveLength(0);
    expect(rec.plans).toHaveLength(2);
  });
  it('rotates through the variants, never the same one twice running', async () => {
    const { rec, sfx } = await makeSampled(() => 0); // the lowest roll every time
    const picks: string[] = [];
    for (let i = 0; i < 6; i++) {
      rec.t += 1;
      sfx.play('kill');
      picks.push(rec.shots.at(-1)!.path);
    }
    for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
    expect(new Set(picks).size).toBeGreaterThan(1);
  });
  it('varies pitch within the sample jitter and respects volume', async () => {
    const def = sfxCfg.samples.hit!;
    const lo = await makeSampled(() => 0);
    const hi = await makeSampled(() => 1);
    lo.sfx.play('hit');
    hi.sfx.play('hit');
    const a = lo.rec.shots[0]!.rate;
    const b = hi.rec.shots[0]!.rate;
    expect(a).toBeCloseTo(1 - def.pitchJitter, 3);
    expect(b).toBeCloseTo(1 + def.pitchJitter, 3);
    const quiet = await makeSampled();
    quiet.sfx.play('hit', { volume: 0.5 });
    expect(quiet.rec.shots[0]!.gain).toBeCloseTo(def.volume * 0.5, 3);
  });
  it('plays at the recorded pitch scale (heavy hits are lower)', async () => {
    const { rec, sfx } = await makeSampled();
    sfx.play('hit_heavy');
    expect(rec.shots[0]!.rate).toBeCloseTo(sfxCfg.samples.hit_heavy!.pitch, 2);
    expect(rec.shots[0]!.rate).toBeLessThan(1);
  });
  it('honours its cooldown and cuts the oldest copy past maxVoices', async () => {
    const { rec, sfx } = await makeSampled();
    expect(sfx.play('hit')).toBe(true);
    expect(sfx.play('hit')).toBe(false); // inside the cooldown
    const hb = sfxCfg.samples.heartbeat!;
    expect(hb.maxVoices).toBe(1);
    sfx.play('heartbeat');
    rec.t += 0.1; // the first is still sounding (0.5 s)
    sfx.play('heartbeat');
    expect(rec.stopped).toBe(1);
  });
  it('is silent when muted and follows the bus volume', async () => {
    const rec = new SampleRecorder();
    const sfx = new SfxEngine({ tuning: () => sfxCfg, volume: () => 1, busVolume: () => 0.5, createBackend: () => rec });
    sfx.unlock();
    await new Promise((r) => setTimeout(r, 0));
    sfx.play('dash');
    expect(rec.shots[0]!.gain).toBeCloseTo(sfxCfg.samples.dash!.volume * 0.5, 1);
    sfx.setMuted(true);
    expect(sfx.play('dash')).toBe(false);
  });
  it('a recording climbs its preset chain like the synth (DNA pickups rise)', async () => {
    const { rec, sfx } = await makeSampled();
    sfx.play('pickup');
    rec.t += 0.1;
    sfx.play('pickup');
    expect(rec.shots[1]!.rate).toBeGreaterThan(rec.shots[0]!.rate);
  });
  it('every game event resolves to a sound with a recording or a preset', () => {
    for (const [ev, e] of Object.entries(sfxCfg.events)) expect(sfxCfg.presets[e.sfx] ?? sfxCfg.samples[e.sfx], ev).toBeTruthy();
  });
  it('every named file exists in public/', async () => {
    const { existsSync } = await import('node:fs');
    for (const s of Object.values(sfxCfg.samples)) for (const f of s.files) expect(existsSync(`public/${sfxCfg.sampleBase}${f}`), f).toBe(true);
    for (const t of music.loops?.tracks ?? []) expect(existsSync(`public/${music.loops!.base}${t.file}`), t.file).toBe(true);
  });
});

describe('recorded music', () => {
  const loops = music.loops!;
  type St = { wave: number; combat: boolean; playing: boolean; scene?: MusicScene; bossPhase?: number };
  const town: St = { wave: 0, combat: false, playing: false, scene: 'town' };
  const run = (wave = 1): St => ({ wave, combat: true, playing: true, scene: 'run' });
  const boss = (bossPhase = 0): St => ({ wave: 6, combat: true, playing: true, scene: 'boss', bossPhase });
  /** the first update asks for the files; once they have decoded the next one starts what is wanted */
  const warm = async (sc: Soundscape, s: St) => {
    sc.update(0.016, s);
    await new Promise((r) => setTimeout(r, 0));
    sc.update(0.016, s);
  };
  const loopOf = (rec: SampleRecorder, name: string) => rec.loops.filter((l) => l.path.includes(`music_${name}.`)).at(-1)!;
  const gain = (rec: SampleRecorder, name: string) => loopOf(rec, name).gain.at(-1)!;

  it('has a town theme, a run loop with a high layer, and a boss loop with a phase-2 layer', () => {
    expect(loops.tracks.map((t) => [t.name, t.group, t.when.join(), t.phase])).toEqual([
      ['town', 'town', 'town', 0],
      ['run', 'run', 'run', 0],
      ['run_high', 'run', 'run', 0],
      ['boss', 'boss', 'boss', 0],
      ['boss_p2', 'boss', 'boss', 1],
    ]);
    expect(Object.keys(music.stings).sort()).toEqual(['dead', 'won']);
    for (const name of Object.values(music.stings)) expect(sfxCfg.samples[name]?.bus, name).toBe('music');
  });
  it('ships every loop as ogg and mp3 under 1.5 MB', async () => {
    const { statSync } = await import('node:fs');
    for (const t of loops.tracks) for (const f of [t.file, t.file.replace(/\.mp3$/, '.ogg')]) expect(statSync(`public/${loops.base}${f}`).size, f).toBeLessThan(1.5 * 1024 * 1024);
  });
  it('the run layers join in as the intensity rises, and the high one is off at the start', () => {
    const [low, high] = loops.tracks.filter((t) => t.group === 'run').map((t) => t.curve);
    expect(loopGain(low!, 0)).toBeGreaterThan(0.8);
    expect(loopGain(high!, 0)).toBe(0);
    expect(loopGain(high!, 1)).toBeCloseTo(1);
    expect(loopGain(high!, 0.5)).toBeGreaterThan(loopGain(high!, 0.3));
  });
  it('passes each loop its loopStart/loopEnd from the data', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, town);
    expect(rec.loops.map((l) => l.region)).toEqual([{ start: loops.tracks[0]!.loopStart, end: loops.tracks[0]!.loopEnd }]);
  });
  it('starts only the town theme in town, and waits for the file (the synth does not fill in)', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    sc.update(0.016, town);
    expect(sc.loopsPlaying).toBe(false); // still loading
    await new Promise((r) => setTimeout(r, 0));
    sc.update(0.016, town);
    expect(rec.loops.map((l) => l.path)).toEqual([`${loops.base}music_town.${'mp3'}`]);
    expect(sc.loopsPlaying).toBe(true);
    expect(gain(rec, 'town')).toBeGreaterThan(0);
    expect(Object.keys(sfx.played).some((n) => n.startsWith('m_'))).toBe(false);
  });
  it('crossfades town -> run: the run starts at its first bar, the town eases out and stops', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, town);
    sc.update(0.016, run());
    sc.update(0.016, run()); // the run files load while the town plays
    await new Promise((r) => setTimeout(r, 0));
    sc.update(0.016, run());
    expect(gain(rec, 'town')).toBe(0); // the gain is asked to ease to 0 over `ease`
    expect(gain(rec, 'run')).toBeGreaterThan(0);
    expect(gain(rec, 'run_high')).toBe(0); // intensity 0
    expect(loopOf(rec, 'run').stopped).toBe(false);
    for (let i = 0; i < 40; i++) sc.update(0.1, run()); // 4 s: the town has been silent long enough to stop
    expect(loopOf(rec, 'town').stopped).toBe(true);
    expect(loopOf(rec, 'run').stopped).toBe(false);
    for (let i = 0; i < 4000; i++) sc.update(0.05, run(12)); // intensity climbs
    expect(gain(rec, 'run_high')).toBeGreaterThan(0.3);
  });
  it('the boss track starts with the boss and lifts into its second layer at phase 2', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, run());
    await warm(sc, boss());
    expect(gain(rec, 'boss')).toBeGreaterThan(0);
    expect(gain(rec, 'run')).toBe(0);
    expect(gain(rec, 'boss_p2')).toBe(0);
    const start = rec.loops.filter((l) => l.path.includes('music_boss')).length;
    sc.update(0.016, boss(1));
    expect(gain(rec, 'boss_p2')).toBeGreaterThan(0);
    expect(rec.loops.filter((l) => l.path.includes('music_boss'))).toHaveLength(start); // the layer was running all along, so it enters on the beat
  });
  it('winning or dying plays the sting on the music bus and fades the loops out fast', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, boss());
    const before = rec.shots.length;
    sc.update(0.016, { wave: 6, combat: false, playing: false, scene: 'won' });
    expect(rec.shots.slice(before).map((x) => x.path)).toEqual(['sfx/music_sting_win.mp3']);
    expect(gain(rec, 'boss')).toBe(0);
    sc.update(0.016, { wave: 6, combat: false, playing: false, scene: 'won' });
    expect(rec.shots).toHaveLength(before + 1); // once
    sc.update(0.016, { wave: 3, combat: false, playing: false, scene: 'dead' });
    expect(rec.shots.at(-1)!.path).toBe('sfx/music_sting_death.mp3');
  });
  it('a restart plays the run from its first bar again', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, run());
    sc.update(0.016, { wave: 3, combat: false, playing: false, scene: 'dead' });
    for (let i = 0; i < 60; i++) sc.update(0.1, { wave: 3, combat: false, playing: false, scene: 'dead' });
    expect(loopOf(rec, 'run').stopped).toBe(true);
    const n = rec.loops.length;
    sc.update(0.016, run());
    expect(rec.loops.length).toBe(n + 2); // run and run_high, together
  });
  it('plays no synth tracks while the recordings are up, and the synth takes over if they fail', async () => {
    const a = await makeSampled();
    const sc = new Soundscape(a.sfx, () => music);
    await warm(sc, run(8));
    for (const k of Object.keys(a.sfx.played)) delete a.sfx.played[k];
    for (let i = 0; i < 40; i++) {
      a.rec.t += 0.1;
      sc.update(0.1, run(8));
    }
    expect(Object.keys(a.sfx.played).filter((n) => n.startsWith('m_'))).toEqual([]);
    const rec = new SampleRecorder();
    rec.fail = new Set(loops.tracks.map((t) => loops.base + t.file));
    const sfx = new SfxEngine({ tuning: () => sfxCfg, volume: () => 1, createBackend: () => rec });
    sfx.unlock();
    await new Promise((r) => setTimeout(r, 0));
    const sc2 = new Soundscape(sfx, () => music);
    await warm(sc2, run(8));
    for (let i = 0; i < 40; i++) {
      rec.t += 0.1;
      sc2.update(0.1, run(8));
    }
    expect(sc2.loopsPlaying).toBe(false);
    expect(Object.keys(sfx.played).some((n) => n.startsWith('m_'))).toBe(true);
  });
  it('without loops (?oldmusic) the synth plays in a run and the town is quiet', async () => {
    const { rec, sfx } = await makeSampled();
    const old = { ...music, loops: undefined };
    const sc = new Soundscape(sfx, () => old);
    await warm(sc, town);
    expect(rec.loops).toHaveLength(0);
    expect(Object.keys(sfx.played).some((n) => n.startsWith('m_'))).toBe(false);
    sc.intensity = 1;
    for (let i = 0; i < 40; i++) {
      rec.t += 0.1;
      sc.update(0.1, run(8));
    }
    expect(Object.keys(sfx.played).some((n) => n.startsWith('m_'))).toBe(true);
  });
  it('stops every loop when muted and restarts them on unmute', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, town);
    sfx.setMuted(true);
    sc.update(0.016, town);
    expect(rec.loops.every((l) => l.stopped)).toBe(true);
    expect(sc.loopsPlaying).toBe(false);
    sfx.setMuted(false);
    sc.update(0.016, town);
    expect(rec.loops).toHaveLength(2);
    expect(sc.loopsPlaying).toBe(true);
  });
});

describe('footsteps', () => {
  const cfg = { stride: 1, minSpeed: 1.5, maxSpeed: 12 };
  const walk = (f: Footsteps, speed: number, seconds: number, grounded = true) => {
    let n = 0;
    for (let i = 0, x = 0; i < seconds * 60; i++) if (f.step(1 / 60, (x += speed / 60), 0, grounded, cfg)) n++;
    return n;
  };
  it('steps once per stride while walking', () => {
    expect(walk(new Footsteps(), 8, 1)).toBe(8);
  });
  it('is silent when standing, slow, airborne or dashing', () => {
    expect(walk(new Footsteps(), 0, 1)).toBe(0);
    expect(walk(new Footsteps(), 1, 2)).toBe(0);
    expect(walk(new Footsteps(), 8, 1, false)).toBe(0);
    expect(walk(new Footsteps(), 19, 1)).toBe(0);
  });
  it('a teleport is not a long stride', () => {
    const f = new Footsteps();
    f.step(1 / 60, 0, 0, true, cfg);
    expect(f.step(1 / 60, 50, 0, true, cfg)).toBe(false);
  });
});

describe('recorded sounds', () => {
  const t = CONTENT.tuning.sfx;
  it('every file a sample names exists', () => {
    const missing = Object.values(t.samples).flatMap((s) => s.files).filter((f) => !fs.existsSync(`public/${t.sampleBase}${f}`));
    expect(missing).toEqual([]);
  });
  it('frequent sounds have at least three variants', () => {
    for (const name of [
      'swing', 'sword_swing', 'hit', 'hit_heavy', 'kill', 'dash', 'bow_shot', 'germ_hurt', 'step', 'pickup', 'spit', 'armor_clank',
      'spear_stab', 'bow_nock', 'bow_draw', 'spin', 'jump', 'land', 'weapon_switch', 'spawn', 'windup_spit', 'windup_lob', 'windup_boss',
      'windup_bite', 'windup_slam', 'windup_inflate', 'windup_charge', 'die_chaser', 'die_spitter', 'die_shell', 'clink', 'proj_impact',
      'lob', 'glob_splat', 'slam', 'kill_big', 'ui_click', 'bloater_pop',
    ]) {
      expect(t.samples[name]?.files.length, name).toBeGreaterThanOrEqual(3);
    }
  });
  it('germ voices, footsteps and town sounds name real sounds', () => {
    for (const ch of CONTENT.characters.values()) for (const v of [ch.voice.spawn, ch.voice.hurt, ch.voice.death]) if (v) expect(t.samples[v] ?? t.presets[v], v).toBeDefined();
    expect(t.samples[t.footsteps!.sfx]).toBeDefined();
    expect(t.samples[t.town!.pad]).toBeDefined();
    expect(t.samples[t.town!.door]).toBeDefined();
  });
});

describe('skill sounds', () => {
  const t = CONTENT.tuning.sfx;
  const sfxNames = (o: unknown, out: string[] = []): string[] => {
    if (Array.isArray(o)) for (const v of o) sfxNames(v, out);
    else if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      if (r.type === 'sfx' && typeof r.sfx === 'string') out.push(r.sfx);
      for (const v of Object.values(r)) sfxNames(v, out);
    }
    return out;
  };
  it('every sfx a skill names is a recording or a preset', () => {
    for (const [id, def] of CONTENT.skills) for (const n of sfxNames(def)) expect(t.samples[n] ?? t.presets[n], `${id}: ${n}`).toBeDefined();
  });
  it('the new knight clips and germ tells have their own sounds', () => {
    const used = (id: string) => sfxNames(CONTENT.skills.get(id));
    expect(used('spear_thrust_1')).toContain('spear_stab');
    expect(used('spear_lunge')).toContain('spear_finisher');
    expect(used('spear_charge_thrust')).toContain('spear_charge');
    expect(used('bow_shot')).toContain('bow_nock');
    expect(used('bow_charged_arrow')).toEqual(expect.arrayContaining(['bow_draw', 'bow_release']));
    expect(used('harpoon')).toContain('harpoon');
    expect(used('volley')).toContain('volley');
    expect(used('spin')).toContain('spin');
    expect(used('heavy_slam')).toEqual(expect.arrayContaining(['slam_charge', 'plunge', 'slam']));
    expect(used('air_slam')).toContain('plunge');
    for (const id of ['spit', 'spit_burst']) expect(used(id)).toContain('windup_spit');
    for (const id of ['lob_acid', 'brute_hurl']) expect(used(id)).toContain('windup_lob');
    for (const id of ['colossus_ram', 'colossus_smash', 'colossus_spray', 'colossus_stomp']) expect(used(id)).toContain('windup_boss');
  });
  it('every germ rises with a voice, and each kind dies in its own', () => {
    for (const [id, ch] of CONTENT.characters) if (ch.team === 'germ' && !ch.tags.includes('boss')) expect(ch.voice.spawn, id).toBeDefined();
    expect(CONTENT.characters.get('brute')!.voice.spawn).toBe('spawn_big');
    expect(new Set(['chaser', 'spitter', 'shelled', 'brute'].map((id) => CONTENT.characters.get(id)!.voice.death)).size).toBe(4);
    expect(CONTENT.characters.get('colony_colossus')!.voice.death).toBe('boss_die');
  });
});

describe('ducking and room beds', () => {
  const beds = music.beds!;
  type Room = { type: 'start' | 'combat' | 'chest' | 'antechamber' | 'boss'; palette: string };
  const state = (room: Room | null, scene: MusicScene = 'run') => ({ wave: 3, combat: true, playing: true, scene, room });
  const warm = async (sc: Soundscape, s: ReturnType<typeof state>) => {
    sc.update(0.016, s);
    await new Promise((r) => setTimeout(r, 0));
    sc.update(0.016, s);
  };
  const bed = (rec: SampleRecorder, name: string) => rec.loops.filter((l) => l.path.includes(`${name}.`)).at(-1);

  it('ships every bed as ogg and mp3 under 200 KB', () => {
    for (const t of beds.tracks) for (const f of [t.file, t.file.replace(/\.mp3$/, '.ogg')]) expect(fs.statSync(`public/${beds.base}${f}`).size, f).toBeLessThan(200 * 1024);
  });
  it('names real palettes (data/tuning/dressing.json) and covers the room types that need a tint', () => {
    const palettes = CONTENT.tuning.dressing.palettes.map((p) => p.id);
    const named = beds.tracks.flatMap((t) => (t.palette ? [t.palette] : []));
    expect(named.sort()).toEqual([...palettes].sort());
    expect(beds.tracks.flatMap((t) => (t.room ? [t.room] : [])).sort()).toEqual(['antechamber', 'boss', 'chest', 'start']);
  });
  it('plays the bed of the room and of its palette together, and nothing else', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, state({ type: 'chest', palette: 'liver' }));
    const running = rec.loops.filter((l) => l.path.includes('ambient/')).map((l) => l.path.split('/').pop());
    expect(running.sort()).toEqual(['bed_chest.mp3', 'bed_liver.mp3']);
    expect(Object.keys(sc.status().beds).sort()).toEqual(['bed_chest', 'bed_liver']);
    expect(bed(rec, 'bed_liver')!.gain.at(-1)).toBeGreaterThan(0);
  });
  it('walking into the next room fades the old beds out and stops them, and brings the new ones in', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, state({ type: 'start', palette: 'flesh' }));
    const next = state({ type: 'combat', palette: 'flesh' });
    sc.update(0.016, next);
    expect(bed(rec, 'bed_start')!.gain.at(-1)).toBe(0); // eases to nothing
    expect(bed(rec, 'bed_flesh')!.gain.at(-1)).toBeGreaterThan(0); // the palette's bed carries on
    for (let i = 0; i < 80; i++) sc.update(0.1, next);
    expect(bed(rec, 'bed_start')!.stopped).toBe(true);
    expect(bed(rec, 'bed_flesh')!.stopped).toBe(false);
    expect(rec.loops.filter((l) => l.path.includes('bed_flesh.'))).toHaveLength(1); // it was never restarted
  });
  it('has no bed in the town, with no room, or once the run is over', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    await warm(sc, state(null));
    await warm(sc, state({ type: 'combat', palette: 'flesh' }, 'town'));
    expect(rec.loops.filter((l) => l.path.includes('ambient/'))).toHaveLength(0);
    await warm(sc, state({ type: 'combat', palette: 'flesh' }));
    expect(sc.bedsPlaying).toBe(true);
    sc.update(0.016, state({ type: 'combat', palette: 'flesh' }, 'dead'));
    expect(bed(rec, 'bed_flesh')!.gain.at(-1)).toBe(0);
  });
  it('the recorded bed takes over the blood flow from the synth, the heartbeat stays', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    for (let i = 0; i < 3; i++) {
      await warm(sc, state({ type: 'combat', palette: 'flesh' }));
      rec.t += 0.5;
    }
    for (const k of Object.keys(sfx.played)) delete sfx.played[k];
    for (let i = 0; i < 100; i++) {
      rec.t += 0.1;
      sc.update(0.1, state({ type: 'combat', palette: 'flesh' }));
    }
    expect(sfx.played.bed_flow ?? 0).toBe(0);
    expect(sfx.played.bed_beat ?? 0).toBeGreaterThan(0);
  });
  it('the boss roar ducks the music and the beds, then lets them back', async () => {
    const { rec, sfx } = await makeSampled();
    const sc = new Soundscape(sfx, () => music);
    const s = state({ type: 'combat', palette: 'flesh' });
    await warm(sc, s);
    sc.update(0.016, s);
    const run = () => rec.loops.filter((l) => l.path.includes('music_run.')).at(-1)!.gain.at(-1)!;
    const before = run();
    const bedBefore = bed(rec, 'bed_flesh')!.gain.at(-1)!;
    expect(sfx.duckGain('music')).toBe(1);
    sfx.play('boss_roar');
    rec.t += 0.3; // past the attack
    sc.update(0.016, s);
    const d = sfxCfg.samples.boss_roar!.duck!;
    expect(sfx.duckGain('music')).toBeCloseTo(d.music, 2);
    expect(run()).toBeCloseTo(before * d.music, 3);
    expect(bed(rec, 'bed_flesh')!.gain.at(-1)!).toBeCloseTo(bedBefore * d.ambient, 3);
    expect(sfx.duckGain('sfx')).toBe(1); // effects are never ducked
    rec.t += d.hold + d.release + 1;
    sc.update(0.016, s);
    expect(sfx.duckGain('music')).toBe(1);
    expect(run()).toBeCloseTo(before, 3);
  });
  it('a duck sinks over its attack, holds, and comes back over its release', async () => {
    const { rec, sfx } = await makeSampled();
    sfx.play('boss_die');
    const d = sfxCfg.samples.boss_die!.duck!;
    expect(sfx.duckGain('music')).toBe(1); // starts at 1
    rec.t = d.attack / 2;
    expect(sfx.duckGain('music')).toBeCloseTo(1 - (1 - d.music) / 2, 2);
    rec.t = d.attack + d.hold / 2;
    expect(sfx.duckGain('music')).toBeCloseTo(d.music, 3);
    rec.t = d.attack + d.hold + d.release / 2;
    expect(sfx.duckGain('music')).toBeCloseTo((1 + d.music) / 2, 2);
  });
  it('only the loud events duck: roar, boss death, big kill, adapt and wave stings', () => {
    const ducking = Object.entries(sfxCfg.samples).filter(([, v]) => v.duck).map(([k]) => k).sort();
    expect(ducking).toEqual(['adapt', 'adapt_risky', 'boss_die', 'boss_roar', 'kill_big', 'wave_clear', 'wave_start']);
  });
});

describe('the output limiter', () => {
  it('soft clip curve leaves quiet sound alone and never goes past its ceiling', async () => {
    const { softClipCurve } = await import('./WebAudioBackend');
    const c = softClipCurve(4097);
    const at = (x: number) => c[Math.round(((x + 1) / 2) * 4096)]!;
    expect(at(0.5)).toBeCloseTo(0.5, 2);
    expect(at(-0.7)).toBeCloseTo(-0.7, 2);
    expect(Math.max(...c)).toBeLessThanOrEqual(0.97);
    expect(Math.min(...c)).toBeGreaterThanOrEqual(-0.97);
    expect(at(1)).toBeGreaterThan(at(0.9)); // still rises: loud stays louder than medium
  });
});
