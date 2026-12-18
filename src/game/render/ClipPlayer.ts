// Plays the skeletal clips a GLB carries (AnimationMixer), chosen from data (data/tuning/clips.json): locomotion
// (idle / run / air) when no skill runs, else the clip named for the skill (swing_1, dash, hurt, die...).
// Crossfades between them; an attack's clip is fitted to the skill's time. A body whose GLB has no clips never gets
// one of these, and a state without a clip keeps the locomotion clip: the procedural pose (Animator) always runs on top.
import * as THREE from 'three';
import type { ClipEntryDef, ClipsTuning, SkillDef } from '../../core/content/schema';

/** What the body is doing this frame. */
export interface ClipFrame {
  /** speed over the body's move speed, 0 = still */
  speed: number;
  grounded: boolean;
  /** the skill playing now, if any */
  skill: { id: string; def: SkillDef } | null;
}

/** The time a skill takes if its states have fixed durations (an expression duration makes it unknown), else null. */
export function skillTime(def: SkillDef): number | null {
  let t = 0;
  for (const s of def.states) {
    if (typeof s.duration !== 'number') return null;
    t += s.duration;
  }
  return t > 0 ? t : null;
}

/** When the skill's blow lands: the start of the first state that has a `swing`, `projectile`, `lob` or `shockwave` effect. Null if it has none or an earlier state's duration is an expression. */
export function skillHitTime(def: SkillDef): number | null {
  let t = 0;
  for (const s of def.states) {
    if (s.effects?.some((e) => e.type === 'swing' || e.type === 'projectile' || e.type === 'lob' || e.type === 'shockwave')) return t;
    if (typeof s.duration !== 'number') return null;
    t += s.duration;
  }
  return null;
}

/** What a played clip still has to do: change speed when its blow has landed, freeze where it is trimmed. */
interface Playing {
  key: string;
  action: THREE.AnimationAction;
  /** clip time of the blow, and the speed the rest of the clip plays at once it has passed (until then `action.timeScale` is the speed of the run-up) */
  hit?: { at: number; after: number };
  end?: number;
  /** the clip's length in its own seconds, for a cued clip that is over when it has played through */
  length: number;
}

export class ClipPlayer {
  readonly mixer: THREE.AnimationMixer;
  private readonly clips = new Map<string, THREE.AnimationClip>();
  private current: Playing | null = null;
  /** a skill's key is held until the skill is seen to end, so a one-shot isn't restarted by the loop around it */
  private lastSkill: string | null = null;
  /** a one-shot asked for from outside (a boss's entrance): it plays through ahead of locomotion, and a skill that starts cuts it off */
  private cued: string | null = null;

  constructor(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    private readonly tuning: () => ClipsTuning,
    private readonly names: Record<string, string> = {},
    /** the GLB's `file`: tuning/clips.json `files` has this file's clip timings */
    private readonly file?: string,
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) this.clips.set(c.name, c);
  }

  /** Plays this entry once, as if it were a skill with no data. A body without a clip for it ignores the cue. */
  cue(entry: string): void {
    this.cued = this.has(entry) ? entry : null;
  }

  /** the entry key playing now (tests, debug) */
  get playing(): string | null {
    return this.current?.key ?? null;
  }

  /** where the playing clip is, in its own seconds (tests, debug) */
  get clipTime(): number | null {
    return this.current?.action.time ?? null;
  }

  has(entry: string, e: ClipEntryDef = this.tuning().states[entry] ?? { loop: false, hold: false, fit: false, start: 0, speed: 1 }): boolean {
    return this.clips.has(this.clipName(entry, e));
  }

  private clipName(key: string, e: ClipEntryDef): string {
    const n = e.clip ?? key;
    return this.names[n] ?? n;
  }

  /** The entry key that is wanted, among those the GLB has a clip for. */
  private pick(f: ClipFrame): string | null {
    const cfg = this.tuning();
    const s = f.skill;
    if (s && cfg.states[s.id] && this.has(s.id)) return s.id;
    if (this.cued && !s) return this.cued;
    if (!f.grounded && this.has('air')) return 'air';
    if (f.speed > cfg.runAbove && this.has('run')) return 'run';
    return this.has('idle') ? 'idle' : null;
  }

  update(dt: number, f: ClipFrame): void {
    const cfg = this.tuning();
    // a held clip (die) stays on its last frame after its skill ends, until reset()
    const held = this.current && cfg.states[this.current.key]?.hold && !f.skill;
    const key = held ? this.current!.key : this.pick(f);
    // one-shot clips are not restarted while their skill goes on; a new cast of the same skill is a new action
    const skillId = f.skill?.id ?? null;
    const recast = skillId !== null && skillId !== this.lastSkill;
    this.lastSkill = skillId;
    if (skillId) this.cued = null;
    if (key && (key !== this.current?.key || (recast && key === skillId))) this.play(key, f, cfg);
    if (this.current && this.current.key === 'run') {
      const [lo, hi] = cfg.runSpeed;
      this.current.action.timeScale = Math.min(hi, Math.max(lo, f.speed)) * (cfg.states.run?.speed ?? 1);
    }
    this.mixer.update(dt);
    this.advance(this.current);
    if (this.cued && this.current?.key === this.cued && this.current.action.time >= this.current.length - 1e-3) this.cued = null;
  }

  /** The beats inside a clip: past its blow the rest plays at the post-hit speed; at its trim point it freezes (the next clip fades in over it). */
  private advance(c: Playing | null): void {
    if (!c) return;
    if (c.hit && c.action.time >= c.hit.at) {
      c.action.timeScale = c.hit.after;
      c.hit = undefined;
    }
    if (c.end !== undefined && c.action.time >= c.end) {
      c.action.timeScale = 0;
      c.action.time = c.end; // a slow frame must not carry it past the trim
      c.end = undefined;
    }
  }

  private play(key: string, f: ClipFrame, cfg: ClipsTuning): void {
    const e = { ...cfg.states[key]!, ...((this.file && cfg.files[this.file]?.[key]) || {}) };
    const hitAt = this.file ? cfg.files[this.file]?.[key]?.hit : undefined;
    const clip = this.clips.get(this.clipName(key, cfg.states[key]!))!;
    const action = this.mixer.clipAction(clip);
    action.reset();
    action.enabled = true;
    action.setLoop(e.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    // a one-shot that ends before its state does stays on its last frame (else the body snaps back to its bind pose)
    action.clampWhenFinished = true;
    const end = e.end !== undefined && e.end < clip.duration ? e.end : undefined;
    const to = end ?? clip.duration;
    const playing: Playing = { key, action, end, length: clip.duration };
    let scale = e.speed;
    const total = e.fit && f.skill && f.skill.id === key ? skillTime(f.skill.def) : null;
    const strike = total && f.skill ? skillHitTime(f.skill.def) : null;
    if (total && strike && hitAt !== undefined && hitAt > e.start && hitAt < to && strike > 0 && strike < total) {
      // the blow connects when the skill's swing fires: the run-up is squeezed into the wind-up, the follow-through into the rest
      scale *= (hitAt - e.start) / strike;
      playing.hit = { at: hitAt, after: e.speed * (to - hitAt) / (total - strike) };
    } else if (total && to > e.start) scale *= (to - e.start) / total;
    action.timeScale = scale;
    action.time = Math.min(e.start, clip.duration);
    const fade = e.fade ?? cfg.fade;
    if (this.current) {
      this.current.action.fadeOut(fade);
      action.fadeIn(fade);
    }
    action.play();
    this.current = playing;
  }

  /** back to locomotion (a dead body came back) */
  reset(): void {
    this.current?.action.stop();
    this.current = null;
    this.lastSkill = null;
    this.cued = null;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
